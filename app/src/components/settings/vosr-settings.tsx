import { SettingsPath } from "./settings-path";
import { CatalogToolRow } from "./catalog-tool-row";
import { PrimaryButton, SecondaryButton } from "@/components/app-controls";
import type { VosrStatus } from "@/hooks/use-tool-state";

export function VosrSettings({ status, installing, onInstall, onCancel }: {
  status: VosrStatus | null;
  installing: boolean;
  onInstall: () => void;
  onCancel: () => void;
}) {
  return (
    <CatalogToolRow tool="vosr" title="VOSR 2.0" description="Image upscaling" fact="Requires VOSR models and NVIDIA CUDA" customSetup installed={status?.state === "installed"} busy={installing} onInstall={onInstall}
      secondaryActions={installing && <SecondaryButton onClick={onCancel}>Cancel installation</SecondaryButton>}
      primaryActions={<PrimaryButton disabled={installing} onClick={onInstall}>
        {installing ? "Installing…" : status?.state === "installed" ? "Repair installation" : "Install VOSR 2.0"}
      </PrimaryButton>}>
      <p>Upscale realistic photos locally. Setup downloads a dedicated environment and several GB of models, reused across all checkouts.</p>
      <p role="status">{installing ? "Installing VOSR 2.0… Progress appears in the activity log." : status?.message || "Checking installation…"}</p>
      <div className="settings-paths">
        <SettingsPath label="Environment" showLabel path={status?.environmentPath} />
        <SettingsPath label="Shared models" showLabel model path={status?.modelPath} />
      </div>
    </CatalogToolRow>
  );
}
