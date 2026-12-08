import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { PrimaryButton, SecondaryButton } from "@/components/app-controls";
import { CatalogRow } from "./catalog-tool-row";
import { SettingsPath } from "./settings-path";

type Status = { installed: boolean; hasFiles: boolean; path: string };

export function MuseTalkSettings() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [jobId, setJobId] = useState("");
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);
  const supported = /Linux/i.test(navigator.userAgent);
  const refresh = useCallback(async () => {
    if (!supported) return;
    try { setStatus(await invoke<Status>("musetalk_status")); setError(""); }
    catch (reason) { setError(String(reason)); }
  }, [supported]);
  useEffect(() => { void refresh(); }, [refresh]);
  async function manage(uninstall: boolean) {
    const id = crypto.randomUUID();
    setBusy(true); setJobId(id); setError("");
    try { setStatus(await invoke<Status>("manage_musetalk", { uninstall, jobId: id })); window.dispatchEvent(new Event("musetalk-status-changed")); }
    catch (reason) { setError(String(reason)); }
    finally { setBusy(false); setJobId(""); }
  }
  return <CatalogRow title="MuseTalk" description="Lip Sync · Match a face to an audio track"
    installed={Boolean(status?.installed)} status={!supported ? "Linux only" : busy ? "Working…" : error ? "Check failed" : status?.installed ? "Installed" : status ? "Not installed" : "Checking…"}
    disabled={busy} action="Check installation" onAction={() => void refresh()}
    secondaryActions={status?.hasFiles && !removing && <SecondaryButton className="danger-action" disabled={busy} onClick={() => setRemoving(true)}>Remove model…</SecondaryButton>}
    primaryActions={supported && <PrimaryButton disabled={busy || !status} onClick={() => void manage(false)}>{status?.hasFiles ? "Repair" : "Install"}</PrimaryButton>}>
    <p className="settings-note">MuseTalk 1.5 · NVIDIA CUDA · Video output at 25 fps</p>
    <SettingsPath label="Runtime and model folder" path={status?.path} />
    {busy && <div role="status"><p>Preparing MuseTalk…</p><SecondaryButton onClick={() => void invoke("cancel_job", { jobId })}>Cancel setup</SecondaryButton></div>}
    {error && <p role="alert">{error}</p>}
    {removing && <section className="runtime-confirmation" aria-label="Confirm MuseTalk removal"><h3>Remove MuseTalk?</h3><p>Saved videos remain in your output folder.</p><div className="catalog-package-actions"><SecondaryButton autoFocus disabled={busy} onClick={() => setRemoving(false)}>Cancel</SecondaryButton><SecondaryButton className="danger-action" disabled={busy} onClick={() => { setRemoving(false); void manage(true); }}>Remove model</SecondaryButton></div></section>}
  </CatalogRow>;
}
