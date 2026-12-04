import { useCallback, useContext, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { PrimaryButton, SecondaryButton } from "@/components/app-controls";
import { SidebarAlert } from "@/components/sidebar-alert";
import { SettingsPath } from "./settings-path";
import { ToolCheckContext } from "./tool-check-context";

type Runtime = { installed: boolean; path: string; version: string; provider: string; models: string[]; message: string };
export function LinuxVideoRuntimeSettings({ tool, provider = "default", onProviderChange }: {
  tool: "facefusion" | "rife"; provider?: string; onProviderChange?: (provider: string) => void;
}) {
  const checks = useContext(ToolCheckContext);
  const [runtime, setRuntime] = useState<Runtime | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    const value = await invoke<Runtime>("linux_video_runtime", { tool, action: "status" });
    setRuntime(value);
    return value;
  }, [tool]);
  useEffect(() => { void refresh().then(value => onProviderChange?.(value.provider)).catch(e => setError(String(e))); }, [refresh]);
  useEffect(() => { void refresh().catch(e => setError(String(e))); }, [checks?.checks[tool], refresh]);
  async function manage(action: "install" | "check" | "remove") {
    setBusy(true); setError(""); setMessage("");
    try {
      if (action === "install") {
        if (tool === "facefusion") await invoke("install_or_update_facefusion", { onnxruntime: provider });
        else await invoke("update_rife", { selectedModels: runtime?.models.length ? [runtime.models[0]] : ["rife-v4.6"] });
        setMessage("Installation verified and ready.");
      } else if (action === "check") {
        setMessage(await invoke<string>("check_linux_video_runtime", { tool }));
      } else {
        await invoke("linux_video_runtime", { tool, action: "remove" });
        setMessage("Disconnected from this project. Shared downloads remain available to other projects.");
      }
      await refresh(); checks?.retry(tool);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  return <div className="settings-grid compact-settings">
    <p>Shared per-user Linux runtime. Installation and repair are verified before activation; running jobs keep their working generation.</p>
    {runtime && <><SettingsPath label="Shared runtime" path={runtime.path} /><p>{runtime.version} · {runtime.installed ? "Installed" : "Not installed"}</p></>}
    <div className="tool-dropdown-actions">
      <PrimaryButton disabled={busy} onClick={() => void manage("install")}>{busy ? "Working…" : runtime?.installed ? tool === "facefusion" ? "Repair / apply provider" : "Repair runtime" : "Install runtime"}</PrimaryButton>
      <SecondaryButton disabled={busy || !runtime?.installed} onClick={() => void manage("check")}>Check installation</SecondaryButton>
      <SecondaryButton disabled={busy || !runtime?.installed} onClick={() => void manage("remove")}>Remove from this project</SecondaryButton>
    </div>
    {tool === "rife" ? <p>Includes the selected interpolation model. Additional models can be installed from the RIFE catalog. CPU inference is checked during setup; GPU use needs a working Vulkan driver.</p> : <p>Includes managed Python and the selected ONNX provider. Face models download on first use and are shared with this runtime. No Conda or administrator access is required.</p>}
    {busy && <p role="status">Setting up the runtime. Progress is available in Log.</p>}
    {message && <p role="status">{message}</p>}
    {error && <SidebarAlert severity="failure" title="Runtime operation failed"><p>{error}</p></SidebarAlert>}
  </div>;
}
