import { createFileRoute } from "@tanstack/react-router";
import {
  CollaborationWorkspace,
  type CollaborationSearch,
} from "../components/a2aTickets/CollaborationWorkspace";

export const Route = createFileRoute("/_chat/collaboration")({
  validateSearch: (raw: Record<string, unknown>): CollaborationSearch => ({
    ...(typeof raw.env === "string" && raw.env.length <= 200 ? { env: raw.env } : {}),
    ...(raw.view === "handoffs" ? { view: "handoffs" as const } : {}),
    ...(raw.motion === "off" ? { motion: "off" as const } : {}),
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
