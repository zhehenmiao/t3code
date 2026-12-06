import {
  A2aTicket,
  A2aTicketError,
  type A2aReviewEvent,
  type A2aTicketReject,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";
import * as AgentRegistry from "../agentRegistry/AgentRegistry.ts";

const TicketJson = Schema.fromJsonString(A2aTicket);
const TicketRow = Schema.Struct({ ticket: TicketJson, repositoryKey: Schema.String });
type TicketRow = typeof TicketRow.Type;

type TicketEffect<A> = Effect.Effect<A, A2aTicketError>;
type Dispatcher = { name: string; agentId: string | null };

export class TicketStore extends Context.Service<
  TicketStore,
  {
    readonly list: () => TicketEffect<ReadonlyArray<A2aTicket>>;
    readonly active: () => TicketEffect<ReadonlyArray<TicketRow>>;
    readonly get: (id: string) => TicketEffect<A2aTicket | undefined>;
    readonly create: (row: TicketRow) => TicketEffect<void>;
    readonly submit: (id: string, at: string, dispatcher?: Dispatcher) => TicketEffect<void>;
    readonly rework: (
      input: A2aTicketReject,
      at: string,
      review?: A2aReviewEvent,
    ) => TicketEffect<void>;
    readonly update: (before: A2aTicket, after: A2aTicket) => TicketEffect<void>;
  }
>()("t3/a2aTickets/TicketStore") {}

const encodeTicket = Schema.encodeEffect(TicketJson);

const storageFailure = Effect.fn("TicketStore.storageFailure")((cause: unknown) =>
  Effect.logWarning("A2A ticket storage operation failed", cause).pipe(
    Effect.andThen(Effect.fail(new A2aTicketError({ reason: "storage" }))),
  ),
);

export function changeTicketStatus(
  ticket: A2aTicket,
  status: A2aTicket["status"],
  at: string,
): A2aTicket {
  return { ...ticket, status, updatedAt: at, history: [...ticket.history, { status, at }] };
}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const registry = yield* AgentRegistry.AgentRegistry;
  const initialize = yield* Effect.cached(sql`
    CREATE TABLE IF NOT EXISTS t3_a2a_tickets (
      id TEXT PRIMARY KEY NOT NULL,
      repository_key TEXT NOT NULL,
      status TEXT NOT NULL,
      data TEXT NOT NULL
    )
  `);

  const columns = sql`SELECT data AS ticket, repository_key AS "repositoryKey" FROM t3_a2a_tickets`;
  const activeStates = sql`status IN ('submitted', 'working', 'needs-materials')`;
  const allRows = SqlSchema.findAll({
    Request: Schema.Void,
    Result: TicketRow,
    execute: () => sql`${columns} ORDER BY rowid DESC`,
  });
  const activeRows = SqlSchema.findAll({
    Request: Schema.Void,
    Result: TicketRow,
    execute: () => sql`${columns} WHERE ${activeStates} ORDER BY rowid`,
  });
  const rowsById = SqlSchema.findAll({
    Request: Schema.String,
    Result: TicketRow,
    execute: (id) => sql`${columns} WHERE id = ${id}`,
  });
  const activeInRepository = SqlSchema.findAll({
    Request: Schema.String,
    Result: TicketRow,
    execute: (key) => sql`${columns} WHERE repository_key = ${key} AND ${activeStates}`,
  });

  const reserve = Effect.fn("TicketStore.reserve")(function* ({
    ticket,
    repositoryKey,
  }: TicketRow) {
    const active = yield* activeInRepository(repositoryKey);
    const claimed = new Set(
      active.flatMap(({ ticket }) => ticket.files.map((file) => file.toLowerCase())),
    );
    if (ticket.files.some((file) => claimed.has(file.toLowerCase()))) {
      return yield* new A2aTicketError({ reason: "occupied" });
    }
    if (!(yield* registry.reserve(ticket.assigneeId, ticket.id))) {
      return yield* new A2aTicketError({ reason: "busy" });
    }
  });

  return TicketStore.of({
    list: Effect.fn("TicketStore.list")(() =>
      initialize.pipe(
        Effect.andThen(allRows()),
        Effect.map((rows) => rows.map(({ ticket }) => ticket)),
        Effect.catch(storageFailure),
      ),
    ),
    active: Effect.fn("TicketStore.active")(() =>
      initialize.pipe(Effect.andThen(activeRows()), Effect.catch(storageFailure)),
    ),
    get: Effect.fn("TicketStore.get")((id) =>
      initialize.pipe(
        Effect.andThen(rowsById(id)),
        Effect.map((rows) => rows[0]?.ticket),
        Effect.catch(storageFailure),
      ),
    ),
    create: Effect.fn("TicketStore.create")(({ ticket, repositoryKey }) =>
      initialize.pipe(
        Effect.andThen(encodeTicket(ticket)),
        Effect.flatMap(
          (data) => sql`
        INSERT INTO t3_a2a_tickets (id, repository_key, status, data)
        VALUES (${ticket.id}, ${repositoryKey}, ${ticket.status}, ${data})
        ON CONFLICT(id) DO NOTHING
      `,
        ),
        Effect.asVoid,
        Effect.catch(storageFailure),
      ),
    ),
    submit: Effect.fn("TicketStore.submit")((id, at, dispatcher) =>
      initialize.pipe(
        Effect.andThen(
          sql.withTransaction(
            Effect.gen(function* () {
              const [entry] = yield* rowsById(id);
              if (entry === undefined) return yield* new A2aTicketError({ reason: "state" });
              if (entry.ticket.status !== "draft") return;
              const { ticket } = entry;
              yield* reserve(entry);
              const data = yield* encodeTicket(
                changeTicketStatus(
                  dispatcher === undefined
                    ? ticket
                    : {
                        ...ticket,
                        dispatcherName: dispatcher.name,
                        ...(dispatcher.agentId === null
                          ? {}
                          : { dispatchedByAgentId: dispatcher.agentId }),
                      },
                  "submitted",
                  at,
                ),
              );
              yield* sql`UPDATE t3_a2a_tickets SET status = 'submitted', data = ${data} WHERE id = ${id}`;
            }),
          ),
        ),
        Effect.catchTags({
          SqlError: storageFailure,
          SchemaError: storageFailure,
          AgentRegistryError: storageFailure,
        }),
      ),
    ),
    rework: Effect.fn("TicketStore.rework")((input, at, review) =>
      initialize.pipe(
        Effect.andThen(
          sql.withTransaction(
            Effect.gen(function* () {
              const [entry] = yield* rowsById(input.id);
              if (entry === undefined) return yield* new A2aTicketError({ reason: "state" });
              const { ticket } = entry;
              if (
                ticket.status === "working" &&
                ticket.acceptance?.kind === "rejected" &&
                ticket.acceptance.previousCommit === input.deliveryCommit &&
                ticket.acceptance.reason === input.reason
              )
                return;
              if (
                ticket.status !== "review" ||
                ticket.threadId === null ||
                ticket.delivery === null
              ) {
                return yield* new A2aTicketError({ reason: "state" });
              }
              if (ticket.delivery.commit !== input.deliveryCommit)
                return yield* new A2aTicketError({ reason: "stale-review" });
              yield* reserve(entry);
              const data = yield* encodeTicket(
                changeTicketStatus(
                  {
                    ...ticket,
                    delivery: null,
                    ...(review === undefined
                      ? {}
                      : { reviewHistory: [...(ticket.reviewHistory ?? []), review] }),
                    acceptance: {
                      kind: "rejected",
                      reason: input.reason,
                      previousCommit: input.deliveryCommit,
                    },
                  },
                  "working",
                  at,
                ),
              );
              yield* sql`UPDATE t3_a2a_tickets SET status = 'working', data = ${data} WHERE id = ${input.id}`;
            }),
          ),
        ),
        Effect.catchTags({
          SqlError: storageFailure,
          SchemaError: storageFailure,
          AgentRegistryError: storageFailure,
        }),
      ),
    ),
    update: Effect.fn("TicketStore.update")((before, after) =>
      sql
        .withTransaction(
          Effect.gen(function* () {
            const previous = yield* encodeTicket(before);
            const next = yield* encodeTicket(after);
            const updated = yield* sql`
        UPDATE t3_a2a_tickets SET status = ${after.status}, data = ${next}
        WHERE id = ${after.id} AND data = ${previous} RETURNING id
      `;
            if (
              updated.length > 0 &&
              (after.status === "review" ||
                after.status === "failed" ||
                after.status === "cancelled")
            )
              yield* registry.release(after.id);
            if (updated.length > 0 && before.status === "review" && after.status === "completed") {
              yield* registry.creditCompletion(after.assigneeId);
            }
          }),
        )
        .pipe(Effect.catch(storageFailure)),
    ),
  });
});

export const layer = Layer.effect(TicketStore, make);
