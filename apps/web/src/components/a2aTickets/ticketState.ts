import { A2A_TICKET_METHODS } from "@t3tools/contracts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
} from "@t3tools/client-runtime/state/runtime";
import * as Effect from "effect/Effect";
import { connectionAtomRuntime } from "~/connection/runtime";
import { registeredAgents } from "../agentRegistry/agentRegistryState";

export const ticketQuery = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "a2a-tickets:list",
  tag: A2A_TICKET_METHODS.list,
  refreshIntervalMs: 2_000,
});

export const createTicket = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "a2a-tickets:create",
  tag: A2A_TICKET_METHODS.create,
  onSuccess: ({ environmentId }, registry) =>
    Effect.sync(() => registry.refresh(ticketQuery({ environmentId, input: {} }))),
});

export const dispatchTicket = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "a2a-tickets:dispatch",
  tag: A2A_TICKET_METHODS.dispatch,
  onSuccess: ({ environmentId }, registry) =>
    Effect.sync(() => {
      registry.refresh(ticketQuery({ environmentId, input: {} }));
      registry.refresh(registeredAgents({ environmentId, input: {} }));
    }),
});

export const ticketPreview = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "a2a-tickets:preview",
  tag: A2A_TICKET_METHODS.preview,
  staleTimeMs: 0,
});

export const approveTicket = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "a2a-tickets:approve",
  tag: A2A_TICKET_METHODS.approve,
  onSuccess: ({ environmentId }, registry) =>
    Effect.sync(() => {
      registry.refresh(ticketQuery({ environmentId, input: {} }));
      registry.refresh(registeredAgents({ environmentId, input: {} }));
    }),
});

export const rejectTicket = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "a2a-tickets:reject",
  tag: A2A_TICKET_METHODS.reject,
  onSuccess: ({ environmentId }, registry) =>
    Effect.sync(() => {
      registry.refresh(ticketQuery({ environmentId, input: {} }));
      registry.refresh(registeredAgents({ environmentId, input: {} }));
    }),
});
