import {
  A2aTicketError,
  CommandId,
  MessageId,
  ThreadId,
  type A2aTicket,
  type A2aTicketApprove,
  type A2aTicketCreate,
  type A2aTicketFailure,
  type A2aTicketPreview,
  type A2aTicketReject,
  type A2aTicketReview,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Semaphore from "effect/Semaphore";
import * as AgentRegistry from "../agentRegistry/AgentRegistry.ts";
import type { AuthenticatedSession } from "../auth/EnvironmentAuth.ts";
import * as GitWorkflow from "../git/GitWorkflowService.ts";
import * as EffectOutbox from "../orchestration-v2/EffectOutbox.ts";
import { latestRestartContinuation } from "../orchestration-v2/RestartBackgroundNote.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import * as Projects from "../project/ProjectService.ts";
import * as Providers from "../provider/ProviderRegistry.ts";
import * as Startup from "../serverRuntimeStartup.ts";
import * as Git from "../vcs/GitVcsDriver.ts";
import * as Store from "./TicketStore.ts";
import * as ReviewGit from "./TicketReviewGit.ts";
import { authorizeReview } from "./TicketAuthorization.ts";

export class TicketBoard extends Context.Service<
  TicketBoard,
  {
    readonly list: () => Effect.Effect<ReadonlyArray<A2aTicket>, A2aTicketError>;
    readonly create: (
      input: A2aTicketCreate,
      session: AuthenticatedSession,
    ) => Effect.Effect<void, A2aTicketError>;
    readonly dispatch: (
      id: string,
      session: AuthenticatedSession,
    ) => Effect.Effect<void, A2aTicketError>;
    readonly preview: (
      id: string,
      session: AuthenticatedSession,
    ) => Effect.Effect<A2aTicketPreview, A2aTicketError>;
    readonly approve: (
      input: A2aTicketApprove,
      session: AuthenticatedSession,
    ) => Effect.Effect<A2aTicketReview, A2aTicketError>;
    readonly reject: (
      input: A2aTicketReject,
      session: AuthenticatedSession,
    ) => Effect.Effect<void, A2aTicketError>;
  }
>()("t3/a2aTickets/TicketBoard") {}

const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));
const validBranch = (branch: string) =>
  /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(branch) &&
  !branch
    .split("/")
    .some((part) => part === "" || part.startsWith(".") || part.endsWith(".lock")) &&
  !branch.includes("..");
const validFile = (file: string) =>
  !/[\\:\x00-\x1f]/.test(file) &&
  file
    .split("/")
    .every((part) => part !== "" && part !== "." && part !== ".." && part.toLowerCase() !== ".git");

function ticketPrompt(ticket: A2aTicket): string {
  return [
    `Ticket ${ticket.id}: ${ticket.title}`,
    ticket.description,
    `Your assigned branch is ${ticket.branch}. Use only this worktree.`,
    `Only edit these repository-relative files: ${ticket.files.map((file) => JSON.stringify(file)).join(", ")}.`,
    "The worktree starts from a freshly fetched base. If the requirements are unclear, ask for input in the session.",
    `Test your changes, commit with the ticket number in the message, then push with git push origin HEAD:refs/heads/${ticket.branch}.`,
    "Never force-push or modify the base branch. If a push is rejected, pull and reconcile without discarding anyone's changes, or report the conflict.",
    "Return the branch and commit hash after a successful push.",
  ].join("\n\n");
}

const make = Effect.gen(function* () {
  const store = yield* Store.TicketStore;
  const registry = yield* AgentRegistry.AgentRegistry;
  const git = yield* Git.GitVcsDriver;
  const gitWorkflow = yield* GitWorkflow.GitWorkflowService;
  const projects = yield* Projects.ProjectService;
  const providers = yield* Providers.ProviderRegistry;
  const launch = yield* ThreadLaunch.ThreadLaunchService;
  const threads = yield* Threads.ThreadManagementService;
  const startup = yield* Startup.ServerRuntimeStartup;
  const outbox = yield* EffectOutbox.EffectOutboxV2;
  const gitReview = yield* ReviewGit.make;
  const reviewLock = yield* Semaphore.make(1);

  const loadTicket = Effect.fn("TicketBoard.loadTicket")(function* (id: string) {
    const ticket = yield* store.get(id);
    if (!ticket) return yield* new A2aTicketError({ reason: "state" });
    return ticket;
  });
  const reviewable = Effect.fn("TicketBoard.reviewable")(function* (ticket: A2aTicket) {
    if (ticket.status !== "review" || ticket.delivery === null)
      return yield* new A2aTicketError({ reason: "state" });
    return { ...ticket, delivery: ticket.delivery };
  });
  const actorFor = Effect.fn("TicketBoard.actorFor")((session: AuthenticatedSession) =>
    registry.actor(session).pipe(Effect.mapError(() => new A2aTicketError({ reason: "storage" }))),
  );

  const gitRead = Effect.fn("TicketBoard.gitRead")((cwd: string, args: ReadonlyArray<string>) =>
    git.execute({
      cwd,
      args,
      operation: "a2a-ticket",
      timeoutMs: 20_000,
      maxOutputBytes: 128 * 1024,
    }),
  );

  const updateStatus = Effect.fn("TicketBoard.updateStatus")(function* (
    ticket: A2aTicket,
    status: A2aTicket["status"],
    patch: Partial<A2aTicket> = {},
  ) {
    if (ticket.status === status && Object.keys(patch).length === 0) return;
    const at = yield* now;
    yield* store.update(
      ticket,
      ticket.status === status
        ? { ...ticket, ...patch, updatedAt: at }
        : Store.changeTicketStatus({ ...ticket, ...patch }, status, at),
    );
  });

  const fail = (ticket: A2aTicket, reason: A2aTicketFailure) =>
    updateStatus(ticket, "failed", { failure: reason });

  const verifyDelivery = Effect.fn("TicketBoard.verifyDelivery")(function* (
    ticket: A2aTicket,
    worktree: string,
  ) {
    const branch = yield* git.readCurrentBranch(worktree);
    if (branch !== ticket.branch || ticket.baseCommit === null || worktree === ticket.repository) {
      return yield* fail(ticket, "worktree");
    }
    const head = (yield* gitRead(worktree, ["rev-parse", "--verify", "HEAD"])).stdout.trim();
    const previous =
      ticket.acceptance?.kind === "rejected" ? ticket.acceptance.previousCommit : ticket.baseCommit;
    if (head === previous) return yield* fail(ticket, "no-delivery");
    const ancestry = yield* git.execute({
      cwd: worktree,
      operation: "a2a-delivery-ancestry",
      allowNonZeroExit: true,
      args: ["merge-base", "--is-ancestor", previous, head],
      timeoutMs: 10_000,
    });
    if (ancestry.exitCode !== 0) return yield* fail(ticket, "no-delivery");
    const changed = yield* gitRead(worktree, [
      "diff",
      "--name-only",
      "--no-renames",
      "-z",
      ticket.baseCommit,
      head,
      "--",
    ]);
    const files = changed.stdout.split("\0").filter(Boolean);
    if (files.length === 0) return yield* fail(ticket, "no-delivery");
    if (changed.stdoutTruncated || files.some((file) => !ticket.files.includes(file))) {
      return yield* fail(ticket, "file-scope");
    }
    const status = yield* gitWorkflow.localStatus({ cwd: worktree });
    if (status.hasWorkingTreeChanges) return yield* fail(ticket, "no-delivery");
    const remote = yield* git.execute({
      cwd: worktree,
      operation: "a2a-delivery-remote",
      allowNonZeroExit: true,
      args: ["ls-remote", "--exit-code", "origin", `refs/heads/${ticket.branch}`],
      timeoutMs: 20_000,
    });
    if (remote.exitCode !== 0 || remote.stdout.trim().split("\t")[0] !== head) {
      return yield* fail(ticket, "no-delivery");
    }
    yield* updateStatus(ticket, "review", { worktree, delivery: { commit: head, branch, files } });
  });

  const observe = Effect.fn("TicketBoard.observe")(function* (
    ticket: A2aTicket,
    threadId: ThreadId,
  ) {
    const { thread, runs, runtimeRequests } = yield* threads.getThreadRecords(
      threadId,
      ["runs", "runtimeRequests"],
      { turnItemTypes: [] },
    );
    const rejection = ticket.acceptance?.kind === "rejected" ? ticket.acceptance : undefined;
    const reviewMessageId =
      rejection === undefined
        ? undefined
        : MessageId.make(`a2a:rework:${ticket.id}:${rejection.previousCommit}`);
    const initialRun = runs.find((entry) =>
      reviewMessageId === undefined ? entry.ordinal === 1 : entry.userMessageId === reviewMessageId,
    );
    if (initialRun === undefined && rejection !== undefined && reviewMessageId !== undefined) {
      yield* threads
        .sendToThread({
          projectId: ticket.projectId,
          threadId,
          messageId: reviewMessageId,
          commandId: CommandId.make(reviewMessageId),
          mode: "queue",
          attachments: [],
          createdBy: "user",
          creationSource: "server",
          modelSelection: ticket.modelSelection,
          text: `${ticketPrompt(ticket)}\n\nReview requested changes to ${rejection.previousCommit}:\n${rejection.reason}\n\nContinue in the same worktree and push a new commit.`,
        })
        .pipe(
          Effect.catch((cause) =>
            Effect.logWarning("Could not send A2A review feedback", cause).pipe(
              Effect.andThen(fail(ticket, "launch")),
            ),
          ),
        );
      return;
    }
    if (initialRun === undefined) return;
    const run = latestRestartContinuation(runs, initialRun);
    const worktree = thread.worktreePath ?? null;
    if (ticket.status === "submitted" && run.startedAt !== null) {
      return yield* updateStatus(ticket, "working", { worktree });
    }
    if (run.status === "completed") {
      if (worktree === null) return yield* fail(ticket, "worktree");
      return yield* verifyDelivery(ticket, worktree);
    }
    if (run.status === "cancelled" || run.status === "interrupted") {
      const continuation = yield* outbox.get(`effect:restart-continuation:${run.id}`);
      if (Option.exists(continuation, ({ status }) => status === "pending" || status === "running"))
        return;
      return yield* updateStatus(ticket, "cancelled");
    }
    if (run.status === "failed" || run.status === "rolled_back") return yield* fail(ticket, "run");
    const materialRequest = runtimeRequests.some(
      (request) => request.kind === "user_input" && request.status === "pending",
    );
    const status = materialRequest
      ? "needs-materials"
      : run.status === "running" || run.status === "waiting" || ticket.status === "needs-materials"
        ? "working"
        : ticket.status;
    yield* updateStatus(ticket, status, worktree === ticket.worktree ? {} : { worktree });
  });

  const launchTicket = Effect.fn("TicketBoard.launchTicket")(function* (ticket: A2aTicket) {
    const threadId = ThreadId.make(`a2a:${ticket.id}`);
    const commandId = CommandId.make(`a2a:launch:${ticket.id}`);
    if (ticket.baseCommit === null) {
      const base = yield* gitWorkflow.fetchWorktreeBaseCommit({
        cwd: ticket.repository,
        refName: `origin/${ticket.baseBranch}`,
      });
      if (base === null) return yield* fail(ticket, "launch");
      // Record the commit before launching. A retry must launch from exactly the same base.
      return yield* updateStatus(ticket, "submitted", { baseCommit: base.commitSha });
    }
    const selected = (yield* providers.getProviders).find(
      (provider) => provider.instanceId === ticket.modelSelection.instanceId,
    );
    if (
      !selected?.enabled ||
      (selected.driver !== "acpRegistry" && selected.driver !== "antigravity")
    ) {
      return yield* fail(ticket, "launch");
    }
    const workspaceStrategy = {
      type: "worktree",
      baseRef: ticket.baseCommit,
      branch: ticket.branch,
    } as const;
    yield* launch.checkWorktreeBase({ commandId, projectId: ticket.projectId, workspaceStrategy });
    yield* launch.launch({
      commandId,
      threadId,
      projectId: ticket.projectId,
      title: `${ticket.id.slice(0, 11)} · ${ticket.title}`,
      titleRenamed: true,
      modelSelection: ticket.modelSelection,
      runtimeMode: "approval-required",
      interactionMode: "default",
      workspaceStrategy,
      initialMessage: { text: ticketPrompt(ticket), attachments: [] },
      createdBy: "user",
      creationSource: "server",
    });
    yield* updateStatus(ticket, "submitted", { threadId });
  });

  const reconcile = Effect.fn("TicketBoard.reconcile")(function* () {
    const entries = yield* store.active();
    yield* Effect.forEach(
      entries,
      ({ ticket }) => {
        if (ticket.threadId === null) {
          return launchTicket(ticket).pipe(
            Effect.catch((cause) =>
              Effect.logWarning("A2A ticket launch failed", cause).pipe(
                Effect.andThen(fail(ticket, "launch")),
              ),
            ),
          );
        }
        return observe(ticket, ticket.threadId).pipe(
          Effect.catchTags({
            GitCommandError: (cause) =>
              Effect.logWarning("Could not verify A2A Git delivery", cause).pipe(
                Effect.andThen(fail(ticket, "no-delivery")),
              ),
          }),
          Effect.catch((cause) => Effect.logWarning("Could not observe A2A ticket", cause)),
        );
      },
      { concurrency: 4, discard: true },
    );
  });

  yield* startup.awaitCommandReady.pipe(
    Effect.andThen(
      reconcile().pipe(
        Effect.catch((cause) => Effect.logWarning("A2A ticket reconciliation failed", cause)),
        Effect.repeat(Schedule.spaced("2 seconds")),
      ),
    ),
    Effect.catch((cause) => Effect.logWarning("A2A ticket worker could not start", cause)),
    Effect.forkScoped,
  );

  return TicketBoard.of({
    list: store.list,
    preview: Effect.fn("TicketBoard.preview")(function* (id, session) {
      const ticket = yield* loadTicket(id);
      yield* authorizeReview(yield* actorFor(session), ticket, false);
      return yield* gitReview.preview(yield* reviewable(ticket));
    }),
    approve: Effect.fn("TicketBoard.approve")((input, session) =>
      reviewLock.withPermit(
        Effect.gen(function* () {
          const existing = yield* loadTicket(input.id);
          const actor = yield* actorFor(session);
          yield* authorizeReview(actor, existing, true);
          if (
            existing.status === "completed" &&
            existing.delivery?.commit === input.deliveryCommit &&
            existing.acceptance?.kind === "approved"
          ) {
            return existing.acceptance;
          }
          const ticket = yield* reviewable(existing);
          const result = yield* gitReview.approve(ticket, input);
          yield* updateStatus(ticket, result.kind === "approved" ? "completed" : "review", {
            acceptance: result,
            reviewHistory: [
              ...(ticket.reviewHistory ?? []),
              {
                kind: result.kind,
                reviewerName: actor.name,
                ...(actor.agentId === null ? {} : { reviewerAgentId: actor.agentId }),
                at: yield* now,
              },
            ],
          });
          return result;
        }),
      ),
    ),
    reject: Effect.fn("TicketBoard.reject")((input, session) =>
      reviewLock.withPermit(
        Effect.gen(function* () {
          const actor = yield* actorFor(session);
          yield* authorizeReview(actor, yield* loadTicket(input.id), false);
          const at = yield* now;
          yield* store.rework(input, at, {
            kind: "rejected",
            reviewerName: actor.name,
            ...(actor.agentId === null ? {} : { reviewerAgentId: actor.agentId }),
            at,
          });
        }),
      ),
    ),
    dispatch: Effect.fn("TicketBoard.dispatch")(function* (id, session) {
      const actor = yield* actorFor(session);
      const ticket = yield* loadTicket(id);
      if (!actor.canDispatch || actor.agentId === ticket.assigneeId) {
        return yield* new A2aTicketError({ reason: "forbidden" });
      }
      yield* store.submit(id, yield* now, actor);
    }),
    create: Effect.fn("TicketBoard.create")(function* (input, session) {
      const actor = yield* actorFor(session);
      if (!actor.canDispatch || actor.agentId === input.assigneeId) {
        return yield* new A2aTicketError({ reason: "forbidden" });
      }
      const agent = yield* registry
        .get(input.assigneeId)
        .pipe(Effect.mapError(() => new A2aTicketError({ reason: "storage" })));
      if (!agent) return yield* new A2aTicketError({ reason: "agent" });
      if (agent.primaryRole !== "worker" && !agent.secondaryRoles.includes("worker")) {
        return yield* new A2aTicketError({ reason: "assignee-role" });
      }
      if (!validBranch(input.baseBranch)) return yield* new A2aTicketError({ reason: "branch" });
      if (input.files.some((file) => !validFile(file)))
        return yield* new A2aTicketError({ reason: "files" });
      const project = yield* projects
        .getById(input.projectId)
        .pipe(Effect.mapError(() => new A2aTicketError({ reason: "project" })));
      if (Option.isNone(project)) return yield* new A2aTicketError({ reason: "project" });
      const cwd = project.value.workspaceRoot;
      const repository = (yield* gitRead(cwd, ["rev-parse", "--show-toplevel"]).pipe(
        Effect.mapError(() => new A2aTicketError({ reason: "project" })),
      )).stdout.trim();
      const key = (yield* gitRead(repository, [
        "rev-parse",
        "--path-format=absolute",
        "--git-common-dir",
      ]).pipe(Effect.mapError(() => new A2aTicketError({ reason: "project" })))).stdout.trim();
      if (repository.length === 0 || key.length === 0)
        return yield* new A2aTicketError({ reason: "project" });
      const provider = (yield* providers.getProviders).find(
        (entry) => entry.instanceId === input.modelSelection.instanceId,
      );
      if (
        !provider?.enabled ||
        (provider.driver !== "acpRegistry" && provider.driver !== "antigravity") ||
        !provider.models.some((model) => model.slug === input.modelSelection.model)
      ) {
        return yield* new A2aTicketError({ reason: "provider" });
      }
      const at = yield* now;
      yield* store.create({
        repositoryKey: key.toLowerCase(),
        ticket: {
          ...input,
          files: [...new Set(input.files)],
          requestedBy: actor.agentId === null ? (input.requestedBy ?? actor.name) : actor.name,
          ...(actor.agentId === null ? {} : { createdByAgentId: actor.agentId }),
          assigneeName: agent.name,
          providerName: provider.displayName ?? provider.instanceId,
          repository,
          branch: `a2a/${input.id}`,
          status: "draft",
          createdAt: at,
          updatedAt: at,
          threadId: null,
          worktree: null,
          baseCommit: null,
          delivery: null,
          failure: null,
          history: [{ status: "draft", at }],
        },
      });
    }),
  });
});

export const layer = Layer.effect(TicketBoard, make).pipe(
  Layer.provide(Store.layer),
  Layer.provide(EffectOutbox.layer),
);
