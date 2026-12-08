import { useState, type Dispatch, type SetStateAction } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import type { AppSettings } from "@/lib/app-options";

type UseFilePickersArgs = {
  setAppSettings: Dispatch<SetStateAction<AppSettings>>;
  appendLog: (message: string) => void;
};

export function useFilePickers({
  setAppSettings,
  appendLog,
}: UseFilePickersArgs) {
  const [faceFusionSourcePath, setFaceFusionSourcePath] = useState("");
  const [lipSyncAudioPath, setLipSyncAudioPath] = useState("");
  const [wan22ReferencePath, setWan22ReferencePath] = useState("");

  async function chooseFaceFusionSource() {
    const selected = await openDialog({
      multiple: false,
      directory: false,
      filters: [
        {
          name: "Face source image",
          extensions: ["png", "jpg", "jpeg", "webp"],
        },
      ],
    });

    if (typeof selected === "string") {
      setFaceFusionSourcePath(selected);
      appendLog(`FaceFusion source: ${selected}`);
    }
  }

  async function chooseLipSyncAudio() {
    const selected = await openDialog({ multiple: false, directory: false, filters: [{ name: "Audio", extensions: ["wav", "mp3", "flac", "m4a", "aac", "ogg", "opus"] }] });
    if (typeof selected === "string") { setLipSyncAudioPath(selected); appendLog(`Lip Sync audio: ${selected}`); }
  }

  async function chooseWan22Reference() {
    const selected = await openDialog({
      multiple: false,
      directory: false,
      filters: [
        {
          name: "Wan2.2 reference image",
          extensions: ["png", "jpg", "jpeg", "webp", "bmp"],
        },
      ],
    });

    if (typeof selected === "string") {
      setWan22ReferencePath(selected);
      appendLog(`Wan2.2 reference image: ${selected}`);
    }
  }

  function clearWan22Reference() {
    setWan22ReferencePath("");
    appendLog("Wan2.2 reference image cleared.");
  }

  function setWan22Reference(path: string) {
    setWan22ReferencePath(path);
    appendLog(`Wan2.2 reference image: ${path}`);
  }

  async function chooseFolder(field: "defaultDownloadFolder" | "tempFolder" | "previewCacheFolder" | "cudaBinFolder" | "cudnnBinFolder") {
    const selected = await openDialog({
      multiple: false,
      directory: true,
    });

    if (typeof selected === "string") {
      setAppSettings(current => ({ ...current, [field]: selected }));
    }
  }

  return {
    faceFusionSourcePath,
    lipSyncAudioPath,
    chooseLipSyncAudio,
    wan22ReferencePath,
    chooseFaceFusionSource,
    chooseWan22Reference,
    setWan22Reference,
    clearWan22Reference,
    chooseDefaultDownloadFolder: () => chooseFolder("defaultDownloadFolder"),
    chooseTempFolder: () => chooseFolder("tempFolder"),
    choosePreviewCacheFolder: () => chooseFolder("previewCacheFolder"),
    chooseRuntimeFolder: (field: "cudaBinFolder" | "cudnnBinFolder") => chooseFolder(field),
  };
}
