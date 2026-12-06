import { AGENT_REGISTRY_METHODS } from "@t3tools/contracts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
} from "@t3tools/client-runtime/state/runtime";
import * as Effect from "effect/Effect";
import { connectionAtomRuntime } from "~/connection/runtime";

export const registeredAgents = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "agent-registry:list",
  tag: AGENT_REGISTRY_METHODS.list,
  refreshIntervalMs: 15_000,
});

export const collaborationAccess = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "agent-registry:access",
  tag: AGENT_REGISTRY_METHODS.access,
  refreshIntervalMs: 5_000,
});

export const assignAgentRoles = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "agent-registry:assign",
  tag: AGENT_REGISTRY_METHODS.assign,
  onSuccess: ({ environmentId }, registry) =>
    Effect.sync(() => {
      registry.refresh(registeredAgents({ environmentId, input: {} }));
      registry.refresh(collaborationAccess({ environmentId, input: {} }));
    }),
});

export const registerAgent = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "agent-registry:register",
  tag: AGENT_REGISTRY_METHODS.register,
  onSuccess: ({ environmentId }, registry) =>
    Effect.sync(() => registry.refresh(registeredAgents({ environmentId, input: {} }))),
});

export const removeAgent = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "agent-registry:remove",
  tag: AGENT_REGISTRY_METHODS.remove,
  onSuccess: ({ environmentId }, registry) =>
    Effect.sync(() => registry.refresh(registeredAgents({ environmentId, input: {} }))),
});
