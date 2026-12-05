import { useContext, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { SecondaryButton } from "@/components/app-controls";
import { CatalogRow } from "@/components/settings/catalog-tool-row";
import { ToolCheckContext } from "@/components/settings/tool-check-context";
import { useJobActivity } from "@/hooks/use-running-jobs";

export function FlashVsrRuntimeSettings({ path }: { path?: string | null }) {
  const checks = useContext(ToolCheckContext);
  const jobs = useJobActivity()?.tracker;
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const supported = /Linux/i.test(navigator.userAgent);
  const checking = checks?.checks.flashvsr === "checking";
  const failed = checks?.checks.flashvsr === "failed";

  async function install(importWeights = false) {
    setError("");
    let id: string | null | undefined;
    try {
      const weightsFolder = importWeights ? await open({ directory: true, multiple: false }) : null;
      if (importWeights && typeof weightsFolder !== "string") return;
      id = jobs?.begin({ category: "video", action: "flashvsr_setup", source: "", label: "Set up FlashVSR", sourceLabel: "FlashVSR v1.1" });
      if (jobs && !id) return;
      setWorking(true);
      await invoke("install_flashvsr", { weightsFolder, jobId: id ?? null });
      checks?.retry("flashvsr");
      checks?.retry("cudaDevices");
    } catch (reason) { setError(String(reason)); }
    finally { if (id) jobs?.finish(id); setWorking(false); }
  }

  return <CatalogRow title="FlashVSR" description="Temporal video restoration" fact="FlashVSR v1.1 · NVIDIA CUDA"
    installed={Boolean(path)} status={!supported ? "Linux only" : working ? "Installing…" : checking ? "Checking…" : failed ? "Check failed" : path ? "Installed" : "Not installed"}
    primaryActions={supported && <>
      {failed ? <SecondaryButton type="button" onClick={() => checks?.retry("flashvsr")}>Retry check</SecondaryButton> :
        <SecondaryButton type="button" disabled={working || checking} onClick={() => void install()}>{path ? "Repair installation" : "Install"}</SecondaryButton>}
      <SecondaryButton type="button" disabled={working || checking} onClick={() => void install(true)}>Use local weights…</SecondaryButton>
    </>}>
    {supported ? <p>Shared Linux runtime. Requires an NVIDIA GPU and about 6.4 GB of model weights, plus runtime packages.</p>
      : <p>FlashVSR setup is currently available on Linux with NVIDIA CUDA.</p>}
    {error && <p role="alert">{error}</p>}
  </CatalogRow>;
}
