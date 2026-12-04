import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { SecondaryButton } from "@/components/app-controls";

type RuntimePathsProps = {
  cudaFolderLabel: string;
  cudnnFolderLabel: string;
  cudaDownloadUrl: string;
  cudnnDownloadUrl: string;
  onChooseRuntimeFolder: (key: "cudaBinFolder" | "cudnnBinFolder") => void;
  onOpenExternalDownload: (url: string) => void;
};

export function MustHaveGpuSection(props: RuntimePathsProps) {
  // A new path pair gets a fresh check, including when a previous request is still in flight.
  return <RuntimePaths key={JSON.stringify([props.cudaFolderLabel, props.cudnnFolderLabel])} {...props} />;
}

function RuntimePaths({ cudaFolderLabel, cudnnFolderLabel, cudaDownloadUrl, cudnnDownloadUrl, onChooseRuntimeFolder, onOpenExternalDownload }: RuntimePathsProps) {
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<[boolean, boolean]>();
  const [error, setError] = useState("");
  const ready = Boolean(cudaFolderLabel && cudnnFolderLabel);

  async function checkLibraries() {
    setChecking(true);
    setError("");
    setResult(undefined);
    try {
      setResult(await invoke<[boolean, boolean]>("check_runtime_libraries", { cudaFolder: cudaFolderLabel, cudnnFolder: cudnnFolderLabel }));
    } catch (reason) {
      setError(String(reason));
    } finally {
      setChecking(false);
    }
  }

  return (
    <section className="runtime-paths" aria-label="CUDA and cuDNN paths">
      <h3>CUDA and cuDNN paths</h3>
      {([
        ["CUDA Toolkit bin", "cudaBinFolder", cudaFolderLabel],
        ["cuDNN bin", "cudnnBinFolder", cudnnFolderLabel],
      ] as const).map(([label, key, path]) => (
        <div className="settings-folder-row" key={key}>
          <div><h3>{label}</h3><code>{path || "No folder selected"}</code></div>
          <SecondaryButton type="button" aria-label={`Choose folder for ${label}`} onClick={() => onChooseRuntimeFolder(key)}>Choose folder…</SecondaryButton>
        </div>
      ))}
      <div className="runtime-library-check">
        <span role="status">{checking ? "Checking libraries…" : error || (result
          ? [result[0] ? "CUDA 12 found" : "CUDA 12 missing", result[1] ? "cuDNN 9 found" : "cuDNN 9 missing"].join(" · ")
          : ready ? "Ready to check" : "Waiting for paths")}</span>
        <SecondaryButton type="button" disabled={!ready || checking} onClick={() => void checkLibraries()}>Check libraries</SecondaryButton>
      </div>
      {result && (!result[0] || !result[1]) && <div className="catalog-tool-details">
        {!result[0] && <SecondaryButton onClick={() => onOpenExternalDownload(cudaDownloadUrl)}>Download CUDA</SecondaryButton>}
        {!result[1] && <SecondaryButton onClick={() => onOpenExternalDownload(cudnnDownloadUrl)}>Download cuDNN</SecondaryButton>}
      </div>}
    </section>
  );
}
