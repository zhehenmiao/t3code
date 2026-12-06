import * as Rpc from "effect/rpc/Rpc";
import * as Schema from "effect/Schema";
import { AgentRegistration } from "./agentRegistry.ts";
import { EnvironmentAuthorizationError } from "./auth.ts";
import { ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { ModelSelection } from "./modelSelection.ts";

export const A2A_TICKET_METHODS = {
  list: "a2aTickets.list",
  create: "a2aTickets.create",
  dispatch: "a2aTickets.dispatch",
  preview: "a2aTickets.preview",
  approve: "a2aTickets.approve",
  reject: "a2aTickets.reject",
} as const;

export const A2aTicketStatus = Schema.Literals([
  "draft",
  "submitted",
  "working",
  "needs-materials",
  "review",
  "completed",
  "failed",
  "cancelled",
]);
export type A2aTicketStatus = typeof A2aTicketStatus.Type;

export const A2aTicketFailure = Schema.Literals([
  "launch",
  "run",
  "worktree",
  "no-delivery",
  "file-scope",
]);
export type A2aTicketFailure = typeof A2aTicketFailure.Type;

const A2aTicketId = Schema.String.check(Schema.isPattern(/^T3-[0-9a-f-]{36}$/));
const TicketPath = TrimmedNonEmptyString.check(Schema.isMaxLength(240));
const Commit = Schema.String.check(Schema.isPattern(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/));
const ReviewReason = TrimmedNonEmptyString.check(Schema.isMaxLength(2000));

export const A2aTicketReview = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("conflict"),
    targetBranch: Schema.String,
    files: Schema.Array(Schema.String),
  }),
  Schema.Struct({ kind: Schema.Literal("approved"), targetBranch: Schema.String, commit: Commit }),
  Schema.Struct({ kind: Schema.Literal("rejected"), previousCommit: Commit, reason: ReviewReason }),
]);
export type A2aTicketReview = typeof A2aTicketReview.Type;

export const A2aReviewEvent = Schema.Struct({
  kind: Schema.Literals(["approved", "rejected", "conflict"]),
  reviewerName: Schema.String,
  reviewerAgentId: Schema.optionalKey(AgentRegistration.fields.id),
  at: Schema.String,
});
export type A2aReviewEvent = typeof A2aReviewEvent.Type;

export const A2aTicketPreview = Schema.Struct({
  targetBranch: Schema.String,
  targetCommit: Commit,
  deliveryCommit: Commit,
  patch: Schema.String,
  truncated: Schema.Boolean,
});
export type A2aTicketPreview = typeof A2aTicketPreview.Type;

export const A2aTicketApprove = Schema.Struct({
  id: A2aTicketId,
  targetCommit: Commit,
  deliveryCommit: Commit,
});
export type A2aTicketApprove = typeof A2aTicketApprove.Type;
export const A2aTicketReject = Schema.Struct({
  id: A2aTicketId,
  deliveryCommit: Commit,
  reason: ReviewReason,
});
export type A2aTicketReject = typeof A2aTicketReject.Type;

export const A2aTicketCreate = Schema.Struct({
  id: A2aTicketId,
  projectId: ProjectId,
  assigneeId: AgentRegistration.fields.id,
  title: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
  requestedBy: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(80))),
  description: TrimmedNonEmptyString.check(Schema.isMaxLength(6000)),
  baseBranch: TrimmedNonEmptyString.check(Schema.isMaxLength(120)),
  files: Schema.Array(TicketPath).check(Schema.isMinLength(1), Schema.isMaxLength(32)),
  modelSelection: ModelSelection,
});
export type A2aTicketCreate = typeof A2aTicketCreate.Type;

export const A2aTicket = Schema.Struct({
  ...A2aTicketCreate.fields,
  requestedBy: Schema.String,
  assigneeName: Schema.String,
  createdByAgentId: Schema.optionalKey(AgentRegistration.fields.id),
  dispatchedByAgentId: Schema.optionalKey(AgentRegistration.fields.id),
  dispatcherName: Schema.optionalKey(Schema.String),
  providerName: Schema.String,
  repository: Schema.String,
  branch: Schema.String,
  status: A2aTicketStatus,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  threadId: Schema.NullOr(ThreadId),
  worktree: Schema.NullOr(Schema.String),
  baseCommit: Schema.NullOr(Commit),
  delivery: Schema.NullOr(
    Schema.Struct({ commit: Commit, branch: Schema.String, files: Schema.Array(Schema.String) }),
  ),
  failure: Schema.NullOr(A2aTicketFailure),
  acceptance: Schema.optionalKey(A2aTicketReview),
  reviewHistory: Schema.optionalKey(Schema.Array(A2aReviewEvent)),
  history: Schema.Array(Schema.Struct({ status: A2aTicketStatus, at: Schema.String })),
});
export type A2aTicket = typeof A2aTicket.Type;

export class A2aTicketError extends Schema.TaggedError<A2aTicketError>()("A2aTicketError", {
  reason: Schema.Literals([
    "storage",
    "project",
    "branch",
    "files",
    "provider",
    "agent",
    "busy",
    "occupied",
    "state",
    "git",
    "stale-review",
    "forbidden",
    "self-review",
    "own-dispatch",
    "assignee-role",
  ]),
}) {}

const error = Schema.Union([A2aTicketError, EnvironmentAuthorizationError]);

export const a2aTicketRpcs = [
  Rpc.make(A2A_TICKET_METHODS.list, {
    payload: Schema.Struct({}),
    success: Schema.Array(A2aTicket),
    error,
  }),
  Rpc.make(A2A_TICKET_METHODS.create, { payload: A2aTicketCreate, error }),
  Rpc.make(A2A_TICKET_METHODS.dispatch, { payload: Schema.Struct({ id: A2aTicketId }), error }),
  Rpc.make(A2A_TICKET_METHODS.preview, {
    payload: Schema.Struct({ id: A2aTicketId }),
    success: A2aTicketPreview,
    error,
  }),
  Rpc.make(A2A_TICKET_METHODS.approve, {
    payload: A2aTicketApprove,
    success: A2aTicketReview,
    error,
  }),
  Rpc.make(A2A_TICKET_METHODS.reject, { payload: A2aTicketReject, error }),
] as const;
