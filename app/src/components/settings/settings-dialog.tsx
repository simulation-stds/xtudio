import { AboutSettings } from "./about-settings";
import { CatalogNavigation, CatalogRow } from "./catalog-tool-row";
import { VosrSettings } from "@/components/settings/vosr-settings";
import { SubtitleFontSettings } from "@/components/settings/subtitle-font-settings";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { SidebarAlert } from "@/components/sidebar-alert";
import type { Transcription } from "@/hooks/use-transcription";
import { TranscriptionTools } from "@/components/transcription-tools";
import { DubbingSetup } from "./dubbing-setup";
import type { useAudioTranslation } from "@/hooks/use-audio-translation";
import { AudioGenerationSettings } from "./audio-generation-settings";
import type { AudioGeneration } from "@/hooks/use-audio-generation";
import { AudioModelSettings } from "@/components/settings/audio-model-settings";
import type { useAudioModels } from "@/hooks/use-audio-models";
import { HuggingFaceSettings } from "./hugging-face-settings";
import { DeepSeekSettings } from "./deepseek-settings";
import { GeneralSettings } from "@/components/settings/general-settings";
import { MustHaveSettings, type RuntimeTab } from "@/components/settings/must-have-settings";
import { SettingsSidebar, type SettingsSection } from "@/components/settings/settings-sidebar";
import { ImageModelSettings, VideoSettings } from "@/components/settings/video-settings";
import type { useAppSettings } from "@/hooks/use-app-settings";
import type { useDerivedUiState } from "@/hooks/use-derived-ui-state";
import type { useFilePickers } from "@/hooks/use-file-pickers";
import type { useSettingsState } from "@/hooks/use-settings-state";
import type { useToolManagement } from "@/hooks/use-tool-management";
import type { useToolState } from "@/hooks/use-tool-state";
import type { useVideoForm } from "@/hooks/use-video-form";
import {
  basicModelByTool,
  cudaDownloadUrl,
  cudnnDownloadUrl,
  gitDownloadUrl,
} from "@/lib/app-options";
import { createEmptyUpdateAvailability, type ToolUpdateCheck, type UpdateAvailability } from "@/lib/update-availability";

import { ToolCheckContext } from "@/components/settings/tool-check-context";
import { settingsTools } from "@/lib/tool-loading";
import { backendDevice, processingDeviceOrder, processingDevices } from "@/lib/model-devices";

type SettingsDialogProps = {
  dubbing: ReturnType<typeof useAudioTranslation>;
  transcription: Transcription;
  audioModels: ReturnType<typeof useAudioModels>;
  audioGeneration: AudioGeneration;
  settingsState: ReturnType<typeof useSettingsState>;
  appSettingsState: ReturnType<typeof useAppSettings>;
  filePickers: ReturnType<typeof useFilePickers>;
  toolManagement: ReturnType<typeof useToolManagement>;
  derivedState: ReturnType<typeof useDerivedUiState>;
  toolState: ReturnType<typeof useToolState>;
  videoForm: ReturnType<typeof useVideoForm>;
};

const updateToolNames = { facefusion: "FaceFusion", supir: "SUPIR" };
const updateCheckLabels: Record<ToolUpdateCheck["status"], string> = {
  unavailable: "No checkable installation",
  current: "Up to date",
  available: "Update available",
  failed: "Check failed",
};

export function SettingsDialog({
  dubbing,
  transcription,
  audioModels,
  audioGeneration,
  settingsState,
  appSettingsState,
  filePickers,
  toolManagement,
  derivedState,
  toolState,
  videoForm,
}: SettingsDialogProps) {
  const { tools, models, rifeModels, faceFusionStatus, flux2Status, wan21Status, wan22Status } = toolState;
  const [updateAvailability, setUpdateAvailability] = useState(createEmptyUpdateAvailability);
  const [updateStatus, setUpdateStatus] = useState<"idle" | "checking" | "finished" | "failed">("idle");
  const [runtimeTab, setRuntimeTab] = useState<RuntimeTab>("environments");
  const [runtimeOrigin, setRuntimeOrigin] = useState<{tab: string; tool: string} | null>(null);
  const [packageId, setPackageId] = useState("");
  const [packageOutlet, setPackageOutlet] = useState<HTMLDivElement | null>(null);
  const optionsButton = useRef<HTMLElement | null>(null);
  function openPackage(id: string, storageKey?: string) {
    if (storageKey) void toolState.ensureStorage(storageKey);
    if (!packageId) optionsButton.current = document.activeElement as HTMLElement;
    setPackageId(id);
  }
  const { requestedTool, setRequestedTool, setExpandedTool } = settingsState;
  useEffect(() => {
    if (!requestedTool) return;
    optionsButton.current = document.activeElement as HTMLElement;
    setExpandedTool(requestedTool.family);
    setPackageId(requestedTool.title);
    setRequestedTool(null);
  }, [requestedTool, setRequestedTool, setExpandedTool]);

  useEffect(() => {
    if (packageId) packageOutlet?.querySelector<HTMLElement>("h2")?.focus();
  }, [packageId, packageOutlet]);

  function openRuntime(tab: RuntimeTab, resource = "") {
    setRuntimeOrigin({ tab: settingsState.settingsTab, tool: packageId });
    setRuntimeTab(tab);
    settingsState.setSettingsTab("must");
    settingsState.selectMustHaveTab("runtimes");
    setPackageId(resource);
  }

  function backToCatalog() {
    setPackageId("");
    requestAnimationFrame(() => optionsButton.current?.focus());
  }
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [faceFusionUpdated, setFaceFusionUpdated] = useState(false);
  const detectedDeviceRows = processingDevices(toolState.devices, toolState.cudaDevices, toolState.cpuName);
  const deviceOrder = processingDeviceOrder(appSettingsState.appSettings, detectedDeviceRows);
  const savedOrder = processingDeviceOrder(appSettingsState.savedAppSettings, detectedDeviceRows);
  const setupDevice = backendDevice(savedOrder, detectedDeviceRows, "cuda", true) === "-1" ? "cpu" : "cuda";
  const deviceChecks = [toolState.checks.devices, toolState.checks.cudaDevices, toolState.checks.cpuDevice];
  const deviceCheck = deviceChecks.includes("checking") ? "checking"
    : deviceChecks.includes("failed") ? "failed" : undefined;
  const { ensureTool, ensureStorage } = toolState;
  const subtab = settingsState.settingsTab === "general" ? settingsState.generalTab : settingsState.settingsTab === "must" ? settingsState.mustHaveTab : "";
  const requested = useMemo(() => {
    const tab = settingsState.settingsTab;
    if (tab === "image") return [...settingsTools(tab, "editing"), ...settingsTools(tab, "generative"), "conda" as const];
    if (tab === "video") return [...settingsTools(tab, "editing"), ...settingsTools(tab, "generative")];
    return settingsTools(tab, subtab, /Windows/i.test(navigator.userAgent));
  }, [settingsState.settingsTab, subtab]);
  useEffect(() => {
    if (!settingsState.isSettingsOpen) return;
    for (const tool of requested) void ensureTool(tool);
  }, [settingsState.isSettingsOpen, requested, ensureTool]);
  useEffect(() => {
    if (!settingsState.isSettingsOpen || !settingsState.expandedTool) return;
    if (settingsState.expandedTool === "wan") {
      void ensureStorage("wan21");
      void ensureStorage("wan22");
    } else {
      void ensureStorage(settingsState.expandedTool);
    }
  }, [settingsState.isSettingsOpen, settingsState.expandedTool, ensureStorage]);

  const failedTools = requested.filter(tool => toolState.checks[tool] === "failed");
  const updateChecks = updateAvailability.checks;
  const updateCheckFailed = updateChecks.some(check => check.status === "failed");
  const hasToolUpdates = updateChecks.some(check => check.status === "available");
  const checkedTool = updateChecks.some(check => check.status === "available" || check.status === "current");
  const section: SettingsSection = settingsState.settingsTab === "general" ? settingsState.generalTab
    : settingsState.settingsTab === "fonts" ? "fonts"
    : settingsState.settingsTab === "about" ? "about"
    : settingsState.settingsTab === "must" && settingsState.mustHaveTab !== "tools" ? "runtimes"
    : "catalog";

  function selectSection(next: SettingsSection) {
    setRuntimeOrigin(null);
    setRuntimeTab("environments");
    setPackageId("");
    if (next === "catalog" || next === "runtimes") {
      settingsState.setSettingsTab("must");
      settingsState.selectMustHaveTab(next === "runtimes" ? "runtimes" : "tools");
    } else if (next === "fonts" || next === "about") {
      settingsState.setSettingsTab(next);
    } else {
      settingsState.setSettingsTab("general");
      settingsState.selectGeneralTab(next);
    }
  }

  const checkUpdates = useCallback(async () => {
    setUpdateStatus("checking");
    setFaceFusionUpdated(false);
    try {
      const updates = await invoke<UpdateAvailability>("check_tool_updates");
      setUpdateAvailability({ ...updates, checks: updates.checks ?? [] });
      setUpdateStatus("finished");
    } catch {
      setUpdateStatus("failed");
    }
  }, []);

  async function updateFaceFusion() {
    const updated = await toolManagement.updateFaceFusion();
    if (updated && updateAvailability.facefusion) {
      setUpdateAvailability(current => ({
        ...current,
        facefusion: false,
        checks: current.checks.map(check => check.tool === "facefusion" ? { tool: "facefusion", status: "current" } : check),
      }));
      setFaceFusionUpdated(true);
    }
  }

  function changeDialogOpen(open: boolean) {
    if (!open && appSettingsState.isSaving) return;
    if (!open && appSettingsState.hasUnsavedSettings) {
      setConfirmDiscard(current => !current);
      return;
    }
    setConfirmDiscard(false);
    setRuntimeOrigin(null);
    setExpandedTool("");
    setPackageId("");
    settingsState.setIsSettingsOpen(open);
  }

  return (
    <Dialog open={settingsState.isSettingsOpen} onOpenChange={changeDialogOpen}>
      <DialogContent className={confirmDiscard ? "settings-modal settings-confirm-discard" : "settings-modal"}>
        <DialogHeader className="settings-modal-header">
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription className="sr-only">Preferences, folders, devices, and tool setup</DialogDescription>
        </DialogHeader>

        {confirmDiscard && (
          <section className="settings-discard-body" aria-labelledby="settings-discard-title">
            <h2 id="settings-discard-title">Discard unsaved changes?</h2>
            <p>Your workspace will reopen with the last saved preferences.</p>
          </section>
        )}
        <Tabs hidden={confirmDiscard} value={settingsState.settingsTab} onValueChange={value => {
          setPackageId("");
          setExpandedTool("");
          if (value === "must") settingsState.selectMustHaveTab("tools");
          settingsState.setSettingsTab(value);
        }} className="settings-layout">
          <SettingsSidebar current={section} onSelect={selectSection} />

          <ScrollArea className="settings-content-scroll">
            <ToolCheckContext.Provider value={{ checks: toolState.checks, retry: tool => { void toolState.refreshToolState([tool]); } }}>
            <CatalogNavigation.Provider value={(section === "catalog" || section === "runtimes") ? { selected: packageId, open: openPackage, outlet: packageOutlet, openRuntime } : null}>
            <div className="settings-content" data-catalog={section === "catalog"} data-package-open={Boolean(packageId)}>
              <div ref={setPackageOutlet} className="catalog-package-outlet" hidden={!packageId} />
              {appSettingsState.saveError && (
                <SidebarAlert severity="failure" title="Couldn’t save settings">
                  <p>{appSettingsState.saveError}</p>
                </SidebarAlert>
              )}
              {section === "catalog" && (
                <>
                  <header className="settings-catalog-heading">
                    <h2>Tool catalog</h2>
                    <Button type="button" variant="outline" onClick={() => void checkUpdates()}
                      disabled={updateStatus === "checking" || toolManagement.isUpdatingFaceFusion}>
                      {updateStatus === "checking" ? "Checking…" : "Check updates"}
                    </Button>
                  </header>
                  <TabsList variant="line" className="settings-catalog-tabs" aria-label="Tool catalog categories">
                    <TabsTrigger value="must">Core</TabsTrigger>
                    <TabsTrigger value="video">Video</TabsTrigger>
                    <TabsTrigger value="image">Image</TabsTrigger>
                    <TabsTrigger value="audio">Audio</TabsTrigger>
                  </TabsList>
                  {updateStatus === "checking" && <SidebarAlert severity="running" title="Checking for tool updates…" />}
                  {updateStatus === "failed" && <SidebarAlert severity="failure" title="Couldn’t check for updates"
                    actions={<Button variant="outline" onClick={() => void checkUpdates()}>Retry</Button>} />}
                  {updateStatus === "finished" && (
                    <SidebarAlert severity={updateCheckFailed ? "failure" : checkedTool && !hasToolUpdates ? "success" : "ready"}
                      title={updateCheckFailed ? "Some update checks failed" : hasToolUpdates ? "Tool updates available"
                        : faceFusionUpdated ? "FaceFusion is up to date" : checkedTool ? "Checked tools are up to date" : "No checkable installations"}
                      actions={updateCheckFailed && <Button variant="outline" type="button" onClick={() => void checkUpdates()}>Retry</Button>}>
                      <dl className="settings-update-checks">
                        {updateChecks.map(check => <div key={check.tool}>
                          <dt>{updateToolNames[check.tool]}</dt>
                          <dd>{updateCheckLabels[check.status]}{check.message && <small>{check.message}</small>}</dd>
                        </div>)}
                      </dl>
                      <p>Other tools use pinned versions or are updated outside Xtudio.</p>
                    </SidebarAlert>
                  )}
                </>
              )}
              {section === "runtimes" && failedTools.length > 0 && (
                <SidebarAlert severity="failure" title={failedTools.includes("git") ? "Couldn’t check Git" : "Couldn’t check the runtime environment"}
                  actions={<Button variant="outline" type="button" onClick={() => void toolState.refreshToolState(failedTools)}>Retry checks</Button>}>
                  <p>Retry the checks to refresh the list. See Log for details.</p>
                </SidebarAlert>
              )}
              {section === "catalog" && failedTools.includes("devices") && (
                <div className="catalog-device-warning" role="status"><span>Couldn’t check video acceleration devices.</span><Button variant="outline" type="button" onClick={() => void toolState.refreshToolState(["devices"])}>Retry check</Button></div>
              )}
              <TabsContent value="general" className="settings-tab-content">

                <GeneralSettings
                  defaultDownloadFolder={appSettingsState.appSettings.defaultDownloadFolder}
                  tempFolder={appSettingsState.appSettings.tempFolder}
                  savedTempFolder={appSettingsState.savedAppSettings.tempFolder}
                  previewCacheFolder={appSettingsState.appSettings.previewCacheFolder}
                  savedPreviewCacheFolder={appSettingsState.savedAppSettings.previewCacheFolder}
                  tempClear={appSettingsState.tempClear}
                  isSaving={appSettingsState.isSaving}
                  detectedDeviceRows={detectedDeviceRows}
                  deviceCheck={deviceCheck}
                  onRetryDevices={() => void toolState.refreshToolState(["devices", "cudaDevices", "cpuDevice"])}
                  tab={settingsState.generalTab}
                  deviceOrder={deviceOrder}
                  automaticDubDevices={appSettingsState.appSettings.automaticDubDevices}
                  onSetAutomaticDubDevices={checked => appSettingsState.updateAppSettings({ automaticDubDevices: checked })}
                  playNotifications={appSettingsState.appSettings.playNotifications}
                  showInfoIcons={appSettingsState.appSettings.showInfoIcons}
                  onSetDeviceOrder={(order) => appSettingsState.updateAppSettings({ processingDevicePriority: order, preferredModelDevice: order[0] ?? "" })}
                  onSetPlayNotifications={(checked) => appSettingsState.updateAppSettings({ playNotifications: checked })}
                  onSetShowInfoIcons={(checked) => appSettingsState.updateAppSettings({ showInfoIcons: checked })}
                  onChooseDefaultDownloadFolder={filePickers.chooseDefaultDownloadFolder}
                  onChooseTempFolder={filePickers.chooseTempFolder}
                  onChoosePreviewCacheFolder={filePickers.choosePreviewCacheFolder}
                  onChangeFolderPaths={appSettingsState.updateAppSettings}
                  onFlushTempFolder={appSettingsState.flushTempFolder} />

                {settingsState.generalTab === "interface" && <>
                  <HuggingFaceSettings tools={transcription} />
                  <DeepSeekSettings />
                </>}
              </TabsContent>

              <TabsContent value="must" className="settings-tab-content">

                <MustHaveSettings
                  tools={tools}
                  tab={settingsState.mustHaveTab} runtimeTab={runtimeTab} onRuntimeTab={setRuntimeTab}
                  expandedTool={settingsState.expandedTool}
                  isUpdatingFfmpeg={toolManagement.isUpdatingFfmpeg}
                  isUpdatingImageMagick={toolManagement.isUpdatingImageMagick}
                  isUpdatingMiniforge={toolManagement.isUpdatingMiniforge}
                  hasFfmpegUpdate={updateAvailability.ffmpeg}
                  hasImageMagickUpdate={updateAvailability.imagemagick}
                  hasMiniforgeUpdate={updateAvailability.miniforge}
                  faceFusionStatus={faceFusionStatus}
                  cudaFolderLabel={appSettingsState.appSettings.cudaBinFolder || ""}
                  cudnnFolderLabel={appSettingsState.appSettings.cudnnBinFolder || ""}
                  gitDownloadUrl={gitDownloadUrl}
                  cudaDownloadUrl={cudaDownloadUrl}
                  cudnnDownloadUrl={cudnnDownloadUrl}
                  storageFor={derivedState.storageFor}
                  onSetExpandedTool={settingsState.setExpandedTool}
                  onUpdateFfmpeg={toolManagement.updateFfmpeg}
                  onUpdateImageMagick={toolManagement.updateImageMagick}
                  onDeleteImageMagick={toolManagement.deleteImageMagick}
                  onUpdateMiniforge={toolManagement.updateMiniforge}
                  onChooseRuntimeFolder={filePickers.chooseRuntimeFolder}
                  onOpenExternalDownload={appSettingsState.openExternalDownload} />

              </TabsContent>

              <TabsContent value="video" className="settings-tab-content">

                <VideoSettings
                  tools={tools}
                  expandedTool={settingsState.expandedTool}
                  realEsrganModelRows={derivedState.realEsrganModelRows}
                  rifeModelRows={derivedState.rifeModelRows}
                  basicRealEsrganModel={basicModelByTool.realesrgan}
                  basicRifeModel={basicModelByTool.rife}
                  hasRealEsrganModels={models.length > 0}
                  hasRifeModels={rifeModels.length > 0}
                  isUpdatingEsrgan={toolManagement.isUpdatingEsrgan}
                  isUpdatingRife={toolManagement.isUpdatingRife}
                  isUpdatingFaceFusion={toolManagement.isUpdatingFaceFusion}
                  faceFusionUpdateError={toolManagement.faceFusionUpdateError}
                  isUpdatingWan21={toolManagement.isUpdatingWan21}
                  isUpdatingWan22={toolManagement.isUpdatingWan22}
                  hasRealEsrganUpdate={updateAvailability.realesrgan}
                  hasRifeUpdate={updateAvailability.rife}
                  hasFaceFusionUpdate={updateAvailability.facefusion}
                  hasWan21Update={updateAvailability.wan21}
                  hasWan22Update={updateAvailability.wan22}
                  faceFusionStatus={faceFusionStatus}
                  wan21Status={wan21Status}
                  wan22Status={wan22Status}
                  faceFusionRuntime={videoForm.faceFusionRuntime}
                  storageFor={derivedState.storageFor}
                  onSetExpandedTool={settingsState.setExpandedTool}
                  onDeleteModel={toolManagement.deleteModel}
                  onDeleteAllModels={toolManagement.deleteAllModels}
                  onUpdateRealEsrgan={toolManagement.updateRealEsrgan}
                  onUpdateRife={toolManagement.updateRife}
                  modelSetupErrors={toolManagement.modelSetupErrors}
                  onUpdateFaceFusion={updateFaceFusion}
                  onUpdateWan21={toolManagement.updateWan21}
                  onDeleteWan21={toolManagement.deleteWan21}
                  onUpdateWan22={toolManagement.updateWan22}
                  onDeleteWan22={toolManagement.deleteWan22}
                  onSetFaceFusionRuntime={videoForm.setFaceFusionRuntime} />

              </TabsContent>

              <TabsContent value="image" className="settings-tab-content">

                <ImageModelSettings
                  vosrSettings={<VosrSettings status={toolState.vosrStatus}
                    installing={toolManagement.isInstallingVosr}
                    onInstall={toolManagement.installVosr}
                    onCancel={() => { void invoke("cancel_vosr").catch(() => {}); }} />}
                  tools={tools}
                  flux2Status={flux2Status}
                  flux2SetupError={toolManagement.modelSetupErrors.flux2}
                  isUpdatingFlux2={toolManagement.isUpdatingFlux2}
                  hasFlux2Update={updateAvailability.flux2}
                  updatingImageCodecTool={toolManagement.updatingImageCodecTool}
                  imageCodecUpdates={{
                    oxipng: updateAvailability.oxipng,
                    libavif: updateAvailability.libavif,
                    libwebp: updateAvailability.libwebp,
                    mozjpeg: updateAvailability.mozjpeg,
                  }}
                  storageFor={derivedState.storageFor}
                  onUpdateFlux2={toolManagement.updateFlux2}
                  onUpdateImageCodecTool={toolManagement.updateImageCodecTool}
                  onDeleteImageCodecTool={toolManagement.deleteImageCodecTool} />

              </TabsContent>

              <TabsContent value="fonts" className="settings-tab-content"><SubtitleFontSettings tools={transcription} /></TabsContent>
              <TabsContent value="about" className="settings-tab-content">
                <AboutSettings />
              </TabsContent>
              <TabsContent value="audio" className="settings-tab-content">
                <DubbingSetup dub={dubbing} open={packageId === "Translate audio"}
                  onPreferences={() => { backToCatalog(); settingsState.setSettingsTab("general"); settingsState.selectGeneralTab("interface"); }}
                  onCore={() => { backToCatalog(); settingsState.setSettingsTab("must"); settingsState.selectMustHaveTab("tools"); }} />
                <AudioModelSettings audioModels={audioModels} preferredDevice={setupDevice} />
                <CatalogRow title="WhisperX" description="Transcription and word alignment" fact="Speaker labels · Optional pyannote model" installed={Boolean(transcription.status?.installed)}
                  status={transcription.busy ? transcription.step : transcription.status?.installed ? "Installed" : transcription.status ? "Not installed" : transcription.error ? "Check failed" : "Checking…"}>
                  <TranscriptionTools tools={transcription} installationOnly />
                </CatalogRow>
                <AudioGenerationSettings generation={audioGeneration} transcription={transcription} />
              </TabsContent>
            </div>
            </CatalogNavigation.Provider>
            </ToolCheckContext.Provider>
          </ScrollArea>
        </Tabs>
        <footer className="settings-modal-footer">
          {confirmDiscard ? (
            <>
              <Button autoFocus type="button" variant="outline" onClick={() => setConfirmDiscard(false)}>Keep editing</Button>
              <Button className="danger-action" variant="outline" type="button" onClick={() => {
                appSettingsState.discardSettings();
                setConfirmDiscard(false);
                setPackageId("");
                settingsState.setIsSettingsOpen(false);
              }}>Discard changes</Button>
            </>
          ) : (
            <>
              {runtimeOrigin && <Button className="settings-return" type="button" variant="outline" onClick={() => {
                settingsState.setSettingsTab(runtimeOrigin.tab);
                setPackageId(runtimeOrigin.tool);
                setRuntimeOrigin(null);
              }}>Back to {runtimeOrigin.tool}</Button>}
              {packageId && !runtimeOrigin && <Button className="settings-return" type="button" variant="outline" onClick={backToCatalog}>{section === "runtimes" ? "Back to runtimes" : `Back to ${settingsState.settingsTab === "must" ? "Core" : settingsState.settingsTab[0].toUpperCase() + settingsState.settingsTab.slice(1)} catalog`}</Button>}
              <DialogClose asChild><Button disabled={appSettingsState.isSaving} type="button" variant="outline">Back to workspace</Button></DialogClose>
              {appSettingsState.hasUnsavedSettings && (
                <Button type="button" disabled={appSettingsState.isSaving || appSettingsState.tempClear.state === "running"}
                  onClick={() => void appSettingsState.saveSettings()}>
                  {appSettingsState.isSaving ? "Saving…" : appSettingsState.saveError ? "Retry save" : "Save changes"}
                </Button>
              )}
            </>
          )}
        </footer>
      </DialogContent>
    </Dialog>
  );
}
