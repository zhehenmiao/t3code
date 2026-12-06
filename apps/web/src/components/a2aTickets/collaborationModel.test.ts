import { ProjectId, ProviderInstanceId, type A2aTicket } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { filterTicketBoard, getAgentPresence, projectCollaboration } from "./collaborationModel";

const at = "2026-12-05T00:00:00.000Z";
const dispatchAt = "2026-12-05T00:01:00.000Z";
const deliveredAt = "2026-12-05T00:02:00.000Z";
const reviewedAt = "2026-12-05T00:03:00.000Z";
const commit = "a".repeat(40);
const ticket: A2aTicket = {
  id: "T3-36937afe-eb56-43cb-951d-4fd1ad510001",
  projectId: ProjectId.make("demo"),
  assigneeId: "00000000-0000-4000-8000-000000000001",
  assigneeName: "Worker",
  title: "Prepare notes",
  requestedBy: "Requester",
  description: "Update the assigned file.",
  baseBranch: "main",
  files: ["notes.md"],
  modelSelection: { instanceId: ProviderInstanceId.make("acp"), model: "fixture" },
  providerName: "ACP",
  repository: "/demo",
  branch: "a2a/notes",
  status: "review",
  createdAt: at,
  updatedAt: reviewedAt,
  threadId: null,
  worktree: "/demo-worktree",
  baseCommit: null,
  failure: null,
  delivery: { commit, branch: "a2a/notes", files: ["notes.md"] },
  history: [
    { at, status: "draft" },
    { at: dispatchAt, status: "submitted" },
    { at: deliveredAt, status: "review" },
  ],
};

describe("collaboration projection", () => {
  it("places a current merge conflict in attention while preserving the delivery and handoff", () => {
    const review = { kind: "conflict", at: reviewedAt, reviewerName: "Verifier" } as const;
    const result = projectCollaboration(
      [
        {
          ...ticket,
          dispatcherName: "Owner",
          acceptance: { kind: "conflict", targetBranch: "main", files: ["notes.md"] },
          reviewHistory: [{ ...review, reviewerAgentId: "00000000-0000-4000-8000-000000000002" }],
        },
      ],
      [],
    );
    expect(result.board.review).toEqual([]);
    expect(result.board.attention[0]?.enteredAt).toBe(reviewedAt);
    expect(result.deliveries.get(ticket.assigneeId)?.commit).toBe(commit);
    expect(
      result.relations.map((relation) => ({
        who: relation.coordinator.name,
        events: relation.events.map(({ kind, towardWorker }) => [kind, towardWorker]),
      })),
    ).toEqual([
      { who: "Verifier", events: [["conflict", true]] },
      {
        who: "Owner",
        events: [
          ["delivered", false],
          ["dispatched", true],
        ],
      },
    ]);
  });

  it("keeps a returned delivery visible and leaves legacy reviewer and dispatcher unidentified", () => {
    const result = projectCollaboration(
      [
        {
          ...ticket,
          status: "working",
          delivery: null,
          history: [...ticket.history, { at: reviewedAt, status: "working" }],
          acceptance: { kind: "rejected", reason: "Add a date.", previousCommit: commit },
        },
      ],
      [],
    );
    expect(result.active.get(ticket.assigneeId)?.id).toBe(ticket.id);
    expect(result.deliveries.get(ticket.assigneeId)?.at).toBe(deliveredAt);
    expect(result.relations.map(({ coordinator }) => coordinator)).toEqual([
      { id: "unknown-reviewer", name: null },
      { id: "unknown-dispatcher", name: null },
    ]);
  });

  it("combines assignee, ticket ID, and file search across lanes", () => {
    const other = { ...ticket, assigneeId: "other", status: "completed" } as const;
    const { board } = projectCollaboration([ticket, other], []);
    const filtered = filterTicketBoard(board, " NOTES.MD  36937afe ", ticket.assigneeId);
    expect(filtered.review.map(({ ticket: match }) => match)).toEqual([ticket]);
    expect(filtered.done).toEqual([]);
    expect(filterTicketBoard(board, "missing notes.md").review).toEqual([]);
  });

  it("distinguishes blocked work from stale registration state after tickets load", () => {
    expect(getAgentPresence({ ...ticket, status: "needs-materials" }, ticket.id, true)).toBe(
      "needs-materials",
    );
    expect(getAgentPresence({ ...ticket, status: "working" }, null, true)).toBe("working");
    expect(getAgentPresence(undefined, ticket.id, false)).toBe("working");
    expect(getAgentPresence(undefined, ticket.id, true)).toBe("idle");
  });
});
