import { AgentRegistryError, RegisteredAgent, type AgentRegistration } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

export class AgentRegistry extends Context.Service<
  AgentRegistry,
  {
    readonly list: () => Effect.Effect<ReadonlyArray<RegisteredAgent>, AgentRegistryError>;
    readonly register: (input: AgentRegistration) => Effect.Effect<void, AgentRegistryError>;
    readonly remove: (id: string) => Effect.Effect<void, AgentRegistryError>;
    readonly reserve: (id: string, ticketId: string) => Effect.Effect<boolean, AgentRegistryError>;
    readonly release: (ticketId: string) => Effect.Effect<void, AgentRegistryError>;
    readonly creditCompletion: (id: string) => Effect.Effect<void, AgentRegistryError>;
  }
>()("t3/agentRegistry/AgentRegistry") {}

const RegistryRow = Schema.Struct({
  ...RegisteredAgent.fields,
  skills: Schema.fromJsonString(RegisteredAgent.fields.skills),
});

const storageFailure = (cause: unknown) =>
  Effect.logWarning("Agent registry storage operation failed", cause).pipe(
    Effect.andThen(Effect.fail(new AgentRegistryError({ reason: "storage" }))),
  );

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // The fork owns this table without sharing upstream's numbered migration ledger.
  const initialize = yield* Effect.cached(sql`
    CREATE TABLE IF NOT EXISTS t3_a2a_agents (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      skills TEXT NOT NULL,
      active_ticket_id TEXT,
      completed_count INTEGER NOT NULL DEFAULT 0 CHECK (completed_count >= 0)
    )
  `);
  const listRows = SqlSchema.findAll({
    Request: Schema.Void,
    Result: RegistryRow,
    execute: () => sql`
      SELECT id, name, kind, skills,
             active_ticket_id AS "activeTicketId", completed_count AS "completedCount"
      FROM t3_a2a_agents
      ORDER BY name COLLATE NOCASE, id
    `,
  });

  return AgentRegistry.of({
    list: Effect.fn("AgentRegistry.list")(() =>
      initialize.pipe(Effect.andThen(listRows()), Effect.catch(storageFailure)),
    ),
    register: Effect.fn("AgentRegistry.register")((input) =>
      initialize.pipe(
        Effect.andThen(sql`
          INSERT INTO t3_a2a_agents (id, name, kind, skills)
          VALUES (${input.id}, ${input.name}, ${input.kind}, ${JSON.stringify([...new Set(input.skills)])})
          ON CONFLICT(id) DO NOTHING
        `),
        Effect.asVoid,
        Effect.catch(storageFailure),
      ),
    ),
    remove: Effect.fn("AgentRegistry.remove")((id) =>
      initialize.pipe(
        Effect.andThen(
          sql.withTransaction(
            Effect.gen(function* () {
              const [row] = yield* sql<{ readonly activeTicketId: string | null }>`
                SELECT active_ticket_id AS "activeTicketId" FROM t3_a2a_agents WHERE id = ${id}
              `;
              if (row?.activeTicketId != null) {
                return yield* new AgentRegistryError({ reason: "busy" });
              }
              yield* sql`DELETE FROM t3_a2a_agents WHERE id = ${id}`;
            }),
          ),
        ),
        Effect.catchTags({ SqlError: storageFailure }),
      ),
    ),
    reserve: Effect.fn("AgentRegistry.reserve")((id, ticketId) =>
      initialize.pipe(
        Effect.andThen(sql`
          UPDATE t3_a2a_agents SET active_ticket_id = ${ticketId}
          WHERE id = ${id} AND active_ticket_id IS NULL RETURNING id
        `),
        Effect.map((rows) => rows.length === 1),
        Effect.catch(storageFailure),
      ),
    ),
    release: Effect.fn("AgentRegistry.release")((ticketId) =>
      initialize.pipe(
        Effect.andThen(
          sql`UPDATE t3_a2a_agents SET active_ticket_id = NULL WHERE active_ticket_id = ${ticketId}`,
        ),
        Effect.asVoid,
        Effect.catch(storageFailure),
      ),
    ),
    creditCompletion: Effect.fn("AgentRegistry.creditCompletion")((id) =>
      initialize.pipe(
        Effect.andThen(
          sql`UPDATE t3_a2a_agents SET completed_count = completed_count + 1 WHERE id = ${id}`,
        ),
        Effect.asVoid,
        Effect.catch(storageFailure),
      ),
    ),
  });
});

export const layer = Layer.effect(AgentRegistry, make);
