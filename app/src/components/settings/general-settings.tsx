import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Button } from "@/components/ui/button";
import { FieldLabel, SecondaryButton, SwitchRow } from "@/components/app-controls";
import { SidebarAlert } from "@/components/sidebar-alert";
import { ModelStorageSettings } from "@/components/settings/model-storage-settings";
import { PreviewCacheSettings } from "@/components/settings/preview-cache-settings";
import type { CheckState } from "@/hooks/use-tool-state";
import { ChevronDown, ChevronUp, Cpu, Gpu } from "lucide-react";
import { nextDeviceInOrder, type ProcessingDevice } from "@/lib/model-devices";

type FolderPaths = { defaultDownloadFolder: string; tempFolder: string; previewCacheFolder: string };
type FolderDefaults = FolderPaths & { outputPath: string };

export function GeneralSettings({ defaultDownloadFolder, tempFolder, savedTempFolder, previewCacheFolder, savedPreviewCacheFolder, detectedDeviceRows, tab, deviceOrder,
  playNotifications, showInfoIcons, automaticDubDevices, onSetAutomaticDubDevices, onSetDeviceOrder, onSetPlayNotifications, onSetShowInfoIcons,
  onChooseDefaultDownloadFolder, onChooseTempFolder, onChoosePreviewCacheFolder, onChangeFolderPaths, onFlushTempFolder, tempClear, isSaving,
  deviceCheck, onRetryDevices,
}: {
  defaultDownloadFolder: string;
  tempFolder: string;
  savedTempFolder: string;
  previewCacheFolder: string;
  savedPreviewCacheFolder: string;
  tempClear: { state: "idle" | "running" | "cleared" | "failed"; message: string };
  isSaving: boolean;
  detectedDeviceRows: ProcessingDevice[];
  deviceCheck?: CheckState;
  onRetryDevices: () => void;
  tab: "folders" | "devices" | "interface";
  deviceOrder: string[];
  automaticDubDevices: boolean;
  onSetAutomaticDubDevices: (checked: boolean) => void;
  playNotifications: boolean;
  showInfoIcons: boolean;
  onSetDeviceOrder: (order: string[]) => void;
  onSetPlayNotifications: (checked: boolean) => void;
  onSetShowInfoIcons: (checked: boolean) => void;
  onChooseDefaultDownloadFolder: () => void;
  onChooseTempFolder: () => void;
  onChoosePreviewCacheFolder: () => void;
  onChangeFolderPaths: (paths: FolderPaths) => void;
  onFlushTempFolder: () => void;
}) {
  const [confirmFlush, setConfirmFlush] = useState(false);
  const [defaults, setDefaults] = useState<FolderDefaults | null>(null);
  const [defaultsUnavailable, setDefaultsUnavailable] = useState(false);
  const [defaultsAttempt, setDefaultsAttempt] = useState(0);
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
  }, [tab, defaults, defaultsAttempt]);

  if (tab === "folders") {
    const outputIsDefault = defaults && [defaults.defaultDownloadFolder, defaults.outputPath].includes(defaultDownloadFolder);
    const customPaths = Boolean(defaults && (
      !outputIsDefault || tempFolder !== defaults.tempFolder ||
      (previewCacheFolder && previewCacheFolder !== defaults.previewCacheFolder)
    ));
    const canBrowse = defaultsUnavailable || customPaths || enableCustomPicker;
    return (
      <section className="settings-general-page">
        <h2>Folders</h2>
        <p>Choose where Xtudio stores exports, temporary files, timeline thumbnails, and models.</p>
        {defaultsUnavailable && (
          <SidebarAlert severity="setup" title="Default folders are unavailable"
            actions={<SecondaryButton type="button" onClick={() => setDefaultsAttempt(attempt => attempt + 1)}>Retry</SecondaryButton>}>
            <p>You can still browse for custom folders.</p>
          </SidebarAlert>
        )}
        {defaults && (
          <SwitchRow help="Choose your own storage folders. Turning this off restores the default paths." checked={canBrowse} onCheckedChange={enabled => {
            setEnableCustomPicker(enabled);
            if (enabled && previousPaths.current) {
              onChangeFolderPaths(previousPaths.current);
            } else if (!enabled) {
              if (customPaths) previousPaths.current = { defaultDownloadFolder, tempFolder, previewCacheFolder };
              onChangeFolderPaths({
                defaultDownloadFolder: defaults.defaultDownloadFolder,
                tempFolder: defaults.tempFolder,
                previewCacheFolder: defaults.previewCacheFolder,
              });
            }
          }}>Use custom paths</SwitchRow>
        )}
        <div className="settings-folder-row">
          <div><h3><FieldLabel help="Choose where completed exports are saved.">Output folder</FieldLabel></h3><code>{outputIsDefault ? defaults.outputPath : defaultDownloadFolder || "output"}</code></div>
          {canBrowse && <SecondaryButton type="button" aria-label="Browse output folder" onClick={onChooseDefaultDownloadFolder}>Browse…</SecondaryButton>}
        </div>
        <p className="settings-note">Exports are grouped by media type and tool. Repeat exports get a numbered file name.</p>
        <div className="settings-folder-row">
          <div><h3><FieldLabel help="Holds working files created while tools process media.">Temporary folder</FieldLabel></h3><code>{tempFolder || "temp"}</code></div>
          {canBrowse && <SecondaryButton type="button" aria-label="Browse temporary folder" onClick={onChooseTempFolder}>Browse…</SecondaryButton>}
        </div>
        {confirmFlush ? (
          <section className="settings-folder-confirm" aria-label="Confirm clearing temporary files">
            <p>Clear the temporary files Xtudio created under <code>{savedTempFolder || "temp"}</code>? Other files in this folder are kept.</p>
            <div>
              <SecondaryButton type="button" onClick={() => setConfirmFlush(false)}>Cancel</SecondaryButton>
              <Button type="button" variant="destructive" disabled={isSaving} onClick={() => {
                setConfirmFlush(false);
                onFlushTempFolder();
              }}>Clear temporary files</Button>
            </div>
          </section>
        ) : tempClear.state === "failed" ? (
          <SidebarAlert severity="failure" title="Couldn’t clear temporary files"
            actions={<SecondaryButton className="danger-action" type="button" onClick={() => setConfirmFlush(true)}>Retry</SecondaryButton>}>
            <p>{tempClear.message}</p>
          </SidebarAlert>
        ) : (
          <div>
            <SecondaryButton className="danger-action" type="button" disabled={isSaving || tempClear.state === "running"} onClick={() => setConfirmFlush(true)}>
              {tempClear.state === "running" ? "Clearing temporary files…" : "Flush temporary files…"}
            </SecondaryButton>
            {tempClear.state === "cleared" && <p className="settings-note" role="status">Temporary files cleared.</p>}
          </div>
        )}
        <PreviewCacheSettings
          key={previewCacheFolder}
          folder={previewCacheFolder}
          savedFolder={savedPreviewCacheFolder}
          defaultFolder={defaults?.previewCacheFolder}
          canBrowse={canBrowse}
          isSaving={isSaving}
          onBrowse={onChoosePreviewCacheFolder}
        />
        <ModelStorageSettings />
      </section>
    );
  }

  if (tab === "devices") {
    const rows = deviceOrder.flatMap(id => detectedDeviceRows.filter(device => device.id === id));
    return (
      <section className="settings-general-page">
        <h2>Processing device</h2>
        <p>Tools using device priority try compatible devices from top to bottom.</p>
        <SwitchRow checked={automaticDubDevices} onCheckedChange={onSetAutomaticDubDevices}
          help="Choose a device for each Translate Audio step using available hardware and past processing times. Turn this off to use the priority below.">
          Auto device selection for Translate audio
        </SwitchRow>
        {deviceCheck === "failed" && (
          <SidebarAlert severity="failure" title="Couldn’t detect graphics devices"
            actions={<SecondaryButton type="button" onClick={onRetryDevices}>Retry detection</SecondaryButton>}>
            <p>You can still reorder available devices below.</p>
          </SidebarAlert>
        )}
        {deviceCheck === "checking" && <p role="status">Checking for graphics devices…</p>}
        <ol className="settings-device-choices" aria-label="Device priority">
          {rows.map((device, index) => {
            const DeviceIcon = device.runtime === "CPU" ? Cpu : Gpu;
            const move = (direction: -1 | 1) => onSetDeviceOrder(nextDeviceInOrder(deviceOrder, detectedDeviceRows, device.id, direction));
            return (
              <li key={device.id} className="settings-device-row" data-preferred={index === 0 || undefined}>
                <DeviceIcon aria-hidden="true" className="size-[20px] shrink-0 text-muted-foreground" size={20} strokeWidth={1.8} absoluteStrokeWidth />
                <span className="settings-device-name"><strong>{device.name}</strong><small>{device.runtime}</small></span>
                <span className="settings-device-actions">
                  <Button type="button" variant="ghost" size="icon-sm" disabled={index === 0}
                    aria-label={`Move ${device.name} up`} title="Move up" onClick={() => move(-1)}><ChevronUp /></Button>
                  <Button type="button" variant="ghost" size="icon-sm" disabled={index === rows.length - 1}
                    aria-label={`Move ${device.name} down`} title="Move down" onClick={() => move(1)}><ChevronDown /></Button>
                </span>
              </li>
            );
          })}
        </ol>
      </section>
    );
  }

  return (
    <section className="settings-general-page">
      <h2>Preferences</h2>
      <p>Control what you hear and see while working.</p>
      <div className="settings-preference-row">
        <div><h3><FieldLabel help="Controls completion sounds for background jobs.">Play notifications</FieldLabel></h3><p>Play a sound when a job finishes or fails.</p></div>
        <SwitchRow checked={playNotifications} onCheckedChange={onSetPlayNotifications}>
          <span className="sr-only">Play notifications</span>
        </SwitchRow>
      </div>
      <div className="settings-preference-row">
        <div><h3><FieldLabel help="Turn off the info icons to hide contextual help throughout the app.">Show info icons</FieldLabel></h3><p>Show tool explanations beside workspace settings.</p></div>
        <SwitchRow checked={showInfoIcons} onCheckedChange={onSetShowInfoIcons}>
          <span className="sr-only">Show info icons</span>
        </SwitchRow>
      </div>
    </section>
  );
}
