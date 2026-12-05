import { createFileRoute } from "@tanstack/react-router";
import { T } from "gt-react";
import { AgentRegistrySettings } from "../components/agentRegistry/AgentRegistrySettings";
import { SettingsPageContainer } from "../components/settings/settingsLayout";
import { useSettingsScope } from "../components/settings/SettingsScopeContext";

function SettingsAgentDirectoryRoute() {
  const { environment } = useSettingsScope();
  return environment ? (
    <AgentRegistrySettings
      key={environment.environmentId}
      environmentId={environment.environmentId}
    />
  ) : (
    <SettingsPageContainer>
      <p className="text-sm text-muted-foreground">
        <T>Connect an environment to view its agent directory.</T>
      </p>
    </SettingsPageContainer>
  );
}

export const Route = createFileRoute("/_chat/settings/agent-directory")({
  component: SettingsAgentDirectoryRoute,
});
