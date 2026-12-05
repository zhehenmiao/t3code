import { createFileRoute } from "@tanstack/react-router";
import { T } from "gt-react";
import { TicketBoardSettings } from "../components/a2aTickets/TicketBoardSettings";
import { SettingsPageContainer } from "../components/settings/settingsLayout";
import { useSettingsScope } from "../components/settings/SettingsScopeContext";

function SettingsTaskBoardRoute() {
  const { environment } = useSettingsScope();
  return environment ? (
    <TicketBoardSettings
      key={environment.environmentId}
      environmentId={environment.environmentId}
    />
  ) : (
    <SettingsPageContainer>
      <p className="text-sm text-muted-foreground">
        <T>Connect an environment to view its task board.</T>
      </p>
    </SettingsPageContainer>
  );
}

export const Route = createFileRoute("/_chat/settings/task-board")({
  component: SettingsTaskBoardRoute,
});
