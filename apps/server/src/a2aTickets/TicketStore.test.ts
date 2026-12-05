import { assert, it } from "@effect/vitest";
import { ProjectId, ProviderInstanceId, type A2aTicket } from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as AgentRegistry from "../agentRegistry/AgentRegistry.ts";
import * as Store from "./TicketStore.ts";

const at = "2026-12-05T00:00:00.000Z";
const codex = "28bc9857-2366-4a07-928f-78107ec29ea0";
const agy = "6c2d90a5-6af4-42fe-af31-6f69755a9373";
const testLayer = Store.layer.pipe(
  Layer.provideMerge(AgentRegistry.layer),
  Layer.provide(NodeSqliteClient.layer({ filename: ":memory:" })),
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

    yield* store.submit(first.id, at);
    yield* store.submit(first.id, at);
    assert.strictEqual((yield* Effect.flip(store.submit(overlapping.id, at))).reason, "occupied");
    assert.strictEqual((yield* Effect.flip(store.submit(sameAgent.id, at))).reason, "busy");
    assert.deepStrictEqual(
      (yield* registry.list()).map((agent) => agent.activeTicketId).sort(),
      [first.id, null].sort(),
    );

    const [active] = yield* store.active();
    assert.isDefined(active);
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
