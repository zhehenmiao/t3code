import * as Rpc from "effect/rpc/Rpc";
import * as Schema from "effect/Schema";
import {
  AuthOrchestrationReadScope,
  EnvironmentAuthorizationError,
  type AuthEnvironmentScope,
} from "./auth.ts";
import { AuthSessionId, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const AGENT_REGISTRY_METHODS = {
  list: "agentRegistry.list",
  register: "agentRegistry.register",
  remove: "agentRegistry.remove",
  access: "agentRegistry.access",
  assign: "agentRegistry.assign",
} as const;

export const AgentRegistryKind = Schema.Literals(["agy", "codex", "claude-code", "other"]);
export type AgentRegistryKind = typeof AgentRegistryKind.Type;

export const AgentRole = Schema.Literals(["orchestrator", "worker", "verifier"]);
export type AgentRole = typeof AgentRole.Type;

const roles = {
  primaryRole: AgentRole,
  secondaryRoles: Schema.Array(AgentRole).check(Schema.isMaxLength(2)),
};

export const AgentRoleAssignment = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  ...roles,
  sessionId: Schema.optionalKey(AuthSessionId),
});
export type AgentRoleAssignment = typeof AgentRoleAssignment.Type;

export function isA2aAgentSession(scopes: ReadonlyArray<AuthEnvironmentScope>): boolean {
  return scopes.length === 1 && scopes[0] === AuthOrchestrationReadScope;
}

export const A2aAccess = Schema.Struct({
  agentId: Schema.NullOr(Schema.String),
  canManage: Schema.Boolean,
  canDispatch: Schema.Boolean,
  canReview: Schema.Boolean,
  canApprove: Schema.Boolean,
});
export type A2aAccess = typeof A2aAccess.Type;

export const AgentRegistration = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(80)),
  kind: AgentRegistryKind,
  skills: Schema.Array(TrimmedNonEmptyString.check(Schema.isMaxLength(40))).check(
    Schema.isMaxLength(12),
  ),
  primaryRole: Schema.optionalKey(roles.primaryRole),
  secondaryRoles: Schema.optionalKey(roles.secondaryRoles),
});
export type AgentRegistration = typeof AgentRegistration.Type;

export const RegisteredAgent = Schema.Struct({
  ...AgentRegistration.fields,
  ...roles,
  activeTicketId: Schema.NullOr(TrimmedNonEmptyString),
  completedCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});
export type RegisteredAgent = typeof RegisteredAgent.Type;

export class AgentRegistryError extends Schema.TaggedError<AgentRegistryError>()(
  "AgentRegistryError",
  { reason: Schema.Literals(["storage", "busy", "agent", "session", "session-assigned"]) },
) {}

const error = Schema.Union([AgentRegistryError, EnvironmentAuthorizationError]);

export const agentRegistryRpcs = [
  Rpc.make(AGENT_REGISTRY_METHODS.list, {
    payload: Schema.Struct({}),
    success: Schema.Array(RegisteredAgent),
    error,
  }),
  Rpc.make(AGENT_REGISTRY_METHODS.register, { payload: AgentRegistration, error }),
  Rpc.make(AGENT_REGISTRY_METHODS.access, {
    payload: Schema.Struct({}),
    success: A2aAccess,
    error,
  }),
  Rpc.make(AGENT_REGISTRY_METHODS.assign, { payload: AgentRoleAssignment, error }),
  Rpc.make(AGENT_REGISTRY_METHODS.remove, {
    payload: Schema.Struct({ id: AgentRegistration.fields.id }),
    error,
  }),
] as const;
