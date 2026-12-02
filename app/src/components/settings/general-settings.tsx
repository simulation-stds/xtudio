import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Button } from "@/components/ui/button";
import { SecondaryButton, SwitchRow } from "@/components/app-controls";
import { Cpu, Monitor } from "lucide-react";

type FolderPaths = { defaultDownloadFolder: string; tempFolder: string };
type FolderDefaults = FolderPaths & { outputPath: string };

export function GeneralSettings({ defaultDownloadFolder, tempFolder, savedTempFolder, detectedDeviceRows, tab, preferredModelDevice,
  playNotifications, showInfoIcons, onSetPreferredModelDevice, onSetPlayNotifications, onSetShowInfoIcons,
  onChooseDefaultDownloadFolder, onChooseTempFolder, onChangeFolderPaths, onFlushTempFolder,
}: {
  defaultDownloadFolder: string;
  tempFolder: string;
  savedTempFolder: string;
  detectedDeviceRows: { index: number; id: string; name: string; runtime: string }[];
  tab: "folders" | "devices" | "interface";
  preferredModelDevice: string;
  playNotifications: boolean;
  showInfoIcons: boolean;
  onSetPreferredModelDevice: (device: string) => void;
  onSetPlayNotifications: (checked: boolean) => void;
  onSetShowInfoIcons: (checked: boolean) => void;
  onChooseDefaultDownloadFolder: () => void;
  onChooseTempFolder: () => void;
  onChangeFolderPaths: (paths: FolderPaths) => void;
  onFlushTempFolder: () => void;
}) {
  const [confirmFlush, setConfirmFlush] = useState(false);
  const [defaults, setDefaults] = useState<FolderDefaults | null>(null);
  const [defaultsUnavailable, setDefaultsUnavailable] = useState(false);
  const [enableCustomPicker, setEnableCustomPicker] = useState(false);
  const previousPaths = useRef<FolderPaths | null>(null);

  useEffect(() => {
    if (tab !== "folders" || defaults) return;
    let active = true;
    setDefaultsUnavailable(false);
    invoke<FolderDefaults>("get_default_folders")
      .then(paths => { if (active) setDefaults(paths); })
      .catch(() => { if (active) setDefaultsUnavailable(true); });
    return () => { active = false; };
  }, [tab, defaults]);

  if (tab === "folders") {
    const outputIsDefault = defaults && [defaults.defaultDownloadFolder, defaults.outputPath].includes(defaultDownloadFolder);
    const customPaths = Boolean(defaults && (!outputIsDefault || tempFolder !== defaults.tempFolder));
    const canBrowse = defaultsUnavailable || customPaths || enableCustomPicker;
    return (
      <section className="settings-general-page">
        <h2>Folders</h2>
        <p>Choose where Xtudio writes finished work and temporary files.</p>
        {defaults && (
          <SwitchRow checked={canBrowse} onCheckedChange={enabled => {
            setEnableCustomPicker(enabled);
            if (enabled && previousPaths.current) {
              onChangeFolderPaths(previousPaths.current);
            } else if (!enabled) {
              if (customPaths) previousPaths.current = { defaultDownloadFolder, tempFolder };
              onChangeFolderPaths({ defaultDownloadFolder: defaults.defaultDownloadFolder, tempFolder: defaults.tempFolder });
            }
          }}>Use custom paths</SwitchRow>
        )}
        <div className="settings-folder-row">
          <div><h3>Output folder</h3><code>{outputIsDefault ? defaults.outputPath : defaultDownloadFolder || "output"}</code></div>
          {canBrowse && <SecondaryButton type="button" aria-label="Browse output folder" onClick={onChooseDefaultDownloadFolder}>Browse…</SecondaryButton>}
        </div>
        <p className="settings-note">Saved files are grouped into video, image, and audio subfolders.</p>
        <div className="settings-folder-row">
          <div><h3>Temporary folder</h3><code>{tempFolder || "temp"}</code></div>
          {canBrowse && <SecondaryButton type="button" aria-label="Browse temporary folder" onClick={onChooseTempFolder}>Browse…</SecondaryButton>}
        </div>
        {confirmFlush ? (
          <section className="settings-folder-confirm" aria-label="Confirm clearing temporary files">
            <p>Clear all files in <code>{savedTempFolder || "temp"}</code>?</p>
            <div>
              <SecondaryButton type="button" onClick={() => setConfirmFlush(false)}>Cancel</SecondaryButton>
              <Button type="button" variant="destructive" onClick={() => {
                setConfirmFlush(false);
                onFlushTempFolder();
              }}>Clear temporary files</Button>
            </div>
          </section>
        ) : <div><SecondaryButton type="button" onClick={() => setConfirmFlush(true)}>Flush temporary files…</SecondaryButton></div>}
      </section>
    );
  }

  if (tab === "devices") {
    return (
      <section className="settings-general-page">
        <h2>Processing device</h2>
        <p>Choose the preferred device for tools that support device selection.</p>
        <div className="settings-device-choices" role="group" aria-label="Preferred device">
          {detectedDeviceRows.map(device => {
            const selected = preferredModelDevice === device.id;
            const DeviceIcon = /cpu/i.test(device.runtime) || device.id === "" ? Cpu : Monitor;
            return (
              <Button key={device.id} type="button" variant="outline" aria-pressed={selected}
                onClick={() => onSetPreferredModelDevice(device.id)}>
                <DeviceIcon aria-hidden="true" /><span><strong>{device.name}</strong><small>{device.runtime}</small></span>
              </Button>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <section className="settings-general-page">
      <h2>Preferences</h2>
      <p>Control what you hear and see while working.</p>
      <div className="settings-preference-row">
        <div><h3>Play notifications</h3><p>Play a sound when a job finishes or fails.</p></div>
        <SwitchRow checked={playNotifications} onCheckedChange={onSetPlayNotifications}>
          <span className="sr-only">Play notifications</span>
        </SwitchRow>
      </div>
      <div className="settings-preference-row">
        <div><h3>Show info icons</h3><p>Show tool explanations beside workspace settings.</p></div>
        <SwitchRow checked={showInfoIcons} onCheckedChange={onSetShowInfoIcons}>
          <span className="sr-only">Show info icons</span>
        </SwitchRow>
      </div>
    </section>
  );
}
