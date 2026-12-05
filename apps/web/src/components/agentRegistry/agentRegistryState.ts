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
