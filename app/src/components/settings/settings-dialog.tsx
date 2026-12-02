import { VosrSettings } from "@/components/settings/vosr-settings";
import { SubtitleFontSettings } from "@/components/settings/subtitle-font-settings";
import { useCallback, useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import type { Transcription } from "@/hooks/use-transcription";
import { TranscriptionTools } from "@/components/transcription-tools";
import { AudioModelSettings } from "@/components/settings/audio-model-settings";
import type { useAudioModels } from "@/hooks/use-audio-models";
import { GeneralSettings } from "@/components/settings/general-settings";
import { MustHaveSettings } from "@/components/settings/must-have-settings";
import { SettingsSidebar, type SettingsSection } from "@/components/settings/settings-sidebar";
import { ImageModelSettings, VideoSettings } from "@/components/settings/video-settings";
import type { useAppSettings } from "@/hooks/use-app-settings";
import type { useDerivedUiState } from "@/hooks/use-derived-ui-state";
import type { useFilePickers } from "@/hooks/use-file-pickers";
import type { useModelInstall } from "@/hooks/use-model-install";
import type { useSettingsState } from "@/hooks/use-settings-state";
import type { useToolManagement } from "@/hooks/use-tool-management";
import type { useToolState } from "@/hooks/use-tool-state";
import type { useVideoForm } from "@/hooks/use-video-form";
import {
  appVersion,
  basicModelByTool,
  cudaDownloadUrl,
  cudnnDownloadUrl,
  gitDownloadUrl,
  installModelCatalog,
} from "@/lib/app-options";
import { createEmptyUpdateAvailability, type UpdateAvailability } from "@/lib/update-availability";

import { ToolCheckContext } from "@/components/settings/tool-check-context";
import { settingsTools } from "@/lib/tool-loading";

type SettingsDialogProps = {
  transcription: Transcription;
  audioModels: ReturnType<typeof useAudioModels>;
  settingsState: ReturnType<typeof useSettingsState>;
  appSettingsState: ReturnType<typeof useAppSettings>;
  filePickers: ReturnType<typeof useFilePickers>;
  toolManagement: ReturnType<typeof useToolManagement>;
  modelInstall: ReturnType<typeof useModelInstall>;
  derivedState: ReturnType<typeof useDerivedUiState>;
  toolState: ReturnType<typeof useToolState>;
  videoForm: ReturnType<typeof useVideoForm>;
};

export function SettingsDialog({
  transcription,
  audioModels,
  settingsState,
  appSettingsState,
  filePickers,
  toolManagement,
  modelInstall,
  derivedState,
  toolState,
  videoForm,
}: SettingsDialogProps) {
  const { tools, models, rifeModels, faceFusionStatus, flux2Status, wan21Status, wan22Status } = toolState;
  const [updateAvailability, setUpdateAvailability] = useState(createEmptyUpdateAvailability);
  const [updateStatus, setUpdateStatus] = useState<"idle" | "checking" | "available" | "current" | "failed">("idle");
  const { ensureTool, ensureStorage } = toolState;
  const subtab = settingsState.settingsTab === "general" ? settingsState.generalTab : settingsState.settingsTab === "must" ? settingsState.mustHaveTab : "";
  const requested = useMemo(() => {
    const tab = settingsState.settingsTab;
    if (tab === "video" || tab === "image") return [...settingsTools(tab, "editing"), ...settingsTools(tab, "generative")];
    return settingsTools(tab, subtab);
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
  const section: SettingsSection = settingsState.settingsTab === "general" ? settingsState.generalTab
    : settingsState.settingsTab === "fonts" ? "fonts"
    : settingsState.settingsTab === "about" ? "about"
    : settingsState.settingsTab === "must" && settingsState.mustHaveTab !== "tools" ? "runtimes"
    : "catalog";

  function selectSection(next: SettingsSection) {
    if (next === "catalog" || next === "runtimes") {
      settingsState.setSettingsTab("must");
      settingsState.selectMustHaveTab(next === "runtimes" ? "environments" : "tools");
    } else if (next === "fonts" || next === "about") {
      settingsState.setSettingsTab(next);
    } else {
      settingsState.setSettingsTab("general");
      settingsState.selectGeneralTab(next);
    }
  }

  const checkUpdates = useCallback(async () => {
    setUpdateStatus("checking");
    try {
      if (requested.length) await toolState.refreshToolState(requested);
      const updates = await invoke<UpdateAvailability>("check_tool_updates");
      setUpdateAvailability(updates);
      setUpdateStatus(Object.values(updates).some(Boolean) ? "available" : "current");
    } catch {
      setUpdateStatus("failed");
    }
  }, [toolState, requested]);

  return (
    <Dialog open={settingsState.isSettingsOpen} onOpenChange={settingsState.setIsSettingsOpen}>
      <DialogContent className="settings-modal" overlayClassName="settings-backdrop" showCloseButton>
        <DialogHeader className="settings-modal-header">
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription className="sr-only">Preferences, folders, devices, and tool setup</DialogDescription>
        </DialogHeader>

        <Tabs value={settingsState.settingsTab} onValueChange={value => {
          if (value === "must") settingsState.selectMustHaveTab("tools");
          settingsState.setSettingsTab(value);
        }} className="settings-layout">
          <SettingsSidebar current={section} onSelect={selectSection} />

          <ScrollArea className="settings-content-scroll">
            <ToolCheckContext.Provider value={{ checks: toolState.checks, retry: tool => { void toolState.refreshToolState([tool]); } }}>
            <div className="settings-content">
              {section === "catalog" && (
                <>
                  <header className="settings-catalog-heading">
                    <h2>Tool catalog</h2>
                    <Button type="button" variant="outline" onClick={() => void checkUpdates()} disabled={updateStatus === "checking"}>
                      {updateStatus === "checking" ? "Checking…" : "Check updates"}
                    </Button>
                  </header>
                  <TabsList variant="line" className="settings-catalog-tabs" aria-label="Tool catalog categories">
                    <TabsTrigger value="must">Core</TabsTrigger>
                    <TabsTrigger value="video">Video</TabsTrigger>
                    <TabsTrigger value="image">Image</TabsTrigger>
                    <TabsTrigger value="audio">Audio</TabsTrigger>
                  </TabsList>
                  {updateStatus !== "idle" && updateStatus !== "checking" && (
                    <p className="settings-note" role="status">
                      {updateStatus === "available" ? "Updates are available."
                        : updateStatus === "current" ? "No updates found." : "Could not check for updates. Try again."}
                    </p>
                  )}
                </>
              )}
              {failedTools.length > 0 && (
                <button type="button" onClick={() => void toolState.refreshToolState(failedTools)}>Retry checks</button>
              )}
              <TabsContent value="general" className="settings-tab-content">

                <GeneralSettings
                  defaultDownloadFolder={appSettingsState.appSettings.defaultDownloadFolder}
                  tempFolder={appSettingsState.appSettings.tempFolder}
                  savedTempFolder={appSettingsState.savedAppSettings.tempFolder}
                  detectedDeviceRows={derivedState.detectedDeviceRows}
                  tab={settingsState.generalTab}
                  preferredModelDevice={appSettingsState.appSettings.preferredModelDevice}
                  playNotifications={appSettingsState.appSettings.playNotifications}
                  showInfoIcons={appSettingsState.appSettings.showInfoIcons}
                  onSetPreferredModelDevice={(device) => appSettingsState.updateAppSettings({ preferredModelDevice: device })}
                  onSetPlayNotifications={(checked) => appSettingsState.updateAppSettings({ playNotifications: checked })}
                  onSetShowInfoIcons={(checked) => appSettingsState.updateAppSettings({ showInfoIcons: checked })}
                  onChooseDefaultDownloadFolder={filePickers.chooseDefaultDownloadFolder}
                  onChooseTempFolder={filePickers.chooseTempFolder}
                  onChangeFolderPaths={appSettingsState.updateAppSettings}
                  onFlushTempFolder={appSettingsState.flushTempFolder} />

              </TabsContent>

              <TabsContent value="must" className="settings-tab-content">

                <MustHaveSettings
                  tools={tools}
                  tab={settingsState.mustHaveTab}
                  expandedTool={settingsState.expandedTool}
                  isUpdatingFfmpeg={toolManagement.isUpdatingFfmpeg}
                  isUpdatingImageMagick={toolManagement.isUpdatingImageMagick}
                  isUpdatingMiniforge={toolManagement.isUpdatingMiniforge}
                  hasFfmpegUpdate={updateAvailability.ffmpeg}
                  hasImageMagickUpdate={updateAvailability.imagemagick}
                  hasMiniforgeUpdate={updateAvailability.miniforge}
                  faceFusionStatus={faceFusionStatus}
                  cudaStatusClass={derivedState.cudaStatusClass as "installed" | "update" | "missing"}
                  cudaStatusLabel={derivedState.cudaStatusLabel}
                  hasUsableCuda={derivedState.hasUsableCuda}
                  hasCudaWarning={derivedState.hasCudaWarning}
                  cudaFolderLabel={derivedState.cudaFolderLabel}
                  cudnnStatusClass={derivedState.cudnnStatusClass as "installed" | "update" | "missing"}
                  cudnnStatusLabel={derivedState.cudnnStatusLabel}
                  hasCudnn={derivedState.hasCudnn}
                  cudnnFolderLabel={derivedState.cudnnFolderLabel}
                  gitDownloadUrl={gitDownloadUrl}
                  cudaDownloadUrl={cudaDownloadUrl}
                  cudnnDownloadUrl={cudnnDownloadUrl}
                  storageFor={derivedState.storageFor}
                  onSelectTab={settingsState.selectMustHaveTab}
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
                  realEsrganSummary={derivedState.modelCountLabel(models.length, installModelCatalog.realesrgan.length)}
                  rifeSummary={derivedState.modelCountLabel(rifeModels.length, installModelCatalog.rife.length)}
                  basicRealEsrganModel={basicModelByTool.realesrgan}
                  basicRifeModel={basicModelByTool.rife}
                  hasRealEsrganModels={models.length > 0}
                  hasRifeModels={rifeModels.length > 0}
                  isUpdatingEsrgan={toolManagement.isUpdatingEsrgan}
                  isUpdatingRife={toolManagement.isUpdatingRife}
                  isUpdatingFaceFusion={toolManagement.isUpdatingFaceFusion}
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
                  availableFaceFusionProviders={derivedState.availableFaceFusionProviders}
                  faceFusionRuntime={videoForm.faceFusionRuntime}
                  storageFor={derivedState.storageFor}
                  onSetExpandedTool={settingsState.setExpandedTool}
                  onDeleteModel={toolManagement.deleteModel}
                  onDeleteAllModels={toolManagement.deleteAllModels}
                  onUpdateRealEsrgan={toolManagement.updateRealEsrgan}
                  onUpdateRife={toolManagement.updateRife}
                  onOpenModelInstall={modelInstall.openModelInstall}
                  onUpdateFaceFusion={toolManagement.updateFaceFusion}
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
                  expandedTool={settingsState.expandedTool}
                  flux2Status={flux2Status}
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
                  onSetExpandedTool={settingsState.setExpandedTool}
                  onUpdateFlux2={toolManagement.updateFlux2}
                  onUpdateImageCodecTool={toolManagement.updateImageCodecTool}
                  onDeleteImageCodecTool={toolManagement.deleteImageCodecTool} />

              </TabsContent>

              <TabsContent value="fonts" className="settings-tab-content"><SubtitleFontSettings tools={transcription} /></TabsContent>
              <TabsContent value="about" className="settings-tab-content">
                <section className="settings-general-page">
                  <h2>About</h2>
                  <h3>Xtudio <code>{appVersion}</code></h3>
                  <p>Local media tools for video, images, and audio.</p>
                  <h3>Credits</h3>
                  <p>Built with Tauri, React, shadcn, and Lucide. Media processing uses FFmpeg, ImageMagick, and the models listed in Tool catalog.</p>
                </section>
              </TabsContent>
              <TabsContent value="audio" className="settings-tab-content">

                <AudioModelSettings audioModels={audioModels} />
                <TranscriptionTools tools={transcription} installationOnly />

              </TabsContent>
            </div>
            </ToolCheckContext.Provider>
          </ScrollArea>
        </Tabs>
        <footer className="settings-modal-footer">
          {appSettingsState.hasUnsavedSettings && (
            <Button type="button" onClick={() => void appSettingsState.saveSettings()}>Save changes</Button>
          )}
          <DialogClose asChild><Button type="button" variant="outline">Back to workspace</Button></DialogClose>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
