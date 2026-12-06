import { createFileRoute } from "@tanstack/react-router";
import {
  CollaborationWorkspace,
  type CollaborationSearch,
} from "../components/a2aTickets/CollaborationWorkspace";
import { lanes } from "../components/a2aTickets/collaborationModel";

export const Route = createFileRoute("/_chat/collaboration")({
  validateSearch: (raw: Record<string, unknown>): CollaborationSearch => ({
    ...(typeof raw.env === "string" && raw.env.length <= 200 ? { env: raw.env } : {}),
    ...(raw.view === "handoffs" || raw.view === "list" ? { view: raw.view } : {}),
    ...(raw.motion === "off" ? { motion: "off" as const } : {}),
    lane: lanes.find((lane) => lane === raw.lane),
    ...(typeof raw.agent === "string" && raw.agent.length <= 80 ? { agent: raw.agent } : {}),
    ...(typeof raw.ticket === "string" && raw.ticket.length <= 80 ? { ticket: raw.ticket } : {}),
  }),
  component: CollaborationRoute,
});

function CollaborationRoute() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <CollaborationWorkspace
      search={search}
      updateSearch={(patch) => {
        void navigate({ search: (current) => ({ ...current, ...patch }), replace: true });
      }}
    />
  );
}
