import { useState } from "react";
import { SecondaryButton } from "@/components/app-controls";
import { SidebarAlert } from "@/components/sidebar-alert";
import { CatalogToolRow } from "./catalog-tool-row";
import type { ModelSettingsRow, ModelTool } from "@/lib/app-options";

const modelDescriptions: Record<string, string> = {
  "rife-v4.6": "Recommended for general interpolation",
  "rife-v4.0": "Broad ncnn compatibility",
  "rife-v3.1": "Legacy compatibility",
  "rife-anime": "Animation · available in select releases",
  "realesr-animevideov3-x2": "Anime video · 2×",
  "realesr-animevideov3-x3": "Anime video · 3×",
  "realesr-animevideov3-x4": "Anime video · 4×",
  "realesrgan-x4plus": "General footage · 4×",
  "realesrgan-x4plus-anime": "Animation and illustration · 4×",
};

export function ModelRows({ tool, rows, basicModel, busy, onDeleteModel, onDownloadModel, errors, canInstall }: {
  tool: ModelTool;
  rows: ModelSettingsRow[];
  basicModel: string;
  busy: boolean;
  onDeleteModel: (tool: ModelTool, model: string) => void;
  onDownloadModel: (model: string) => void;
  errors: Record<string, string>;
  canInstall: boolean;
}) {
  const [removing, setRemoving] = useState("");
  return rows.map(candidate => (
    <CatalogToolRow key={candidate.name} tool={tool} title={candidate.label || candidate.name}
      description={modelDescriptions[candidate.name] || candidate.description} installed={Boolean(candidate.installed)}
      secondaryActions={candidate.installed && removing !== candidate.name && <SecondaryButton className="danger-action" disabled={busy} onClick={() => setRemoving(candidate.name)}>Remove model…</SecondaryButton>}
      busy={busy} customSetup={!canInstall || Boolean(errors[candidate.name])}
      onInstall={() => onDownloadModel(candidate.name)}>
      {canInstall && !candidate.installed && <p>Setup includes the shared runtime if it is missing.</p>}
      {!canInstall && !candidate.installed &&
        <p>Install a native RIFE package containing this model, then check installation.</p>}
      {errors[candidate.name] && <SidebarAlert severity="failure" title="Model setup failed"
        actions={<SecondaryButton disabled={busy} onClick={() => onDownloadModel(candidate.name)}>Retry setup</SecondaryButton>}>
        <p>{errors[candidate.name]}</p>
      </SidebarAlert>}
      <p>{candidate.name === basicModel ? "Suggested model · " : ""}{candidate.known ? candidate.name : "Local model"}</p>
      <p>{candidate.installed ? "Installed size · " + candidate.installed.sizeLabel : "Estimated download · " + candidate.estimate}</p>
      {candidate.installed && removing === candidate.name && <section className="runtime-confirmation" aria-label="Confirm model removal">
        <h3>Remove {candidate.label || candidate.name}?</h3>
        <p>Removing this model makes it unavailable for new jobs. Saved media stays in your output folder.</p>
        <div className="catalog-package-actions">
          <SecondaryButton autoFocus disabled={busy} onClick={() => setRemoving("")}>Cancel</SecondaryButton>
          <SecondaryButton className="danger-action" disabled={busy} onClick={() => { setRemoving(""); onDeleteModel(tool, candidate.name); }}>Remove model</SecondaryButton>
        </div>
      </section>}
    </CatalogToolRow>
  ));
}
