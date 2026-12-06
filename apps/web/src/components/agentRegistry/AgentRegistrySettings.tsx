import styles from "../a2aTickets/collaboration.module.css";
import { useAtomValue } from "@effect/atom-react";
import {
  AgentRegistration,
  type AgentRegistryKind,
  type EnvironmentId,
  type RegisteredAgent,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { AsyncResult } from "effect/reactivity";
import { T, Var, useGT } from "gt-react";
import { BotIcon, PlusIcon } from "lucide-react";
import { useId, useState, type SubmitEvent } from "react";
import { cn, randomUUID } from "~/lib/utils";
import { useAtomCommand } from "~/state/use-atom-command";
import { SettingsPageContainer, SettingsSection } from "../settings/settingsLayout";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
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
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { AgentRoleBadges, AgentRolesDialog } from "./AgentRolesDialog";
import {
  assignAgentRoles,
  registerAgent,
  registeredAgents,
  removeAgent,
} from "./agentRegistryState";

const isRegistration = Schema.is(AgentRegistration);

function AgentCard({
  agent,
  onRemove,
  onEdit,
}: {
  agent: RegisteredAgent;
  onRemove?: () => void;
  onEdit?: () => void;
}) {
  const gt = useGT();
  const kind = agent.kind === "other" ? gt`Other ACP agent` : agent.kind;
  const ticket = agent.activeTicketId;

  return (
    <li className={cn(styles.card, "flex flex-col gap-4 p-4")}>
      <div className="flex items-start gap-3">
        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-icon-muted">
          <BotIcon aria-hidden className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="wrap-anywhere text-sm font-semibold">{agent.name}</h3>
          <p className="wrap-anywhere text-xs text-muted-foreground">{kind}</p>
        </div>
        <Badge
          data-collaboration-status=""
          data-status={ticket === null ? "idle" : "working"}
          variant={ticket === null ? "success" : "warning"}
        >
          {ticket === null ? <T>Idle</T> : <T>Busy</T>}
        </Badge>
      </div>
      <AgentRoleBadges agent={agent} />
      {agent.skills.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5" aria-label={gt`Skills`}>
          {agent.skills.map((skill) => (
            <li key={skill} className="max-w-full">
              <span className="wrap-anywhere rounded-md bg-muted px-2 py-1 text-xs text-foreground">
                {skill}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {ticket === null ? null : (
        <p className="wrap-anywhere text-xs text-muted-foreground">
          <T>
            Current ticket <Var>{ticket}</Var>
          </T>
        </p>
      )}
      <div className="mt-auto flex min-w-0 items-center justify-between gap-2 border-t border-border/50 pt-3">
        <p className="text-xs text-muted-foreground">
          <T>
            Completed tickets <Var>{agent.completedCount}</Var>
          </T>
        </p>
        <div className="flex flex-wrap gap-2">
          {onEdit ? (
            <Button type="button" variant="outline" size="xs" onClick={onEdit}>
              <T>Edit roles</T>
            </Button>
          ) : null}
          {onRemove ? (
            <Button type="button" variant="ghost" size="xs" onClick={onRemove}>
              <T>Remove</T>
            </Button>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function AgentRegistrationDialog({
  environmentId,
  id,
  close,
}: {
  environmentId: EnvironmentId;
  id: string;
  close: () => void;
}) {
  const gt = useGT();
  const register = useAtomCommand(registerAgent);
  const fieldId = useId();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<AgentRegistryKind>("agy");
  const [skills, setSkills] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kinds: ReadonlyArray<{ value: AgentRegistryKind; label: string }> = [
    { value: "agy", label: "Antigravity" },
    { value: "codex", label: "Codex" },
    { value: "claude-code", label: "Claude Code" },
    { value: "other", label: gt`Other ACP agent` },
  ];

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const input = {
      id,
      name: name.trim(),
      kind,
      skills: [
        ...new Set(
          skills
            .split(/[,，]/)
            .map((skill) => skill.trim())
            .filter(Boolean),
        ),
      ],
    };
    if (!isRegistration(input)) {
      setError(gt`Enter a name and at most 12 skills, each 40 characters or fewer.`);
      return;
    }
    setError(null);
    setBusy(true);
    const result = await register({ environmentId, input });
    setBusy(false);
    if (result._tag === "Success") close();
    else setError(gt`Could not register the agent. Try again.`);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogPopup data-collaboration-theme="">
        <form onSubmit={(event) => void submit(event)}>
          <DialogHeader>
            <DialogTitle>
              <T>Register agent</T>
            </DialogTitle>
            <DialogDescription>
              <T>Add a name, type, and skills to this environment.</T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="space-y-2">
              <Label htmlFor={`${fieldId}-name`}>
                <T>Name</T>
              </Label>
              <Input
                id={`${fieldId}-name`}
                value={name}
                maxLength={80}
                required
                disabled={busy}
                onChange={(event) => setName(event.currentTarget.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${fieldId}-kind`}>
                <T>Agent type</T>
              </Label>
              <Select
                items={kinds}
                value={kind}
                disabled={busy}
                onValueChange={(value) => {
                  if (value !== null) setKind(value);
                }}
              >
                <SelectTrigger id={`${fieldId}-kind`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup>
                  {kinds.map(({ value, label }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${fieldId}-skills`}>
                <T>Skills</T>
              </Label>
              <Input
                id={`${fieldId}-skills`}
                aria-describedby={`${fieldId}-hint`}
                value={skills}
                maxLength={600}
                disabled={busy}
                onChange={(event) => setSkills(event.currentTarget.value)}
              />
              <p id={`${fieldId}-hint`} className="text-xs text-muted-foreground">
                <T>Separate skills with commas.</T>
              </p>
            </div>
            {error ? (
              <p role="alert" className="text-sm text-destructive-foreground">
                {error}
              </p>
            ) : null}
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" disabled={busy} />}>
              <T>Cancel</T>
            </DialogClose>
            <Button type="submit" disabled={busy || name.trim().length === 0}>
              {busy ? <T>Registering…</T> : <T>Register agent</T>}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}

function RemoveAgentDialog({
  agent,
  environmentId,
  close,
}: {
  agent: RegisteredAgent;
  environmentId: EnvironmentId;
  close: () => void;
}) {
  const remove = useAtomCommand(removeAgent);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function confirm() {
    setFailed(false);
    setBusy(true);
    const result = await remove({ environmentId, input: { id: agent.id } });
    setBusy(false);
    if (result._tag === "Success") close();
    else setFailed(true);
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
            <T>Remove agent</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Remove <Var>{agent.name}</Var> from the agent directory?
            </T>
          </DialogDescription>
        </DialogHeader>
        {failed ? (
          <DialogPanel>
            <p role="alert" className="text-sm text-destructive-foreground">
              <T>Could not remove the agent. Try again.</T>
            </p>
          </DialogPanel>
        ) : null}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" disabled={busy} />}>
            <T>Cancel</T>
          </DialogClose>
          <Button variant="destructive" disabled={busy} onClick={() => void confirm()}>
            <T>Remove</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function AgentRegistrySettings({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const result = useAtomValue(registeredAgents({ environmentId, input: {} }));
  const canRegister = useAtomValue(registerAgent.permissionAtom(environmentId));
  const canRemove = useAtomValue(removeAgent.permissionAtom(environmentId));
  const canAssign = useAtomValue(assignAgentRoles.permissionAtom(environmentId));
  const [registrationId, setRegistrationId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<RegisteredAgent | null>(null);
  const [editing, setEditing] = useState<RegisteredAgent | null>(null);
  const agents = AsyncResult.getOrElse(result, () => []);

  return (
    <SettingsPageContainer className={cn(styles.settings)}>
      <SettingsSection
        title={gt`Agent directory`}
        description={<T>Manage the agents registered for collaboration on this environment.</T>}
        variant="plain"
        headerAction={
          canRegister ? (
            <Button size="sm" onClick={() => setRegistrationId(randomUUID())}>
              <PlusIcon aria-hidden /> <T>Register agent</T>
            </Button>
          ) : null
        }
      >
        {result._tag === "Failure" ? (
          <p role="alert" className="text-sm text-destructive-foreground">
            <T>Could not load the agent directory.</T>
          </p>
        ) : null}
        {result._tag === "Initial" ? (
          <p role="status" className="text-sm text-muted-foreground">
            <T>Loading agents…</T>
          </p>
        ) : null}
        {result._tag === "Success" && agents.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">
            <T>No agents registered yet.</T>
          </p>
        ) : null}
        {agents.length > 0 ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {agents.map((agent) => (
              <AgentCard
                key={agent.id}
                agent={agent}
                {...(canRemove && agent.activeTicketId === null
                  ? { onRemove: () => setRemoving(agent) }
                  : {})}
                {...(canAssign && agent.activeTicketId === null
                  ? { onEdit: () => setEditing(agent) }
                  : {})}
              />
            ))}
          </ul>
        ) : null}
      </SettingsSection>
      {registrationId === null ? null : (
        <AgentRegistrationDialog
          environmentId={environmentId}
          id={registrationId}
          close={() => setRegistrationId(null)}
        />
      )}
      {removing === null ? null : (
        <RemoveAgentDialog
          environmentId={environmentId}
          agent={removing}
          close={() => setRemoving(null)}
        />
      )}
      {editing === null ? null : (
        <AgentRolesDialog
          agent={editing}
          environmentId={environmentId}
          close={() => setEditing(null)}
        />
      )}
    </SettingsPageContainer>
  );
}
