import styles from "./collaboration.module.css";
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import type { EnvironmentId, RegisteredAgent } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { T, useGT, useLocale } from "gt-react";
import { BotIcon, Columns3Icon, ContactRoundIcon, RouteIcon, PlusIcon } from "lucide-react";
import { LayoutGroup, motion, MotionConfig } from "motion/react";
import { useEffect, useState } from "react";

import { isElectron } from "~/env";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { randomUUID } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import {
  useConnectedEnvironmentIds,
  useEnvironments,
  usePrimaryEnvironmentId,
} from "~/state/environments";
import { AgentRoleBadges } from "../agentRegistry/AgentRolesDialog";
import { collaborationAccess, registeredAgents } from "../agentRegistry/agentRegistryState";
import { Button } from "../ui/button";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SidebarInset } from "../ui/sidebar";
import { Switch } from "../ui/switch";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { lanes, projectCollaboration } from "./collaborationModel";
import { HandoffGraph } from "./HandoffGraph";
import { canReviewTicket, TicketDetail, TicketStatus } from "./TicketBoardSettings";
import { TicketEditor } from "./TicketEditor";
import { createTicket, dispatchTicket, ticketQuery } from "./ticketState";

export interface CollaborationSearch {
  env?: string | undefined;
  view?: "handoffs" | undefined;
  motion?: "off" | undefined;
}

function TicketLanes({
  board,
  reduced,
  onTicket,
}: {
  board: ReturnType<typeof projectCollaboration>["board"];
  reduced: boolean;
  onTicket: (id: string) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "always", style: "short" });
  const [now, setNow] = useState(Date.now);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Recalculate elapsed durations as the wall clock advances.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const labels = {
    draft: gt`Awaiting dispatch`,
    active: gt`In progress`,
    attention: gt`Needs attention`,
    review: gt`Ready for acceptance`,
    done: gt`Closed tickets`,
  };
  function elapsed(at: string) {
    const minutes = Math.floor(Math.max(0, now - Date.parse(at)) / 60_000);
    if (minutes >= 1440) return relative.format(-Math.floor(minutes / 1440), "day");
    if (minutes >= 60) return relative.format(-Math.floor(minutes / 60), "hour");
    return minutes > 0 ? relative.format(-minutes, "minute") : gt`Just now`;
  }
  return (
    <LayoutGroup>
      <div className={styles.lanes} aria-label={gt`Ticket workflow`}>
        {lanes.map((lane) => (
          <section className={styles.lane} key={lane} data-lane={lane}>
            <h3>
              <span>{labels[lane]}</span>
              <span>{board[lane].length}</span>
            </h3>
            {board[lane].length === 0 ? (
              <p className={styles.empty}>
                <T>No tickets</T>
              </p>
            ) : (
              <ul>
                {board[lane].map(({ ticket, enteredAt }) => (
                  <motion.li
                    key={ticket.id}
                    {...(reduced ? {} : { layoutId: ticket.id })}
                    className={styles.card}
                  >
                    <button
                      type="button"
                      className={styles.ticket}
                      onClick={() => onTicket(ticket.id)}
                    >
                      <span className={styles.ticketTitle}>{ticket.title}</span>
                      <span className={styles.ticketAssignee}>{ticket.assigneeName}</span>
                      <TicketStatus status={ticket.status} />
                      {ticket.acceptance?.kind === "conflict" ? (
                        <span data-collaboration-status="" data-status="failed">
                          <T>Merge conflict</T>
                        </span>
                      ) : null}
                      <time dateTime={enteredAt}>{elapsed(enteredAt)}</time>
                    </button>
                  </motion.li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </LayoutGroup>
  );
}

function AgentWall({
  agents,
  projection,
  reduced,
  ticketsLoaded,
  onTicket,
}: {
  agents: readonly RegisteredAgent[];
  projection: ReturnType<typeof projectCollaboration>;
  reduced: boolean;
  ticketsLoaded: boolean;
  onTicket: (id: string) => void;
}) {
  return (
    <ul className={styles.agents}>
      {agents.map((agent) => {
        const current = projection.active.get(agent.id);
        const delivery = projection.deliveries.get(agent.id);
        const activeId = current?.id ?? (ticketsLoaded ? null : agent.activeTicketId);
        return (
          <motion.li key={agent.id} layout={reduced ? false : "position"} className={styles.card}>
            <div className={styles.agentHeading}>
              <span className={styles.agentIcon}>
                <BotIcon size={20} aria-hidden />
              </span>
              <h3>{agent.name}</h3>
              <span data-collaboration-status="" data-status={activeId ? "working" : "idle"}>
                {activeId ? <T>Busy</T> : <T>Idle</T>}
              </span>
            </div>
            <AgentRoleBadges agent={agent} />
            {current ? (
              <div className={styles.agentWork}>
                <button type="button" onClick={() => onTicket(current.id)}>
                  {current.title}
                </button>
                <p>{current.repository.split(/[\\/]/).at(-1) || current.repository}</p>
                <p>{current.files.join(", ")}</p>
              </div>
            ) : activeId ? (
              <code className={styles.agentWork}>{activeId}</code>
            ) : null}
            {delivery ? (
              <div className={styles.agentDelivery}>
                <span>
                  <T>Latest delivery</T>
                </span>
                <button type="button" onClick={() => onTicket(delivery.ticket.id)}>
                  {delivery.ticket.title} <code>{delivery.commit.slice(0, 7)}</code>
                </button>
              </div>
            ) : null}
          </motion.li>
        );
      })}
    </ul>
  );
}

function CollaborationViews({
  environmentId,
  search,
  updateSearch,
}: {
  environmentId: EnvironmentId;
  search: CollaborationSearch;
  updateSearch: (search: Partial<CollaborationSearch>) => void;
}) {
  const gt = useGT();
  const target = { environmentId, input: {} };
  const ticketsResult = useAtomValue(ticketQuery(target));
  const agentsResult = useAtomValue(registeredAgents(target));
  const access = AsyncResult.getOrElse(useAtomValue(collaborationAccess(target)), () => null);
  const mayCreate = useAtomValue(createTicket.permissionAtom(environmentId));
  const mayDispatch = useAtomValue(dispatchTicket.permissionAtom(environmentId));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const systemReduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const reduced = systemReduced || search.motion === "off";
  const tickets = AsyncResult.getOrElse(ticketsResult, () => []);
  const agents = AsyncResult.getOrElse(agentsResult, () => []);
  const selected = tickets.find((ticket) => ticket.id === selectedId);
  const projection = projectCollaboration(tickets, agents);
  const view = search.view ?? "board";
  return (
    <MotionConfig reducedMotion={reduced ? "always" : "never"} transition={{ duration: 0.2 }}>
      <div className={styles.toolbar}>
        <div className={styles.views} role="group" aria-label={gt`Collaboration views`}>
          <Button
            variant="ghost"
            aria-pressed={view === "board"}
            onClick={() => updateSearch({ view: undefined })}
          >
            <Columns3Icon aria-hidden />
            <T>Task board</T>
          </Button>
          <Button
            variant="ghost"
            aria-pressed={view === "handoffs"}
            onClick={() => updateSearch({ view: "handoffs" })}
          >
            <RouteIcon aria-hidden />
            <T>Handoffs</T>
          </Button>
        </div>
        <div className={styles.actions}>
          <label className={styles.motion}>
            <Switch
              size="sm"
              checked={reduced}
              disabled={systemReduced}
              onCheckedChange={(checked) => updateSearch({ motion: checked ? "off" : undefined })}
            />
            <T>Reduce motion</T>
          </label>
          {mayCreate && access?.canDispatch ? (
            <Button onClick={() => setCreating(`T3-${randomUUID()}`)}>
              <PlusIcon aria-hidden />
              <T>New ticket</T>
            </Button>
          ) : null}
        </div>
      </div>
      <div className={styles.layout}>
        <aside className={styles.panel}>
          <div className={styles.panelHeading}>
            <h2>
              <T>Agent status</T>
            </h2>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={gt`Agent directory`}
              render={<Link to="/settings/agent-directory" search={{ machine: environmentId }} />}
            >
              <ContactRoundIcon aria-hidden />
            </Button>
          </div>
          {agentsResult._tag === "Initial" ? (
            <p role="status" className={styles.loading}>
              <T>Loading agents…</T>
            </p>
          ) : null}
          {agentsResult._tag === "Failure" ? (
            <p role="alert">
              <T>Could not load agent directory.</T>
            </p>
          ) : null}
          {agentsResult._tag === "Success" && agents.length === 0 ? (
            <p className={styles.empty}>
              <T>No agents registered.</T>
            </p>
          ) : null}
          <AgentWall
            agents={agents}
            projection={projection}
            reduced={reduced}
            ticketsLoaded={ticketsResult._tag === "Success"}
            onTicket={setSelectedId}
          />
        </aside>
        <motion.section
          key={view}
          className={styles.panel}
          initial={reduced ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <div className={styles.panelHeading}>
            <h2>{view === "board" ? <T>Ticket workflow</T> : <T>Agent handoffs</T>}</h2>
          </div>
          {ticketsResult._tag === "Initial" ? (
            <p role="status" className={styles.loading}>
              <T>Loading tickets…</T>
            </p>
          ) : null}
          {ticketsResult._tag === "Failure" ? (
            <p role="alert">
              <T>Could not load tickets.</T>
            </p>
          ) : null}
          {ticketsResult._tag === "Success" ? (
            view === "board" ? (
              <TicketLanes board={projection.board} reduced={reduced} onTicket={setSelectedId} />
            ) : (
              <HandoffGraph
                relations={projection.relations}
                reduced={reduced}
                onTicket={setSelectedId}
              />
            )
          ) : null}
        </motion.section>
      </div>
      {selected ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setSelectedId(null);
          }}
        >
          <DialogPopup data-collaboration-theme="" className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>
                <T>Ticket details</T>
              </DialogTitle>
            </DialogHeader>
            <DialogPanel>
              <TicketDetail
                key={selected.id}
                environmentId={environmentId}
                ticket={selected}
                canDispatch={
                  mayDispatch &&
                  access?.canDispatch === true &&
                  access.agentId !== selected.assigneeId
                }
                canReview={canReviewTicket(access, selected)}
                canApprove={access?.canApprove === true}
              />
            </DialogPanel>
          </DialogPopup>
        </Dialog>
      ) : null}
      {creating ? (
        <TicketEditor
          id={creating}
          environmentId={environmentId}
          agents={agents.filter(
            (agent) =>
              agent.id !== access?.agentId &&
              (agent.primaryRole === "worker" || agent.secondaryRoles.includes("worker")),
          )}
          showRequester={access?.agentId === null}
          close={() => {
            setSelectedId(creating);
            setCreating(null);
          }}
        />
      ) : null}
    </MotionConfig>
  );
}

export function CollaborationWorkspace({
  search,
  updateSearch,
}: {
  search: CollaborationSearch;
  updateSearch: (search: Partial<CollaborationSearch>) => void;
}) {
  const gt = useGT();
  const primary = usePrimaryEnvironmentId();
  const connected = useConnectedEnvironmentIds();
  const { environments } = useEnvironments();
  const available = environments.filter(({ environmentId }) => connected.includes(environmentId));
  const selected =
    available.find(({ environmentId }) => environmentId === (search.env ?? primary)) ??
    (search.env === undefined ? available[0] : undefined);
  return (
    <SidebarInset
      {...workspaceAreaProps("collaboration", 1)}
      data-collaboration-theme=""
      className="h-dvh min-h-0 overflow-hidden"
      data-reduced-motion={search.motion === "off"}
    >
      <WorkspacePageHeader electron={isElectron} className={styles.topbar}>
        <h1>
          <T>Collaboration</T>
        </h1>
        {available.length ? (
          <Select
            items={available.map(({ environmentId, label }) => ({ value: environmentId, label }))}
            value={selected?.environmentId ?? null}
            onValueChange={(env) => {
              if (env) updateSearch({ env });
            }}
          >
            <SelectTrigger aria-label={gt`Environment`}>
              <SelectValue placeholder={gt`Choose environment`} />
            </SelectTrigger>
            <SelectPopup data-collaboration-theme="">
              {available.map(({ environmentId, label }) => (
                <SelectItem key={environmentId} value={environmentId}>
                  {label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        ) : null}
      </WorkspacePageHeader>
      <div className={styles.content}>
        {selected ? (
          <CollaborationViews
            key={selected.environmentId}
            environmentId={selected.environmentId}
            search={search}
            updateSearch={updateSearch}
          />
        ) : (
          <p className={styles.panel}>
            <T>Connect an environment to view collaboration.</T>
          </p>
        )}
      </div>
    </SidebarInset>
  );
}
