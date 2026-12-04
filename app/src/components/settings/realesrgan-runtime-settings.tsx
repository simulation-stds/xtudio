import { useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { SecondaryButton } from "@/components/app-controls";
import { ToolCheckContext } from "@/components/settings/tool-check-context";

import type { ModelSettingsRow } from "@/lib/app-options";
import { SidebarAlert } from "@/components/sidebar-alert";

type Status = { path: string; installed: boolean; version: string | null; ready: boolean | null; error: string | null };
export function RealEsrganRuntimeSettings({ models, modelActions, installing, onRepair }: { modelActions: ReactNode; models: ModelSettingsRow[]; installing: boolean; onRepair: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const installed = models.filter(model => model.installed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const checks = useContext(ToolCheckContext);
  const refresh = useCallback(() => {
    void invoke<Status>("realesrgan_status").then(setStatus).catch(e => setError(String(e)));
  }, []);
  useEffect(refresh, [refresh, installing, checks?.checks.realesrgan]);
  async function action(command: "check_realesrgan" | "uninstall_realesrgan") {
    setBusy(true); setError("");
    try {
      setStatus(await invoke<Status>(command));
      setConfirmRemoval(false);
      checks?.retry("realesrgan"); checks?.retry("devices");
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  const feedback = (error || status?.error) && <SidebarAlert severity="failure" title="Real-ESRGAN needs attention"><p>{error || status?.error}</p></SidebarAlert>;
  const count = installed.length + "/" + models.length + " installed";
  if (confirmRemoval) return <section className="runtime-confirmation" aria-label="Confirm runtime removal">
    <h3>Remove Real-ESRGAN?</h3>
    <p>This removes the shared executable and every installed Real-ESRGAN model from this computer.</p>
    <dl className="settings-package-facts">
      <dt>Affected models</dt><dd>{count}</dd>
      {installed.length > 0 && <><dt>Models</dt><dd>{installed.map(model => model.label || model.name).join(", ")}</dd></>}
      <dt>Affected tool</dt><dd>Upscale video · Real-ESRGAN</dd>
    </dl>
    <p>Existing videos and exports stay on disk. To remove just one model, return to its catalog row.</p>
    {feedback}
    <div className="catalog-package-actions">
      <SecondaryButton autoFocus disabled={busy} onClick={() => setConfirmRemoval(false)}>Cancel</SecondaryButton>
      <SecondaryButton className="danger-action" disabled={busy} onClick={() => void action("uninstall_realesrgan")}>Remove runtime and models</SecondaryButton>
    </div>
  </section>;
  return <div className="runtime-management">
    <dl className="settings-package-facts">
      <dt>Runtime status</dt><dd role="status">{busy ? "Working…" : !status ? "Checking…" : status.installed
        ? (status.version || "Installed") + " · " + (status.ready === true ? "GPU check passed" : status.ready === false ? "GPU needs attention" : "GPU not checked") : "Not installed"}</dd>
      {status?.path && <><dt>Executable</dt><dd>{status.path}</dd></>}
      <dt>Installed models</dt><dd>{count}</dd>
    </dl>
    <p>Install or remove an individual model from its catalog row.</p>
    {feedback}
    <div className="catalog-package-actions">
      {status?.installed && <SecondaryButton className="danger-action" disabled={busy || installing} onClick={() => setConfirmRemoval(true)}>Remove runtime and models…</SecondaryButton>}
      <SecondaryButton disabled={busy || installing || !status?.installed} onClick={() => void action("check_realesrgan")}>Check Vulkan GPU</SecondaryButton>
      {modelActions}
      <SecondaryButton disabled={busy || installing} onClick={onRepair}>{status?.installed ? "Repair runtime" : "Install runtime"}</SecondaryButton>
    </div>
  </div>;
}
