import { A2aTicketError, type A2aTicket } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import type { CollaborationActor } from "../agentRegistry/AgentRegistry.ts";

export const authorizeReview = Effect.fn("TicketAuthorization.authorizeReview")(function* (
  actor: CollaborationActor,
  ticket: A2aTicket,
  merge: boolean,
) {
  if (actor.agentId !== null) {
    if (actor.agentId === ticket.assigneeId)
      return yield* new A2aTicketError({ reason: "self-review" });
    if (actor.agentId === ticket.createdByAgentId || actor.agentId === ticket.dispatchedByAgentId) {
      return yield* new A2aTicketError({ reason: "own-dispatch" });
    }
  }
  if (!actor.canReview || (merge && !actor.canApprove))
    return yield* new A2aTicketError({ reason: "forbidden" });
});
