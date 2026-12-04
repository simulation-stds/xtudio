import { SecondaryButton } from "@/components/app-controls";
import { useContext } from "react";
import { ToolCheckContext } from "./tool-check-context";
import { CatalogToolRow } from "./catalog-tool-row";
import type { FaceFusionStatus, ToolStatus, ToolStorage } from "@/hooks/use-tool-state";

type MustHaveEnvironmentsSectionProps = {
  tools: ToolStatus | null;
  expandedTool: string;
  isUpdatingMiniforge: boolean;
  hasMiniforgeUpdate: boolean;
  faceFusionStatus: FaceFusionStatus | null;
  gitDownloadUrl: string;
  storageFor: (key: string) => ToolStorage | undefined;
  onSetExpandedTool: (value: string) => void;
  onUpdateMiniforge: () => void;
  onOpenExternalDownload: (url: string) => void;
};

export function MustHaveEnvironmentsSection({
  tools,
  expandedTool,
  isUpdatingMiniforge,
  hasMiniforgeUpdate,
  faceFusionStatus,
  gitDownloadUrl,
  storageFor,
  onSetExpandedTool,
  onUpdateMiniforge,
  onOpenExternalDownload,
}: MustHaveEnvironmentsSectionProps) {
  const developerModeChecked = useContext(ToolCheckContext)?.checks.windowsDeveloperMode === "checked";
  const gitInstalled = Boolean(tools?.git);
  const condaInstalled = Boolean(tools?.conda);
  const condaStorage = tools?.conda
    ? `Tool folder: ${storageFor("miniforge")?.currentLabel || "Detected"}`
    : `Estimated: ${storageFor("miniforge")?.estimatedInstallLabel || "~700 MB-2 GB"}`;

  return (
    <div className="catalog-tools">
      <CatalogToolRow tool="git" title="Git" description="Used by tools installed from source" fact="Detection · System PATH" installed={gitInstalled}
        busy={false} expanded={expandedTool === "git"} onToggle={() => onSetExpandedTool(expandedTool === "git" ? "" : "git")}
        onInstall={() => onOpenExternalDownload(gitDownloadUrl)}>
        <p>{tools?.git || "Git is missing from PATH."}</p>
      </CatalogToolRow>
      <CatalogToolRow tool="conda" title="Miniforge" description="Conda environments for FLUX.2 and WAN" fact="Dependency · Conda executable" installed={condaInstalled}
        busy={isUpdatingMiniforge} expanded={expandedTool === "miniforge"}
        onToggle={() => onSetExpandedTool(expandedTool === "miniforge" ? "" : "miniforge")} onInstall={onUpdateMiniforge} updateAvailable={hasMiniforgeUpdate}
        secondaryActions={/Windows/i.test(navigator.userAgent) && <SecondaryButton type="button" onClick={() => onOpenExternalDownload("https://learn.microsoft.com/en-us/windows/advanced-settings/developer-mode")}>Developer Mode guide</SecondaryButton>}>
        {tools?.conda && <code>{tools.conda}</code>}
        <p>{condaStorage}</p>
        {faceFusionStatus?.envName && <p>Environment · {faceFusionStatus.envName}</p>}
        {developerModeChecked && <p>Windows Developer Mode · {tools?.windowsDeveloperMode ? "Enabled" : "Disabled"}</p>}
      </CatalogToolRow>
    </div>
  );
}
