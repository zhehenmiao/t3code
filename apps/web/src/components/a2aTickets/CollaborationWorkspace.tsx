import styles from "./collaboration.module.css";
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import type { EnvironmentId, RegisteredAgent } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { T, Var, useGT } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpRightIcon,
  BotIcon,
  Columns3Icon,
  ContactRoundIcon,
  ListIcon,
  PlusIcon,
  RouteIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { MotionConfig } from "motion/react";
import { useDeferredValue, useRef, useState } from "react";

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
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Sheet, SheetHeader, SheetPopup, SheetTitle } from "../ui/sheet";
import { SidebarInset } from "../ui/sidebar";
import { Switch } from "../ui/switch";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { CollaborationBoard, useLaneLabels } from "./CollaborationBoard";
import {
  filterTicketBoard,
  getAgentPresence,
  lanes,
  projectCollaboration,
  type Lane,
} from "./collaborationModel";
import { HandoffGraph } from "./HandoffGraph";
import { canReviewTicket, TicketDetail } from "./TicketBoardSettings";
import { TicketEditor } from "./TicketEditor";
import { createTicket, dispatchTicket, ticketQuery } from "./ticketState";

export interface CollaborationSearch {
  env?: string | undefined;
  view?: "handoffs" | "list" | undefined;
  motion?: "off" | undefined;
  lane?: Lane | undefined;
  agent?: string | undefined;
  ticket?: string | undefined;
}

function AgentPanel({
  agents,
  projection,
  ticketsLoaded,
  agentFilter,
  onAgent,
  onTicket,
}: {
  agents: readonly RegisteredAgent[];
  projection: ReturnType<typeof projectCollaboration>;
  ticketsLoaded: boolean;
  agentFilter: string | undefined;
  onAgent: (id: string) => void;
  onTicket: (id: string) => void;
}) {
  const gt = useGT();
  const labels = {
    working: gt`Busy`,
    "needs-materials": gt`Needs input`,
    idle: gt`Idle`,
  };
  const entries = agents.map((agent) => ({
    agent,
    current: projection.active.get(agent.id),
    delivery: projection.deliveries.get(agent.id),
    presence: getAgentPresence(
      projection.active.get(agent.id),
      agent.activeTicketId,
      ticketsLoaded,
    ),
  }));
  const rank = { "needs-materials": 0, working: 1, idle: 2 };
  entries.sort((a, b) => rank[a.presence] - rank[b.presence]);
  return (
    <ul className={styles.agents}>
      {entries.map(({ agent, current, delivery, presence }) => (
        <li key={agent.id} data-selected={agentFilter === agent.id}>
          <button
            type="button"
            className={styles.agentFilter}
            aria-pressed={agentFilter === agent.id}
            onClick={() => onAgent(agent.id)}
          >
            <span className={styles.agentIcon}>
              <BotIcon size={17} aria-hidden />
            </span>
            <span className={styles.agentName}>{agent.name}</span>
            <span data-collaboration-status="" data-status={presence}>
              {labels[presence]}
            </span>
          </button>
          <div className={styles.agentInformation}>
            <AgentRoleBadges agent={agent} />
            {current ? (
              <button
                type="button"
                className={styles.agentTopic}
                onClick={() => onTicket(current.id)}
              >
                <span>{current.title}</span>
                <ArrowUpRightIcon size={13} aria-hidden />
              </button>
            ) : null}
            {delivery ? (
              <div className={styles.agentDelivery}>
                <span>
                  <T>Latest delivery</T>
                </span>
                <button
                  type="button"
                  className={styles.agentTopic}
                  onClick={() => onTicket(delivery.ticket.id)}
                >
                  <span>{delivery.ticket.title}</span>
                  <ArrowUpRightIcon size={13} aria-hidden />
                </button>
                <code>{delivery.commit.slice(0, 7)}</code>
              </div>
            ) : null}
          </div>
        </li>
      ))}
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
  const labels = useLaneLabels();
  const target = { environmentId, input: {} };
  const ticketsAtom = ticketQuery(target);
  const agentsAtom = registeredAgents(target);
  const ticketsResult = useAtomValue(ticketsAtom);
  const agentsResult = useAtomValue(agentsAtom);
  const refreshTickets = useAtomRefresh(ticketsAtom);
  const refreshAgents = useAtomRefresh(agentsAtom);
  const access = AsyncResult.getOrElse(useAtomValue(collaborationAccess(target)), () => null);
  const mayCreate = useAtomValue(createTicket.permissionAtom(environmentId));
  const mayDispatch = useAtomValue(dispatchTicket.permissionAtom(environmentId));
  const [creating, setCreating] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const ticketPanel = useRef<HTMLElement>(null);
  const agentPanel = useRef<HTMLElement>(null);
  const deferredQuery = useDeferredValue(query);
  const systemReduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const reduced = systemReduced || search.motion === "off";
  const tickets = AsyncResult.getOrElse(ticketsResult, () => []);
  const agents = AsyncResult.getOrElse(agentsResult, () => []);
  const selected = tickets.find((ticket) => ticket.id === search.ticket);
  const view = search.view ?? "board";
  const projection = projectCollaboration(tickets, agents);
  const board = filterTicketBoard(projection.board, deferredQuery, search.agent);
  const assigneeNames = new Map(tickets.map((ticket) => [ticket.assigneeId, ticket.assigneeName]));
  for (const agent of agents) assigneeNames.set(agent.id, agent.name);
  const allAgents = gt`All agents`;
  const assignees = [
    { value: "", label: allAgents },
    ...Array.from(assigneeNames, ([value, label]) => ({ value, label })).sort((a, b) =>
      a.label.localeCompare(b.label),
    ),
  ];
  const visibleCount = search.lane
    ? board[search.lane].length
    : lanes.reduce((count, lane) => count + board[lane].length, 0);
  const filtered = Boolean(search.lane || search.agent || query.trim());
  const agentsHeading = gt`Agent status`;

  function openTicket(ticket: string) {
    updateSearch({ env: environmentId, ticket });
  }

  function clearFilters() {
    setQuery("");
    updateSearch({ lane: undefined, agent: undefined });
  }

  function filterByAgent(id: string) {
    updateSearch({
      agent: search.agent === id ? undefined : id,
      ...(view === "handoffs" ? { view: undefined } : {}),
    });
    if (ticketPanel.current && ticketPanel.current.getBoundingClientRect().top < 0) {
      ticketPanel.current.scrollIntoView({ block: "start" });
    }
  }

  return (
    <MotionConfig reducedMotion={reduced ? "always" : "never"} transition={{ duration: 0.22 }}>
      <div className={styles.overview}>
        <div>
          <h2>
            <T>Ticket workflow</T>
          </h2>
          {ticketsResult._tag === "Success" ? (
            <p>
              <T>
                <Var>{tickets.length}</Var> tickets across this environment
              </T>
            </p>
          ) : null}
        </div>
        <div className={styles.overviewActions}>
          <div className={styles.agentJump}>
            <Button
              size="sm"
              variant="ghost"
              aria-controls="collaboration-agents"
              onClick={() => {
                agentPanel.current?.scrollIntoView({ block: "start" });
                agentPanel.current?.focus({ preventScroll: true });
              }}
            >
              <BotIcon aria-hidden />
              <span>{agentsHeading}</span>
              <ArrowDownIcon aria-hidden />
            </Button>
          </div>
          {mayCreate && access?.canDispatch ? (
            <Button onClick={() => setCreating(`T3-${randomUUID()}`)}>
              <PlusIcon aria-hidden />
              <T>New ticket</T>
            </Button>
          ) : null}
        </div>
      </div>
      <div className={styles.workspaceGrid}>
        <section
          className={styles.mainPanel}
          ref={ticketPanel}
          aria-label={gt`Collaboration views`}
        >
          <div className={styles.viewbar}>
            <div className={styles.views} role="group" aria-label={gt`Collaboration views`}>
              <Button
                size="sm"
                variant="ghost"
                aria-pressed={view === "board"}
                onClick={() => updateSearch({ view: undefined })}
              >
                <Columns3Icon aria-hidden />
                <T>Task board</T>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-pressed={view === "list"}
                onClick={() => updateSearch({ view: "list" })}
              >
                <ListIcon aria-hidden />
                <T>List view</T>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-pressed={view === "handoffs"}
                onClick={() => updateSearch({ view: "handoffs" })}
              >
                <RouteIcon aria-hidden />
                <T>Handoffs</T>
              </Button>
            </div>
            {view === "handoffs" ? (
              <label className={styles.motion}>
                <Switch
                  size="sm"
                  checked={reduced}
                  disabled={systemReduced}
                  onCheckedChange={(checked) =>
                    updateSearch({ motion: checked ? "off" : undefined })
                  }
                />
                <T>Reduce motion</T>
              </label>
            ) : null}
          </div>
          {ticketsResult._tag === "Initial" ? (
            <p role="status" className={styles.notice}>
              <T>Loading tickets…</T>
            </p>
          ) : null}
          {ticketsResult._tag === "Failure" ? (
            <div role="alert" className={styles.notice}>
              <p>
                <T>Could not load tickets.</T>
              </p>
              <Button size="sm" variant="outline" onClick={refreshTickets}>
                <T>Retry</T>
              </Button>
            </div>
          ) : null}
          {ticketsResult._tag === "Success" && view === "handoffs" ? (
            <div className={styles.handoffPanel}>
              <h3>
                <T>Agent handoffs</T>
              </h3>
              <HandoffGraph
                relations={projection.relations}
                reduced={reduced}
                onTicket={openTicket}
              />
            </div>
          ) : null}
          {ticketsResult._tag === "Success" && view !== "handoffs" ? (
            <>
              <div className={styles.filters}>
                <InputGroup className="min-w-0 flex-[1_1_15rem]">
                  <InputGroupAddon>
                    <SearchIcon aria-hidden />
                  </InputGroupAddon>
                  <InputGroupInput
                    type="search"
                    value={query}
                    aria-label={gt`Search tickets`}
                    placeholder={gt`Search title, ticket ID, or file`}
                    onChange={(event) => setQuery(event.currentTarget.value)}
                  />
                  {query ? (
                    <InputGroupAddon align="inline-end">
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={gt`Clear search`}
                        onClick={() => setQuery("")}
                      >
                        <XIcon aria-hidden />
                      </Button>
                    </InputGroupAddon>
                  ) : null}
                </InputGroup>
                <div className={styles.assigneeSelect}>
                  <Select
                    items={assignees}
                    value={search.agent ?? ""}
                    onValueChange={(id) => updateSearch({ agent: id || undefined })}
                  >
                    <SelectTrigger aria-label={gt`Assignee`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup data-collaboration-theme="">
                      {assignees.map(({ value, label }) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>
              </div>
              <div className={styles.flow} role="group" aria-label={gt`Filter by ticket status`}>
                <button
                  type="button"
                  aria-pressed={search.lane === undefined}
                  onClick={() => updateSearch({ lane: undefined })}
                >
                  <span>
                    <T>All tickets</T>
                  </span>
                </button>
                {lanes.map((lane) => (
                  <button
                    key={lane}
                    type="button"
                    data-lane={lane}
                    aria-pressed={search.lane === lane}
                    onClick={() => updateSearch({ lane: search.lane === lane ? undefined : lane })}
                  >
                    <span className={styles.laneDot} aria-hidden />
                    <span>{labels[lane]}</span>
                    <span className={styles.count}>{board[lane].length}</span>
                  </button>
                ))}
              </div>
              {filtered ? (
                <div className={styles.results}>
                  <span role="status">
                    <T>
                      <Var>{visibleCount}</Var> matching tickets
                    </T>
                  </span>
                  <Button size="sm" variant="ghost" onClick={clearFilters}>
                    <T>Clear filters</T>
                  </Button>
                </div>
              ) : null}
              {visibleCount === 0 ? (
                <p className={styles.notice}>
                  {filtered ? <T>No tickets match your filters.</T> : <T>No tickets</T>}
                </p>
              ) : (
                <CollaborationBoard
                  board={board}
                  focusedLane={search.lane}
                  layout={view}
                  reduced={reduced}
                  onTicket={openTicket}
                />
              )}
            </>
          ) : null}
        </section>
        <aside
          id="collaboration-agents"
          className={styles.agentPanel}
          aria-labelledby="collaboration-agents-heading"
          ref={agentPanel}
          tabIndex={-1}
        >
          <div className={styles.agentPanelHeading}>
            <h3 id="collaboration-agents-heading">
              {agentsHeading} <span className={styles.count}>{agents.length}</span>
            </h3>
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
            <p role="status" className={styles.notice}>
              <T>Loading agents…</T>
            </p>
          ) : null}
          {agentsResult._tag === "Failure" ? (
            <div role="alert" className={styles.notice}>
              <p>
                <T>Could not load agent directory.</T>
              </p>
              <Button size="sm" variant="outline" onClick={refreshAgents}>
                <T>Retry</T>
              </Button>
            </div>
          ) : null}
          {agentsResult._tag === "Success" && agents.length === 0 ? (
            <p className={styles.notice}>
              <T>No agents registered.</T>
            </p>
          ) : null}
          <AgentPanel
            agents={agents}
            projection={projection}
            ticketsLoaded={ticketsResult._tag === "Success"}
            agentFilter={search.agent}
            onAgent={filterByAgent}
            onTicket={openTicket}
          />
        </aside>
      </div>
      {search.ticket && ticketsResult._tag === "Success" ? (
        <Sheet
          open
          onOpenChange={(open) => {
            if (!open) updateSearch({ ticket: undefined });
          }}
        >
          <SheetPopup
            data-collaboration-theme=""
            {...(reduced ? { transitionDurationMs: 0 } : {})}
            className="w-full sm:w-[min(34rem,95vw)] sm:max-w-none"
          >
            <SheetHeader>
              <SheetTitle>
                <T>Ticket details</T>
              </SheetTitle>
            </SheetHeader>
            <div className={styles.ticketSheetBody}>
              {selected ? (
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
              ) : ticketsResult.waiting ? (
                <p className={styles.notice} role="status">
                  <T>Loading tickets…</T>
                </p>
              ) : (
                <p className={styles.notice}>
                  <T>Ticket not found in this environment.</T>
                </p>
              )}
            </div>
          </SheetPopup>
        </Sheet>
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
          close={() => setCreating(null)}
          onCreated={() => {
            setCreating(null);
            openTicket(creating);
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
              if (env && env !== selected?.environmentId)
                updateSearch({ env, agent: undefined, lane: undefined, ticket: undefined });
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
          <p className={styles.notice}>
            <T>Connect an environment to view collaboration.</T>
          </p>
        )}
      </div>
    </SidebarInset>
  );
}
