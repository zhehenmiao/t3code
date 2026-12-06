import {
  AgentRegistryError,
  AgentRole,
  isA2aAgentSession,
  type AuthSessionId,
  type EnvironmentId,
  type RegisteredAgent,
} from "@t3tools/contracts";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { useId, useState } from "react";
import { authEnvironment } from "~/state/auth";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { assignAgentRoles } from "./agentRegistryState";

const isRegistryError = Schema.is(AgentRegistryError);

function useRoleLabels() {
  const gt = useGT();
  return { orchestrator: gt`Orchestrator`, worker: gt`Worker`, verifier: gt`Verifier` };
}

export function AgentRoleBadges({ agent }: { agent: RegisteredAgent }) {
  const labels = useRoleLabels();
  return (
    <div className="flex flex-wrap gap-1.5">
      <Badge variant="info">{labels[agent.primaryRole]}</Badge>
      {agent.secondaryRoles.map((role) => (
        <Badge key={role} variant="secondary">
          {labels[role]}
        </Badge>
      ))}
    </div>
  );
}

export function AgentRolesDialog({
  agent,
  environmentId,
  close,
}: {
  agent: RegisteredAgent;
  environmentId: EnvironmentId;
  close: () => void;
}) {
  const gt = useGT();
  const labels = useRoleLabels();
  const assign = useAtomCommand(assignAgentRoles, { reportFailure: false });
  const id = useId();
  const [primaryRole, setPrimaryRole] = useState(agent.primaryRole);
  const [secondaryRoles, setSecondaryRoles] = useState(agent.secondaryRoles);
  const [sessionId, setSessionId] = useState<AuthSessionId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const access = useEnvironmentQuery(authEnvironment.accessChanges({ environmentId, input: null }));
  const sessions = access.data?.type === "snapshot" ? access.data.payload.clientSessions : [];
  const sessionItems = sessions
    .filter((session) => isA2aAgentSession(session.permissions ?? session.scopes))
    .map(({ client: { label }, subject, sessionId }) => ({
      value: sessionId,
      label: `${label ?? subject} · ${sessionId.slice(-8)}`,
    }));
  const roleItems = AgentRole.literals.map((role) => ({ value: role, label: labels[role] }));

  async function save() {
    setBusy(true);
    setError(null);
    const result = await assign({
      environmentId,
      input: {
        id: agent.id,
        primaryRole,
        secondaryRoles,
        ...(sessionId === null ? {} : { sessionId }),
      },
    });
    setBusy(false);
    if (result._tag === "Success") return close();
    const cause = squashAtomCommandFailure(result);
    if (isRegistryError(cause) && cause.reason === "session-assigned") {
      return setError(gt`That session already represents another agent. Pair a new session.`);
    }
    setError(gt`Could not save agent roles. Check the session and whether the agent is busy.`);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogPopup data-collaboration-theme="">
        <DialogHeader>
          <DialogTitle>
            <T>Agent roles</T>
          </DialogTitle>
          <DialogDescription>{agent.name}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="space-y-2">
            <Label htmlFor={`${id}-primary`}>
              <T>Primary role</T>
            </Label>
            <Select
              items={roleItems}
              value={primaryRole}
              disabled={busy}
              onValueChange={(value) => {
                if (value === null) return;
                setPrimaryRole(value);
                setSecondaryRoles((roles) => roles.filter((role) => role !== value));
              }}
            >
              <SelectTrigger id={`${id}-primary`}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                {roleItems.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">
              <T>Additional roles</T>
            </legend>
            {roleItems
              .filter(({ value }) => value !== primaryRole)
              .map(({ value, label }) => (
                <div key={value} className="flex items-center gap-2">
                  <Checkbox
                    id={`${id}-${value}`}
                    checked={secondaryRoles.includes(value)}
                    disabled={busy}
                    onCheckedChange={(checked) =>
                      setSecondaryRoles((roles) =>
                        checked ? [...roles, value] : roles.filter((role) => role !== value),
                      )
                    }
                  />
                  <Label htmlFor={`${id}-${value}`}>{label}</Label>
                </div>
              ))}
          </fieldset>
          <div className="space-y-2">
            <Label htmlFor={`${id}-session`}>
              <T>Bind a paired session</T>
            </Label>
            <Select
              items={sessionItems}
              value={sessionId}
              onValueChange={setSessionId}
              disabled={busy || sessionItems.length === 0}
            >
              <SelectTrigger id={`${id}-session`}>
                <SelectValue placeholder={gt`Select a session (optional)`} />
              </SelectTrigger>
              <SelectPopup>
                {sessionItems.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
            <p className="text-xs text-muted-foreground">
              <T>
                Use a pairing with only Orchestration read access. Revoke a bound session in Sharing
                & access.
              </T>
            </p>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive-foreground">
              {error}
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" disabled={busy} />}>
            <T>Cancel</T>
          </DialogClose>
          <Button type="button" disabled={busy} onClick={() => void save()}>
            <T>Save roles</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
