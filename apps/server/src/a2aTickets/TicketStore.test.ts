import { assert, it } from "@effect/vitest";
import {
  AuthAccessWriteScope,
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthSessionId,
  AuthSourceControlWriteScope,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type A2aTicket,
  type AuthClientSession,
} from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as DateTime from "effect/DateTime";
import * as Layer from "effect/Layer";
import * as AgentRegistry from "../agentRegistry/AgentRegistry.ts";
import { authorizeReview } from "./TicketAuthorization.ts";
import * as Store from "./TicketStore.ts";

const at = "2026-12-05T00:00:00.000Z";
const codex = "28bc9857-2366-4a07-928f-78107ec29ea0";
const agy = "6c2d90a5-6af4-42fe-af31-6f69755a9373";
const testLayer = Store.layer.pipe(
  Layer.provideMerge(AgentRegistry.layer),
  Layer.provide(NodeSqliteClient.layer({ filename: ":memory:" })),
);

it.effect("enforces role separation with authenticated session bindings", () =>
  Effect.gen(function* () {
    const registry = yield* AgentRegistry.AgentRegistry;
    const worker: AuthClientSession = {
      sessionId: AuthSessionId.make("worker-session"),
      subject: "Owner label copied by the paired client",
      scopes: [AuthOrchestrationReadScope],
      method: "bearer-access-token",
      client: { deviceType: "unknown" },
      issuedAt: DateTime.makeUnsafe(at),
      expiresAt: DateTime.makeUnsafe("2026-12-06T00:00:00.000Z"),
      lastConnectedAt: null,
      connected: false,
      current: false,
    };
    const reviewer = { ...worker, sessionId: AuthSessionId.make("reviewer-session") };
    const owner = {
      ...worker,
      sessionId: AuthSessionId.make("owner-session"),
      scopes: [
        AuthAccessWriteScope,
        AuthOrchestrationReadScope,
        AuthOrchestrationOperateScope,
        AuthSourceControlWriteScope,
      ],
    };
    const ticket = draft(6, codex, "README.md");
    yield* registry.register({ id: codex, name: "Codex", kind: "codex", skills: [] });
    yield* registry.register({ id: agy, name: "Verifier", kind: "other", skills: [] });
    assert.equal((yield* registry.get(codex))?.primaryRole, "worker");
    assert.isFalse((yield* registry.actor(worker)).canReview);
    const workerRoles = {
      id: codex,
      primaryRole: "worker",
      secondaryRoles: ["verifier"],
      sessionId: worker.sessionId,
    } as const;
    yield* registry.assign(workerRoles, [worker]);
    const reviewerRoles = {
      id: agy,
      primaryRole: "verifier",
      secondaryRoles: ["orchestrator"],
      sessionId: reviewer.sessionId,
    } as const;
    yield* registry.assign(reviewerRoles, [reviewer]);
    assert.equal(
      (yield* Effect.flip(
        registry.assign({ ...reviewerRoles, sessionId: worker.sessionId }, [worker]),
      )).reason,
      "session-assigned",
    );
    assert.equal(
      (yield* Effect.flip(
        registry.assign({ ...reviewerRoles, sessionId: owner.sessionId }, [owner]),
      )).reason,
      "session",
    );
    const workerActor = yield* registry.actor(worker);
    const reviewerActor = yield* registry.actor(reviewer);
    assert.equal(workerActor.name, "Codex");
    assert.isFalse(workerActor.canDispatch);
    for (const merge of [false, true]) {
      assert.equal(
        (yield* Effect.flip(authorizeReview(workerActor, ticket, merge))).reason,
        "self-review",
      );
      yield* authorizeReview(reviewerActor, ticket, merge);
      assert.equal(
        (yield* Effect.flip(
          authorizeReview(reviewerActor, { ...ticket, dispatchedByAgentId: agy }, merge),
        )).reason,
        "own-dispatch",
      );
      yield* authorizeReview(yield* registry.actor(owner), ticket, merge);
    }
    assert.isTrue(reviewerActor.canDispatch);
    assert.isFalse(yield* registry.reserve(agy, ticket.id));
    yield* registry.remove(codex);
    assert.isFalse((yield* registry.actor(worker)).canReview);
  }).pipe(Effect.provide(testLayer)),
);

function draft(suffix: number, agentId: string, file: string): A2aTicket {
  const id = `T3-36937afe-eb56-43cb-951d-4fd1ad51000${suffix}`;
  return {
    id,
    projectId: ProjectId.make("demo"),
    title: `Ticket ${suffix}`,
    description: "Update the assigned file.",
    assigneeId: agentId,
    assigneeName: agentId,
    requestedBy: "operator",
    providerName: "ACP",
    baseBranch: "main",
    files: [file],
    modelSelection: { instanceId: ProviderInstanceId.make("acp"), model: "fixture" },
    repository: "/demo",
    branch: `a2a/${id}`,
    status: "draft",
    createdAt: at,
    updatedAt: at,
    threadId: null,
    worktree: null,
    baseCommit: null,
    delivery: null,
    failure: null,
    history: [{ status: "draft", at }],
  };
}

it.effect("reserves the agent and files atomically and releases both after delivery", () =>
  Effect.gen(function* () {
    const registry = yield* AgentRegistry.AgentRegistry;
    const store = yield* Store.TicketStore;
    yield* registry.register({ id: codex, name: "Codex", kind: "codex", skills: [] });
    yield* registry.register({ id: agy, name: "agy", kind: "agy", skills: [] });
    const first = draft(1, codex, "README.md");
    const overlapping = draft(2, agy, "README.md");
    const sameAgent = draft(3, codex, "notes.md");
    for (const ticket of [first, overlapping, sameAgent]) {
      yield* store.create({ repositoryKey: "demo", ticket });
    }

    yield* store.submit(first.id, at, { name: "Dispatcher", agentId: null });
    yield* store.submit(first.id, at, { name: "Other dispatcher", agentId: null });
    assert.strictEqual((yield* Effect.flip(store.submit(overlapping.id, at))).reason, "occupied");
    assert.strictEqual((yield* Effect.flip(store.submit(sameAgent.id, at))).reason, "busy");
    assert.deepStrictEqual(
      (yield* registry.list()).map((agent) => agent.activeTicketId).sort(),
      [first.id, null].sort(),
    );

    const [active] = yield* store.active();
    assert.isDefined(active);
    assert.strictEqual(active!.ticket.dispatcherName, "Dispatcher");
    assert.deepStrictEqual(
      active!.ticket.history.map(({ status }) => status),
      ["draft", "submitted"],
    );
    yield* store.update(active!.ticket, Store.changeTicketStatus(active!.ticket, "review", at));
    yield* Effect.all([store.submit(overlapping.id, at), store.submit(sameAgent.id, at)], {
      concurrency: "unbounded",
    });
    assert.deepStrictEqual(
      (yield* store.active()).map(({ ticket }) => ticket.id).sort(),
      [overlapping.id, sameAgent.id].sort(),
    );
  }).pipe(Effect.provide(testLayer)),
);

it.effect("resumes a rejected delivery and credits its acceptance once", () =>
  Effect.gen(function* () {
    const registry = yield* AgentRegistry.AgentRegistry;
    const store = yield* Store.TicketStore;
    yield* registry.register({ id: codex, name: "Codex", kind: "codex", skills: [] });
    const ticket = draft(4, codex, "README.md");
    yield* store.create({ repositoryKey: "demo", ticket });
    yield* store.submit(ticket.id, at);
    const [active] = yield* store.active();
    assert.isDefined(active);
    const firstCommit = "a".repeat(40);
    const threadId = ThreadId.make("ticket-thread");
    const review = Store.changeTicketStatus(
      {
        ...active!.ticket,
        threadId,
        worktree: "/demo-worktree",
        delivery: { commit: firstCommit, branch: ticket.branch, files: ticket.files },
      },
      "review",
      at,
    );
    yield* store.update(active!.ticket, review);
    const feedback = { id: ticket.id, deliveryCommit: firstCommit, reason: "Check inventory." };
    const event = { kind: "rejected", reviewerName: "Reviewer", at } as const;
    yield* store.rework(feedback, at, event);
    yield* store.rework(feedback, at, event);
    const [working] = yield* store.active();
    assert.isDefined(working);
    assert.strictEqual(working!.ticket.threadId, threadId);
    assert.strictEqual(working!.ticket.worktree, review.worktree);
    assert.strictEqual(working!.ticket.delivery, null);
    assert.deepStrictEqual(working!.ticket.reviewHistory, [event]);
    assert.deepStrictEqual(working!.ticket.acceptance, {
      kind: "rejected",
      reason: feedback.reason,
      previousCommit: firstCommit,
    });
    assert.strictEqual((yield* registry.list())[0]?.activeTicketId, ticket.id);
    const revised = Store.changeTicketStatus(
      {
        ...working!.ticket,
        delivery: { commit: "b".repeat(40), branch: ticket.branch, files: ticket.files },
      },
      "review",
      at,
    );
    yield* store.update(working!.ticket, revised);
    const completed = Store.changeTicketStatus(
      {
        ...revised,
        acceptance: { kind: "approved", targetBranch: "main", commit: "c".repeat(40) },
      },
      "completed",
      at,
    );
    yield* Effect.all([store.update(revised, completed), store.update(revised, completed)], {
      concurrency: "unbounded",
    });
    assert.strictEqual((yield* store.get(ticket.id))?.status, "completed");
    assert.deepStrictEqual((yield* store.get(ticket.id))?.reviewHistory, [event]);
    const [agent] = yield* registry.list();
    assert.strictEqual(agent?.activeTicketId, null);
    assert.strictEqual(agent?.completedCount, 1);
  }).pipe(Effect.provide(testLayer)),
);
