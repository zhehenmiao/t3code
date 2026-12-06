import type { A2aTicket, A2aTicketStatus, RegisteredAgent } from "@t3tools/contracts";

export const lanes = ["draft", "active", "attention", "review", "done"] as const;
export type Lane = (typeof lanes)[number];

export type TicketBoard = Record<Lane, Array<{ ticket: A2aTicket; enteredAt: string }>>;

export function filterTicketBoard(
  board: TicketBoard,
  query: string,
  agentId?: string,
): TicketBoard {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (terms.length === 0 && !agentId) return board;

  function matches({ ticket }: TicketBoard[Lane][number]) {
    if (agentId && ticket.assigneeId !== agentId) return false;
    const text = [ticket.title, ticket.id, ticket.assigneeName, ticket.repository, ...ticket.files]
      .join("\n")
      .toLowerCase();
    return terms.every((term) => text.includes(term));
  }

  return {
    draft: board.draft.filter(matches),
    active: board.active.filter(matches),
    attention: board.attention.filter(matches),
    review: board.review.filter(matches),
    done: board.done.filter(matches),
  };
}

export function getAgentPresence(
  current: A2aTicket | undefined,
  registeredTicketId: string | null,
  ticketsLoaded: boolean,
) {
  if (current?.status === "needs-materials") return "needs-materials" as const;
  if (current || (!ticketsLoaded && registeredTicketId)) return "working" as const;
  return "idle" as const;
}

const laneByStatus: Record<A2aTicketStatus, Lane> = {
  draft: "draft",
  submitted: "active",
  working: "active",
  "needs-materials": "attention",
  review: "review",
  completed: "done",
  failed: "attention",
  cancelled: "done",
};

type HandoffKind =
  | "dispatched"
  | "delivered"
  | "needs-materials"
  | "failed"
  | "approved"
  | "rejected"
  | "conflict";

interface Participant {
  id: string;
  name: string | null;
}

export interface Handoff {
  ticket: A2aTicket;
  at: string;
  kind: HandoffKind;
  towardWorker: boolean;
}

export interface HandoffRelation {
  id: string;
  coordinator: Participant;
  worker: Participant;
  events: Handoff[];
}

const eventByStatus: Partial<Record<A2aTicketStatus, HandoffKind>> = {
  submitted: "dispatched",
  review: "delivered",
  "needs-materials": "needs-materials",
  failed: "failed",
};

export function projectCollaboration(
  tickets: readonly A2aTicket[],
  agents: readonly RegisteredAgent[],
) {
  const board: TicketBoard = {
    draft: [],
    active: [],
    attention: [],
    review: [],
    done: [],
  };
  const deliveries = new Map<string, { ticket: A2aTicket; at: string; commit: string }>();
  const active = new Map<string, A2aTicket>();
  const relations = new Map<string, HandoffRelation>();
  const agentNames = new Map(agents.map(({ id, name }) => [id, name]));

  for (const ticket of tickets) {
    const current = ticket.history.at(-1);
    const blockedReview = ticket.status === "review" && ticket.acceptance?.kind === "conflict";
    board[blockedReview ? "attention" : laneByStatus[ticket.status]].push({
      ticket,
      enteredAt: blockedReview
        ? (ticket.reviewHistory?.findLast(({ kind }) => kind === "conflict")?.at ??
          ticket.updatedAt)
        : (current?.at ?? ticket.createdAt),
    });
    if (["submitted", "working", "needs-materials"].includes(ticket.status)) {
      active.set(ticket.assigneeId, ticket);
    }
    const dispatcher: Participant = {
      id:
        ticket.dispatchedByAgentId ??
        (ticket.dispatcherName ? `owner:${ticket.dispatcherName}` : "unknown-dispatcher"),
      name: ticket.dispatcherName ?? agentNames.get(ticket.dispatchedByAgentId ?? "") ?? null,
    };
    const worker: Participant = { id: ticket.assigneeId, name: ticket.assigneeName };
    function addEvent(coordinator: Participant, event: Omit<Handoff, "ticket">) {
      const id = JSON.stringify([coordinator.id, worker.id]);
      const relation = relations.get(id) ?? { id, coordinator, worker, events: [] };
      relation.events.push({ ticket, ...event });
      relations.set(id, relation);
    }
    let deliveryAt: string | undefined;
    let previous: A2aTicketStatus | undefined;
    for (const { status, at } of ticket.history) {
      const kind = eventByStatus[status];
      if (kind && status !== previous) {
        addEvent(dispatcher, { kind, at, towardWorker: kind === "dispatched" });
        if (kind === "delivered") deliveryAt = at;
      }
      previous = status;
    }
    const commit =
      ticket.delivery?.commit ??
      (ticket.acceptance?.kind === "rejected" ? ticket.acceptance.previousCommit : undefined);
    if (commit && deliveryAt && deliveryAt > (deliveries.get(worker.id)?.at ?? "")) {
      deliveries.set(worker.id, { ticket, at: deliveryAt, commit });
    }
    for (const review of ticket.reviewHistory ?? []) {
      addEvent(
        { id: review.reviewerAgentId ?? `owner:${review.reviewerName}`, name: review.reviewerName },
        { at: review.at, kind: review.kind, towardWorker: true },
      );
    }
    if (!ticket.reviewHistory?.length && ticket.acceptance) {
      const kind = ticket.acceptance.kind;
      const at =
        kind === "approved"
          ? current?.at
          : kind === "rejected"
            ? ticket.history.findLast(({ status }) => status === "working")?.at
            : ticket.updatedAt;
      if (at) addEvent({ id: "unknown-reviewer", name: null }, { kind, at, towardWorker: true });
    }
  }
  for (const lane of lanes) board[lane].sort((a, b) => b.enteredAt.localeCompare(a.enteredAt));
  for (const relation of relations.values()) {
    relation.events.sort((a, b) => b.at.localeCompare(a.at));
  }
  return {
    board,
    active,
    deliveries,
    relations: Array.from(relations.values()).sort((a, b) =>
      (b.events[0]?.at ?? "").localeCompare(a.events[0]?.at ?? ""),
    ),
  };
}
