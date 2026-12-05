import * as Rpc from "effect/rpc/Rpc";
import * as Schema from "effect/Schema";
import { EnvironmentAuthorizationError } from "./auth.ts";
import { TrimmedNonEmptyString } from "./baseSchemas.ts";

export const AGENT_REGISTRY_METHODS = {
  list: "agentRegistry.list",
  register: "agentRegistry.register",
  remove: "agentRegistry.remove",
} as const;

export const AgentRegistryKind = Schema.Literals(["agy", "codex", "claude-code", "other"]);
export type AgentRegistryKind = typeof AgentRegistryKind.Type;

export const AgentRegistration = Schema.Struct({
  id: Schema.String.check(Schema.isUUID()),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(80)),
  kind: AgentRegistryKind,
  skills: Schema.Array(TrimmedNonEmptyString.check(Schema.isMaxLength(40))).check(
    Schema.isMaxLength(12),
  ),
});
export type AgentRegistration = typeof AgentRegistration.Type;

export const RegisteredAgent = Schema.Struct({
  ...AgentRegistration.fields,
  activeTicketId: Schema.NullOr(TrimmedNonEmptyString),
  completedCount: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});
export type RegisteredAgent = typeof RegisteredAgent.Type;

export class AgentRegistryError extends Schema.TaggedError<AgentRegistryError>()(
  "AgentRegistryError",
  { reason: Schema.Literals(["storage", "busy"]) },
) {}

const error = Schema.Union([AgentRegistryError, EnvironmentAuthorizationError]);

export const agentRegistryRpcs = [
  Rpc.make(AGENT_REGISTRY_METHODS.list, {
    payload: Schema.Struct({}),
    success: Schema.Array(RegisteredAgent),
    error,
  }),
  Rpc.make(AGENT_REGISTRY_METHODS.register, { payload: AgentRegistration, error }),
  Rpc.make(AGENT_REGISTRY_METHODS.remove, {
    payload: Schema.Struct({ id: AgentRegistration.fields.id }),
    error,
  }),
] as const;
