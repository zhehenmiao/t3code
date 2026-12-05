import {
  A2aTicketError,
  type A2aTicket,
  type A2aTicketApprove,
  type A2aTicketPreview,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Git from "../vcs/GitVcsDriver.ts";

type Reviewable = A2aTicket & { readonly delivery: NonNullable<A2aTicket["delivery"]> };
const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

export const make = Effect.gen(function* () {
  const git = yield* Git.GitVcsDriver;
  const run = Effect.fn("TicketReviewGit.run")(
    (cwd: string, args: ReadonlyArray<string>, allowNonZeroExit = false) =>
      git
        .execute({
          cwd,
          args,
          operation: "a2a-review",
          allowNonZeroExit,
          timeoutMs: 30_000,
          maxOutputBytes: 512 * 1024,
        })
        .pipe(
          Effect.tapError((cause) =>
            Effect.logWarning("A2A ticket review Git operation failed", {
              operation: args[0],
              cause,
            }),
          ),
          Effect.mapError(() => new A2aTicketError({ reason: "git" })),
        ),
  );

  const snapshot = Effect.fn("TicketReviewGit.snapshot")(function* (ticket: Reviewable) {
    const deliveryRef = `refs/heads/${ticket.branch}`;
    const remote = yield* run(ticket.repository, [
      "ls-remote",
      "--symref",
      "origin",
      "HEAD",
      deliveryRef,
    ]);
    const refs = new Map(
      remote.stdout
        .trim()
        .split(/\r?\n/)
        .map((line) => {
          const [value, ref] = line.split("\t");
          return [ref, value] as const;
        }),
    );
    const lines = remote.stdout.split(/\r?\n/);
    const defaultRef = lines
      .map((line) => /^ref: (refs\/heads\/[^\t]+)\tHEAD$/.exec(line)?.[1])
      .find((ref) => ref !== undefined);
    const commit = refs.get("HEAD");
    if (
      defaultRef === undefined ||
      defaultRef === deliveryRef ||
      commit === undefined ||
      !oid.test(commit)
    ) {
      return yield* new A2aTicketError({ reason: "git" });
    }
    if (refs.get(deliveryRef) !== ticket.delivery.commit)
      return yield* new A2aTicketError({ reason: "stale-review" });
    yield* run(ticket.repository, [
      "fetch",
      "--no-tags",
      "--no-write-fetch-head",
      "origin",
      defaultRef,
    ]);
    yield* run(ticket.repository, ["cat-file", "-e", `${commit}^{commit}`]);
    return {
      targetRef: defaultRef,
      targetBranch: defaultRef.slice("refs/heads/".length),
      targetCommit: commit,
      deliveryCommit: ticket.delivery.commit,
    };
  });

  const preview = Effect.fn("TicketReviewGit.preview")(function* (
    ticket: Reviewable,
  ): Effect.fn.Return<A2aTicketPreview, A2aTicketError> {
    const { targetBranch, targetCommit, deliveryCommit } = yield* snapshot(ticket);
    const patch = yield* run(ticket.repository, [
      "diff",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      `${targetCommit}...${deliveryCommit}`,
      "--",
    ]);
    return {
      targetBranch,
      targetCommit,
      deliveryCommit,
      patch: patch.stdout,
      truncated: patch.stdoutTruncated,
    };
  });

  const approve = Effect.fn("TicketReviewGit.approve")(function* (
    ticket: Reviewable,
    input: A2aTicketApprove,
  ) {
    const { targetRef, targetBranch, targetCommit, deliveryCommit } = yield* snapshot(ticket);
    if (deliveryCommit !== input.deliveryCommit)
      return yield* new A2aTicketError({ reason: "stale-review" });
    const ancestry = yield* run(
      ticket.repository,
      ["merge-base", "--is-ancestor", deliveryCommit, targetCommit],
      true,
    );
    if (ancestry.exitCode === 0)
      return { kind: "approved", targetBranch, commit: targetCommit } as const;
    if (ancestry.exitCode !== 1) return yield* new A2aTicketError({ reason: "git" });
    if (targetCommit !== input.targetCommit)
      return yield* new A2aTicketError({ reason: "stale-review" });

    // Merge into an object first. Conflicts leave both checkouts and all refs intact.
    const merge = yield* run(
      ticket.repository,
      [
        "merge-tree",
        "--write-tree",
        "--name-only",
        "--no-messages",
        "-z",
        targetCommit,
        deliveryCommit,
      ],
      true,
    );
    const [tree, ...paths] = merge.stdout.split("\0");
    if (merge.exitCode === 1 && !merge.stdoutTruncated) {
      return {
        kind: "conflict",
        targetBranch,
        files: [...new Set(paths.filter(Boolean))],
      } as const;
    }
    if (merge.exitCode !== 0 || tree === undefined || !oid.test(tree.trim())) {
      return yield* new A2aTicketError({ reason: "git" });
    }
    const commit = (yield* run(ticket.repository, [
      "commit-tree",
      tree.trim(),
      "-p",
      targetCommit,
      "-p",
      deliveryCommit,
      "-m",
      `Merge A2A ticket ${ticket.id}: ${ticket.title}`,
    ])).stdout.trim();
    if (!oid.test(commit)) return yield* new A2aTicketError({ reason: "git" });
    yield* run(ticket.repository, ["push", "origin", `${commit}:${targetRef}`]);
    return { kind: "approved", targetBranch, commit } as const;
  });

  return { preview, approve };
});
