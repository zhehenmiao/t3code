import styles from "./collaboration.module.css";
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import {
  A2aTicketError,
  type A2aAccess,
  type A2aTicket,
  type A2aTicketStatus,
  type EnvironmentId,
} from "@t3tools/contracts";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import * as Schema from "effect/Schema";
import { AsyncResult } from "effect/reactivity";
import { T, useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn, randomUUID } from "~/lib/utils";
import { useAtomCommand } from "~/state/use-atom-command";
import { collaborationAccess, registeredAgents } from "../agentRegistry/agentRegistryState";
import { SettingsGroup } from "../settings/SettingsGroup";
import { SettingsPageContainer, SettingsSection } from "../settings/settingsLayout";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { AcceptanceConflict, TicketAcceptance } from "./TicketAcceptance";
import { TicketEditor } from "./TicketEditor";
import { createTicket, dispatchTicket, ticketQuery } from "./ticketState";

const isTicketError = Schema.is(A2aTicketError);

export function TicketStatus({ status }: { status: A2aTicketStatus }) {
  const gt = useGT();
  const labels = {
    draft: gt`Awaiting dispatch`,
    submitted: gt`Submitted`,
    working: gt`In progress`,
    "needs-materials": gt`Needs input`,
    review: gt`Ready for acceptance`,
    completed: gt`Completed`,
    failed: gt`Failed`,
    cancelled: gt`Cancelled`,
  };
  const variant =
    status === "failed"
      ? "error"
      : status === "review" || status === "completed"
        ? "success"
        : status === "needs-materials"
          ? "warning"
          : status === "working" || status === "submitted"
            ? "info"
            : "secondary";
  return (
    <Badge data-collaboration-status="" data-status={status} variant={variant}>
      {labels[status]}
    </Badge>
  );
}

export function canReviewTicket(access: A2aAccess | null, ticket: A2aTicket | undefined) {
  const actorId = access?.agentId ?? null;
  return (
    access?.canReview === true &&
    (actorId === null ||
      (actorId !== ticket?.assigneeId &&
        actorId !== ticket?.createdByAgentId &&
        actorId !== ticket?.dispatchedByAgentId))
  );
}

function Fact({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="wrap-anywhere text-sm">{children}</dd>
    </div>
  );
}

export function TicketDetail({
  environmentId,
  ticket,
  canDispatch,
  canReview,
  canApprove,
}: {
  environmentId: EnvironmentId;
  ticket: A2aTicket;
  canDispatch: boolean;
  canReview: boolean;
  canApprove: boolean;
}) {
  const gt = useGT();
  const dispatch = useAtomCommand(dispatchTicket);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const failure =
    ticket.failure === null
      ? null
      : {
          launch: gt`Could not start the ACP session or prepare its branch.`,
          run: gt`The ACP turn failed. Open the thread for details.`,
          worktree: gt`The ticket's assigned worktree could not be verified.`,
          "no-delivery": gt`A clean, pushed delivery could not be verified.`,
          "file-scope": gt`The delivery changed files outside this ticket's assignment.`,
        }[ticket.failure];

  async function submit() {
    setBusy(true);
    setError(null);
    const result = await dispatch({ environmentId, input: { id: ticket.id } });
    setBusy(false);
    if (result._tag === "Success") return;
    const cause = squashAtomCommandFailure(result);
    setError(
      isTicketError(cause) && cause.reason === "occupied"
        ? gt`An active ticket already owns one of these files.`
        : isTicketError(cause) && cause.reason === "busy"
          ? gt`This agent is busy or its card was removed.`
          : gt`Could not dispatch the ticket. Refresh and try again.`,
    );
  }

  return (
    <article className={cn(styles.card, "space-y-4 p-4")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="wrap-anywhere font-mono text-xs text-muted-foreground">{ticket.id}</p>
          <h3 className="wrap-anywhere text-base font-semibold">{ticket.title}</h3>
        </div>
        <TicketStatus status={ticket.status} />
      </div>
      <div className="flex flex-wrap gap-2">
        {canReview && ticket.status === "review" ? (
          <Button size="sm" onClick={() => setReviewOpen(true)}>
            <T>Review delivery</T>
          </Button>
        ) : null}
        {canDispatch && ticket.status === "draft" ? (
          <Button size="sm" onClick={() => void submit()} disabled={busy}>
            <T>Dispatch ticket</T>
          </Button>
        ) : null}
        {ticket.threadId ? (
          <Button
            size="sm"
            variant="outline"
            render={
              <Link
                to="/$environmentId/$threadId"
                params={{ environmentId, threadId: ticket.threadId }}
              />
            }
          >
            <T>Open ACP thread</T>
          </Button>
        ) : null}
      </div>
      <p className="wrap-anywhere whitespace-pre-wrap text-sm">{ticket.description}</p>
      <dl className="grid gap-3 border-t border-border/50 pt-4 sm:grid-cols-2">
        <Fact label={<T>Requested by</T>}>{ticket.requestedBy}</Fact>
        <Fact label={<T>Assignee</T>}>{ticket.assigneeName}</Fact>
        <Fact label={<T>Repository</T>}>{ticket.repository}</Fact>
        <Fact label={<T>ACP provider</T>}>{ticket.providerName}</Fact>
        <Fact label={<T>Base branch</T>}>{ticket.baseBranch}</Fact>
        <Fact label={<T>Ticket branch</T>}>{ticket.branch}</Fact>
        <Fact label={<T>Created</T>}>{new Date(ticket.createdAt).toLocaleString()}</Fact>
        <Fact label={<T>Updated</T>}>{new Date(ticket.updatedAt).toLocaleString()}</Fact>
        <Fact label={<T>Assigned files</T>}>
          <ul>
            {ticket.files.map((file) => (
              <li key={file}>{file}</li>
            ))}
          </ul>
        </Fact>
        {ticket.worktree ? <Fact label={<T>Worktree</T>}>{ticket.worktree}</Fact> : null}
        {ticket.delivery ? (
          <Fact label={<T>Verified commit</T>}>
            <code>{ticket.delivery.commit}</code>
          </Fact>
        ) : null}
      </dl>
      <ol
        className="flex flex-wrap gap-2 border-t border-border/50 pt-3"
        aria-label={gt`Ticket history`}
      >
        {ticket.history.map(({ at, status }) => (
          <li key={`${at}:${status}`}>
            <TicketStatus status={status} />
          </li>
        ))}
      </ol>
      {error || failure ? (
        <p role="alert" className="text-sm text-destructive-foreground">
          {error ?? failure}
        </p>
      ) : null}
      {ticket.acceptance?.kind === "conflict" ? (
        <AcceptanceConflict conflict={ticket.acceptance} />
      ) : null}
      {ticket.acceptance?.kind === "rejected" ? (
        <div className="space-y-1 border-t border-border/50 pt-3">
          <p className="text-xs font-medium text-muted-foreground">
            <T>Reason for rejection</T>
          </p>
          <p className="wrap-anywhere whitespace-pre-wrap text-sm">{ticket.acceptance.reason}</p>
        </div>
      ) : null}
      {ticket.acceptance?.kind === "approved" ? (
        <div className="space-y-1 border-t border-border/50 pt-3">
          <p className="text-xs font-medium text-muted-foreground">
            <T>Merge commit</T>
          </p>
          <code className="wrap-anywhere text-xs">{ticket.acceptance.commit}</code>
        </div>
      ) : null}
      {reviewOpen && canReview && ticket.status === "review" ? (
        <TicketAcceptance
          ticket={ticket}
          environmentId={environmentId}
          mayApprove={canApprove}
          close={() => setReviewOpen(false)}
        />
      ) : null}
    </article>
  );
}

export function TicketBoardSettings({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const target = { environmentId, input: {} };
  const result = useAtomValue(ticketQuery(target));
  const agents = AsyncResult.getOrElse(useAtomValue(registeredAgents(target)), () => []);
  const tickets = AsyncResult.getOrElse(result, () => []);
  const access = AsyncResult.getOrElse(useAtomValue(collaborationAccess(target)), () => null);
  const mayCreate = useAtomValue(createTicket.permissionAtom(environmentId));
  const mayDispatch = useAtomValue(dispatchTicket.permissionAtom(environmentId));
  const canDispatch = access?.canDispatch === true;
  const [creating, setCreating] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = tickets.find((ticket) => ticket.id === selectedId) ?? tickets[0];
  const actorId = access?.agentId ?? null;
  const canReview = canReviewTicket(access, selected);
  const assignments = tickets.filter((ticket) =>
    ["submitted", "working", "needs-materials"].includes(ticket.status),
  );
  const latestDeliveries = new Map<string, A2aTicket>();
  for (const ticket of tickets) {
    const previous = latestDeliveries.get(ticket.assigneeId);
    if (ticket.delivery && (previous === undefined || ticket.updatedAt > previous.updatedAt)) {
      latestDeliveries.set(ticket.assigneeId, ticket);
    }
  }

  return (
    <SettingsPageContainer className={cn(styles.settings)}>
      <SettingsSection
        title={gt`Task board`}
        variant="plain"
        headerAction={
          mayCreate && canDispatch ? (
            <Button size="sm" onClick={() => setCreating(`T3-${randomUUID()}`)}>
              <PlusIcon aria-hidden />
              <T>New ticket</T>
            </Button>
          ) : null
        }
      >
        {result._tag === "Failure" ? (
          <p role="alert" className="text-sm text-destructive-foreground">
            <T>Could not load tickets.</T>
          </p>
        ) : null}
        {result._tag === "Initial" ? (
          <p role="status" className="text-sm text-muted-foreground">
            <T>Loading tickets…</T>
          </p>
        ) : null}
        {result._tag === "Success" && tickets.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">
            <T>No tickets yet.</T>
          </p>
        ) : null}
        {selected ? (
          <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <SettingsGroup className="self-start">
              {tickets.map((ticket) => (
                <div
                  key={ticket.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3"
                >
                  <Button
                    variant={selected.id === ticket.id ? "secondary" : "ghost"}
                    size="sm"
                    aria-pressed={selected.id === ticket.id}
                    onClick={() => setSelectedId(ticket.id)}
                  >
                    {ticket.title}
                  </Button>
                  <TicketStatus status={ticket.status} />
                </div>
              ))}
            </SettingsGroup>
            <TicketDetail
              key={selected.id}
              environmentId={environmentId}
              ticket={selected}
              canDispatch={mayDispatch && canDispatch && actorId !== selected.assigneeId}
              canReview={canReview}
              canApprove={access?.canApprove === true}
            />
          </div>
        ) : null}
      </SettingsSection>
      <SettingsSection title={gt`Active assignments`} variant="plain">
        {assignments.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <T>No agents are working on tickets.</T>
          </p>
        ) : (
          <SettingsGroup>
            {assignments.map((ticket) => (
              <div key={ticket.id} className="space-y-1 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">
                    {ticket.assigneeName} · {ticket.title}
                  </p>
                  <TicketStatus status={ticket.status} />
                </div>
                <p className="wrap-anywhere text-xs text-muted-foreground">{ticket.repository}</p>
                <p className="wrap-anywhere text-xs text-muted-foreground">
                  {ticket.files.join(", ")}
                </p>
                {latestDeliveries.has(ticket.assigneeId) ? (
                  <p className="wrap-anywhere text-xs text-muted-foreground">
                    <T>Latest delivery</T>{" "}
                    <code>{latestDeliveries.get(ticket.assigneeId)?.delivery?.commit}</code>
                  </p>
                ) : null}
              </div>
            ))}
          </SettingsGroup>
        )}
      </SettingsSection>
      {creating ? (
        <TicketEditor
          id={creating}
          environmentId={environmentId}
          agents={agents.filter(
            (agent) =>
              agent.id !== actorId &&
              (agent.primaryRole === "worker" || agent.secondaryRoles.includes("worker")),
          )}
          showRequester={actorId === null}
          close={() => {
            setSelectedId(creating);
            setCreating(null);
          }}
        />
      ) : null}
    </SettingsPageContainer>
  );
}
