import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { defaultAppSettings, type AppSettings } from "@/lib/app-options";

type JobResult = {
  outputPath: string;
  log: string;
};

function normalizeSettings(settings: AppSettings): AppSettings {
  return { ...defaultAppSettings, ...settings };
}

export function useAppSettings(appendLog: (message: string) => void) {
  const [appSettings, setAppSettings] = useState<AppSettings>(defaultAppSettings);
  const [savedAppSettings, setSavedAppSettings] = useState<AppSettings>(defaultAppSettings);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [tempClear, setTempClear] = useState<{ state: "idle" | "running" | "cleared" | "failed"; message: string }>({
    state: "idle",
    message: "",
  });

  useEffect(() => {
    invoke<AppSettings>("get_app_settings")
      .then((settings) => {
        const normalized = normalizeSettings(settings);
        setAppSettings(normalized);
        setSavedAppSettings(normalized);
      })
      .catch((error) => appendLog(`Settings load failed: ${String(error)}`));
  }, []);

  async function saveSettings() {
    if (isSaving) return;
    setIsSaving(true);
    setSaveError("");
    try {
      const saved = await invoke<AppSettings>("save_app_settings", { settings: appSettings });
      const normalized = normalizeSettings(saved);
      setAppSettings(current => current === appSettings ? normalized : current);
      setSavedAppSettings(normalized);
      appendLog("Settings saved.");
    } catch (error) {
      const message = String(error).trim();
      setSaveError(message);
      appendLog(`Settings save failed: ${message}`);
    } finally {
      setIsSaving(false);
    }
  }

  function updateAppSettings(patch: Partial<AppSettings>) {
    setAppSettings((current) => ({ ...current, ...patch }));
  }

  function discardSettings() {
    setAppSettings(savedAppSettings);
    setSaveError("");
  }

  async function openExternalDownload(url: string) {
    try {
      await openUrl(url);
    } catch (error) {
      appendLog(`Could not open download URL: ${String(error).trim()}`);
    }
  }

  async function flushTempFolder() {
    if (tempClear.state === "running") return;
    setTempClear({ state: "running", message: "" });
    try {
      const result = await invoke<JobResult>("flush_temp_folder");
      setTempClear({ state: "cleared", message: result.outputPath });
      appendLog(result.log);
    } catch (error) {
      const message = String(error).trim();
      setTempClear({ state: "failed", message });
      appendLog(`Temp flush failed: ${message}`);
    }
  }

  return {
    appSettings,
    savedAppSettings,
    isSaving,
    saveError,
    tempClear,
    hasUnsavedSettings: JSON.stringify(appSettings) !== JSON.stringify(savedAppSettings),
    setAppSettings,
    saveSettings,
    discardSettings,
    updateAppSettings,
    openExternalDownload,
    flushTempFolder,
  };
}
