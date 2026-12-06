import {
  AgentRegistryError,
  AuthAccessWriteScope,
  AuthOrchestrationOperateScope,
  AuthSourceControlWriteScope,
  RegisteredAgent,
  isA2aAgentSession,
  type A2aAccess,
  type AgentRegistration,
  type AgentRole,
  type AgentRoleAssignment,
  type AuthClientSession,
  type AuthSessionId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";
import type { AuthenticatedSession } from "../auth/EnvironmentAuth.ts";

export type CollaborationActor = A2aAccess & { readonly name: string };

export class AgentRegistry extends Context.Service<
  AgentRegistry,
  {
    readonly list: () => Effect.Effect<ReadonlyArray<RegisteredAgent>, AgentRegistryError>;
    readonly get: (id: string) => Effect.Effect<RegisteredAgent | undefined, AgentRegistryError>;
    readonly actor: (
      session: AuthenticatedSession,
    ) => Effect.Effect<CollaborationActor, AgentRegistryError>;
    readonly register: (input: AgentRegistration) => Effect.Effect<void, AgentRegistryError>;
    readonly assign: (
      input: AgentRoleAssignment,
      sessions: ReadonlyArray<AuthClientSession>,
    ) => Effect.Effect<void, AgentRegistryError>;
    readonly remove: (id: string) => Effect.Effect<void, AgentRegistryError>;
    readonly reserve: (id: string, ticketId: string) => Effect.Effect<boolean, AgentRegistryError>;
    readonly release: (ticketId: string) => Effect.Effect<void, AgentRegistryError>;
    readonly creditCompletion: (id: string) => Effect.Effect<void, AgentRegistryError>;
  }
>()("t3/agentRegistry/AgentRegistry") {}

const RegistryRow = Schema.Struct({
  ...RegisteredAgent.fields,
  skills: Schema.fromJsonString(RegisteredAgent.fields.skills),
  secondaryRoles: Schema.fromJsonString(RegisteredAgent.fields.secondaryRoles),
});
const encodeSkills = Schema.encodeEffect(RegistryRow.fields.skills);

const storageFailure = (cause: unknown) =>
  Effect.logWarning("Agent registry storage operation failed", cause).pipe(
    Effect.andThen(Effect.fail(new AgentRegistryError({ reason: "storage" }))),
  );

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // The fork owns this table without sharing upstream's numbered migration ledger.
  const initialize = yield* Effect.cached(
    Effect.gen(function* () {
      yield* sql`
    CREATE TABLE IF NOT EXISTS t3_a2a_agents (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      skills TEXT NOT NULL,
      active_ticket_id TEXT,
      completed_count INTEGER NOT NULL DEFAULT 0 CHECK (completed_count >= 0)
    )
    `;
      yield* sql`CREATE TABLE IF NOT EXISTS t3_a2a_agent_roles (
      agent_id TEXT PRIMARY KEY NOT NULL,
      primary_role TEXT NOT NULL,
      secondary_roles TEXT NOT NULL
    )`;
      // Retain bindings when a card is removed so the same credential cannot switch identities.
      yield* sql`CREATE TABLE IF NOT EXISTS t3_a2a_agent_sessions (
      session_id TEXT PRIMARY KEY NOT NULL,
      agent_id TEXT NOT NULL
    )`;
    }),
  );
  const columns = sql`
    SELECT a.id, a.name, a.kind, a.skills,
           a.active_ticket_id AS "activeTicketId", a.completed_count AS "completedCount",
           COALESCE(r.primary_role, 'worker') AS "primaryRole",
           COALESCE(r.secondary_roles, '[]') AS "secondaryRoles"
    FROM t3_a2a_agents a LEFT JOIN t3_a2a_agent_roles r ON r.agent_id = a.id
  `;
  const listRows = SqlSchema.findAll({
    Request: Schema.Void,
    Result: RegistryRow,
    execute: () => sql`${columns} ORDER BY a.name COLLATE NOCASE, a.id`,
  });
  const rowsById = SqlSchema.findAll({
    Request: Schema.String,
    Result: RegistryRow,
    execute: (id) => sql`${columns} WHERE a.id = ${id}`,
  });
  const setRoles = (id: string, primary: AgentRole, secondary: ReadonlyArray<AgentRole>) => sql`
    INSERT INTO t3_a2a_agent_roles (agent_id, primary_role, secondary_roles)
    VALUES (${id}, ${primary}, ${JSON.stringify([...new Set(secondary.filter((role) => role !== primary))])})
    ON CONFLICT(agent_id) DO UPDATE SET primary_role = excluded.primary_role,
      secondary_roles = excluded.secondary_roles
  `;
  const boundAgent = (sessionId: AuthSessionId) => sql<{ readonly agentId: string }>`
    SELECT agent_id AS "agentId" FROM t3_a2a_agent_sessions WHERE session_id = ${sessionId}
  `;

  return AgentRegistry.of({
    list: Effect.fn("AgentRegistry.list")(() =>
      initialize.pipe(Effect.andThen(listRows()), Effect.catch(storageFailure)),
    ),
    get: Effect.fn("AgentRegistry.get")((id) =>
      initialize.pipe(
        Effect.andThen(rowsById(id)),
        Effect.map(([agent]) => agent),
        Effect.catch(storageFailure),
      ),
    ),
    actor: Effect.fn("AgentRegistry.actor")(function* (session) {
      const [binding] = yield* initialize.pipe(
        Effect.andThen(boundAgent(session.sessionId)),
        Effect.catch(storageFailure),
      );
      if (binding) {
        const [agent] = yield* rowsById(binding.agentId).pipe(Effect.catch(storageFailure));
        const roles =
          agent && isA2aAgentSession(session.scopes)
            ? [agent.primaryRole, ...agent.secondaryRoles]
            : [];
        return {
          name: agent?.name ?? session.subject,
          agentId: binding.agentId,
          canManage: false,
          canDispatch: roles.includes("orchestrator"),
          canReview: roles.includes("verifier"),
          canApprove: roles.includes("verifier"),
        };
      }
      const canManage = session.scopes.includes(AuthAccessWriteScope);
      const canDispatch = canManage && session.scopes.includes(AuthOrchestrationOperateScope);
      const canApprove = canManage && session.scopes.includes(AuthSourceControlWriteScope);
      return {
        name: session.subject,
        agentId: null,
        canManage,
        canDispatch,
        canReview: canDispatch || canApprove,
        canApprove,
      };
    }),
    register: Effect.fn("AgentRegistry.register")((input) =>
      initialize.pipe(
        Effect.andThen(
          sql.withTransaction(
            Effect.gen(function* () {
              const skills = yield* encodeSkills([...new Set(input.skills)]);
              const inserted = yield* sql`
            INSERT INTO t3_a2a_agents (id, name, kind, skills)
                VALUES (${input.id}, ${input.name}, ${input.kind}, ${skills})
            ON CONFLICT(id) DO NOTHING RETURNING id
          `;
              if (inserted.length > 0)
                yield* setRoles(
                  input.id,
                  input.primaryRole ?? "worker",
                  input.secondaryRoles ?? [],
                );
            }),
          ),
        ),
        Effect.asVoid,
        Effect.catch(storageFailure),
      ),
    ),
    assign: Effect.fn("AgentRegistry.assign")((input, sessions) =>
      initialize.pipe(
        Effect.andThen(
          sql.withTransaction(
            Effect.gen(function* () {
              const [agent] = yield* rowsById(input.id);
              if (!agent) return yield* new AgentRegistryError({ reason: "agent" });
              if (agent.activeTicketId !== null)
                return yield* new AgentRegistryError({ reason: "busy" });
              if (input.sessionId) {
                const session = sessions.find(
                  (candidate) => candidate.sessionId === input.sessionId,
                );
                if (!session || !isA2aAgentSession(session.permissions ?? session.scopes)) {
                  return yield* new AgentRegistryError({ reason: "session" });
                }
                const [existing] = yield* boundAgent(input.sessionId);
                if (existing && existing.agentId !== input.id)
                  return yield* new AgentRegistryError({ reason: "session-assigned" });
                yield* sql`INSERT INTO t3_a2a_agent_sessions (session_id, agent_id)
              VALUES (${input.sessionId}, ${input.id}) ON CONFLICT(session_id) DO NOTHING`;
              }
              yield* setRoles(input.id, input.primaryRole, input.secondaryRoles);
            }),
          ),
        ),
        Effect.catchTags({ SqlError: storageFailure, SchemaError: storageFailure }),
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
              yield* sql`DELETE FROM t3_a2a_agent_roles WHERE agent_id = ${id}`;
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
          WHERE id = ${id} AND active_ticket_id IS NULL
            AND (NOT EXISTS(SELECT 1 FROM t3_a2a_agent_roles WHERE agent_id = ${id}) OR EXISTS(
              SELECT 1 FROM t3_a2a_agent_roles WHERE agent_id = ${id} AND
                (primary_role = 'worker' OR EXISTS(SELECT 1 FROM json_each(secondary_roles) WHERE value = 'worker'))
            ))
          RETURNING id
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
