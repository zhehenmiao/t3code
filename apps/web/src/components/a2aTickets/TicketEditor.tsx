import { A2aTicketCreate, type EnvironmentId, type RegisteredAgent } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { useId, useState, type SubmitEvent } from "react";
import { useEnvironmentProviders } from "~/state/environments";
import { useProjects } from "~/state/entities";
import { useAtomCommand } from "~/state/use-atom-command";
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
import { Textarea } from "../ui/textarea";
import { createTicket } from "./ticketState";

function TicketSelect<Value extends string>({
  id,
  label,
  value,
  items,
  disabled,
  change,
}: {
  id: string;
  label: string;
  value: Value | null;
  items: ReadonlyArray<{ value: Value; label: string }>;
  disabled: boolean;
  change: (value: Value | null) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select
        items={items}
        value={value}
        onValueChange={change}
        disabled={disabled || items.length === 0}
      >
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectPopup data-collaboration-theme="">
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
    </div>
  );
}

const isTicket = Schema.is(A2aTicketCreate);

export function TicketEditor({
  environmentId,
  agents,
  showRequester,
  id,
  close,
  onCreated = close,
}: {
  environmentId: EnvironmentId;
  agents: ReadonlyArray<RegisteredAgent>;
  showRequester: boolean;
  id: string;
  close: () => void;
  onCreated?: () => void;
}) {
  const gt = useGT();
  const create = useAtomCommand(createTicket);
  const idPrefix = useId();
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const providers = (useEnvironmentProviders().get(environmentId) ?? []).filter(
    (provider) =>
      provider.enabled &&
      provider.models.length > 0 &&
      (provider.driver === "acpRegistry" || provider.driver === "antigravity"),
  );
  const [projectId, setProjectId] = useState(projects[0]?.id ?? null);
  const [agentId, setAgentId] = useState(agents[0]?.id ?? null);
  const [providerId, setProviderId] = useState(providers[0]?.instanceId ?? null);
  const [modelId, setModelId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [requester, setRequester] = useState("");
  const [description, setDescription] = useState("");
  const [base, setBase] = useState("main");
  const [files, setFiles] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectedProject = projects.find((project) => project.id === projectId) ?? projects[0];
  const selectedAgent = agents.find((agent) => agent.id === agentId) ?? agents[0];
  const provider = providers.find((entry) => entry.instanceId === providerId) ?? providers[0];
  const models = provider?.models ?? [];
  const modelNameCounts = new Map<string, number>();
  for (const { name } of models) {
    modelNameCounts.set(name, (modelNameCounts.get(name) ?? 0) + 1);
  }
  const model = models.find((entry) => entry.slug === modelId) ?? models[0];
  const available =
    selectedProject !== undefined &&
    selectedAgent !== undefined &&
    provider !== undefined &&
    model !== undefined;

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !available) return;
    const input = {
      id,
      projectId: selectedProject.id,
      assigneeId: selectedAgent.id,
      title: title.trim(),
      ...(showRequester && requester.trim() ? { requestedBy: requester.trim() } : {}),
      description: description.trim(),
      baseBranch: base.trim(),
      files: [
        ...new Set(
          files
            .split(/\r?\n/)
            .map((file) => file.trim())
            .filter(Boolean),
        ),
      ],
      modelSelection: { instanceId: provider.instanceId, model: model.slug },
    };
    if (!isTicket(input)) {
      setError(gt`Enter a title, instructions, base branch, and up to 32 file paths.`);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await create({ environmentId, input });
    setBusy(false);
    if (result._tag === "Success") onCreated();
    else setError(gt`Could not create the ticket. Check the repository, ACP provider, and paths.`);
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
            <T>New ticket</T>
          </DialogTitle>
          <DialogDescription>
            <T>Choose an agent and ACP provider. The ticket is saved before dispatch.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form
            id={`${idPrefix}-form`}
            className="space-y-4"
            onSubmit={(event) => void submit(event)}
          >
            <div className="space-y-2">
              <Label htmlFor={`${idPrefix}-title`}>
                <T>Title</T>
              </Label>
              <Input
                id={`${idPrefix}-title`}
                value={title}
                maxLength={120}
                required
                disabled={busy}
                onChange={(event) => setTitle(event.currentTarget.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${idPrefix}-description`}>
                <T>Instructions</T>
              </Label>
              <Textarea
                id={`${idPrefix}-description`}
                rows={3}
                value={description}
                maxLength={6000}
                required
                disabled={busy}
                onChange={(event) => setDescription(event.currentTarget.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <TicketSelect
                id={`${idPrefix}-project`}
                label={gt`Project`}
                value={selectedProject?.id ?? null}
                change={setProjectId}
                disabled={busy}
                items={projects.map(({ id, title }) => ({ value: id, label: title }))}
              />
              <div className="space-y-2">
                <Label htmlFor={`${idPrefix}-base`}>
                  <T>Base branch</T>
                </Label>
                <Input
                  id={`${idPrefix}-base`}
                  value={base}
                  maxLength={120}
                  required
                  disabled={busy}
                  onChange={(event) => setBase(event.currentTarget.value)}
                />
              </div>
              <TicketSelect
                id={`${idPrefix}-agent`}
                label={gt`Assignee`}
                value={selectedAgent?.id ?? null}
                change={setAgentId}
                disabled={busy}
                items={agents.map(({ id, name }) => ({ value: id, label: name }))}
              />
              <TicketSelect
                id={`${idPrefix}-provider`}
                label={gt`ACP provider`}
                value={provider?.instanceId ?? null}
                change={(id) => {
                  setProviderId(id);
                  setModelId(null);
                }}
                disabled={busy}
                items={providers.map((entry) => ({
                  value: entry.instanceId,
                  label: entry.displayName ?? entry.instanceId,
                }))}
              />
              <TicketSelect
                id={`${idPrefix}-model`}
                label={gt`Model`}
                value={model?.slug ?? null}
                change={setModelId}
                disabled={busy}
                items={models.map(({ slug, name }) => ({
                  value: slug,
                  label: (modelNameCounts.get(name) ?? 0) > 1 ? `${name} (${slug})` : name,
                }))}
              />
              {showRequester ? (
                <div className="space-y-2">
                  <Label htmlFor={`${idPrefix}-requester`}>
                    <T>Requested by</T>
                  </Label>
                  <Input
                    id={`${idPrefix}-requester`}
                    value={requester}
                    maxLength={80}
                    disabled={busy}
                    onChange={(event) => setRequester(event.currentTarget.value)}
                  />
                </div>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor={`${idPrefix}-files`}>
                <T>Assigned files</T>
              </Label>
              <Textarea
                id={`${idPrefix}-files`}
                aria-describedby={`${idPrefix}-files-help`}
                rows={2}
                value={files}
                required
                disabled={busy}
                onChange={(event) => setFiles(event.currentTarget.value)}
              />
              <p id={`${idPrefix}-files-help`} className="text-xs text-muted-foreground">
                <T>Enter one repository-relative path per line.</T>
              </p>
            </div>
            {available ? null : (
              <p role="status" className="text-sm text-muted-foreground">
                <T>
                  Add a Git project, a registered agent, and a ready ACP provider in this
                  environment.
                </T>
              </p>
            )}
            {error ? (
              <p role="alert" className="text-sm text-destructive-foreground">
                {error}
              </p>
            ) : null}
          </form>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" disabled={busy} />}>
            <T>Cancel</T>
          </DialogClose>
          <Button type="submit" form={`${idPrefix}-form`} disabled={busy || !available}>
            <T>Create ticket</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
