import { backendDevice, cudaPreference, processingDeviceOrder, processingDevices, whisperxDeviceOrder } from "@/lib/model-devices";
import { RunningJobsContext, useRunningJobs } from "@/hooks/use-running-jobs";
import { useEffect, useRef } from "react";
import { HelpProvider } from "@/components/app-controls";
import { AppHeader } from "@/components/app-header";
import { useAudioGeneration, isAudioGeneration, generationVariantTitles } from "@/hooks/use-audio-generation";
import { AudioTranslationWorkspace } from "@/components/audio-translation-workspace";
import { useAudioTranslation } from "@/hooks/use-audio-translation";
import { AudioGenerationWorkspace } from "@/components/audio-generation-workspace";
import { AudioWorkspace } from "@/components/audio-workspace";
import { ImageWorkspace } from "@/components/image-workspace";
import { ModelCompareDialog } from "@/components/previews/model-compare-dialog";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import { VideoWorkspace } from "@/components/video-workspace";
import { useAppLifecycle } from "@/hooks/use-app-lifecycle";
import { useAppSettings } from "@/hooks/use-app-settings";
import { isAudioModel, useAudioModels } from "@/hooks/use-audio-models";
import { useAudioTools } from "@/hooks/use-audio-tools";
import { useImageTools } from "@/hooks/use-image-tools";
import { useLog } from "@/hooks/use-log";
import { useSettingsState } from "@/hooks/use-settings-state";
import { useToolCategory } from "@/hooks/use-tool-category";
import { useToolManagement } from "@/hooks/use-tool-management";
import { installModelCatalog } from "@/lib/app-options";
import { useToolState } from "@/hooks/use-tool-state";
import { useVideoWorkspaceController } from "@/hooks/use-video-workspace-controller";
import { appVersion, aspectRatios, ditherAlgorithmHelp, ditherAlgorithms } from "@/lib/app-options";
import { imageSource } from "@/lib/media-utils";
import failSoundUrl from "@/assets/sounds/fail.wav";
import successSoundUrl from "@/assets/sounds/success.wav";
import "@fontsource/roboto/latin-400.css";
import "@fontsource/roboto/latin-500.css";
import "@fontsource/roboto-mono/latin-400.css";
import "./App.css";
import "./workspace-shell.css";
import "./video-workspace.css";
import "./image-workspace.css";
import "./audio-workspace.css";
import "./settings-workspace.css";
import { useTranscription } from "@/hooks/use-transcription";
import { actionTools } from "@/lib/tool-loading";

function App() {
  const { log, notification, appendLog, jobProgress, jobStep, resetJobProgress, setJobProgress, setJobStep } = useLog();
  const runningJobs = useRunningJobs(appendLog);
  const toolState = useToolState({ appendLog });
  const settingsState = useSettingsState();
  const appSettingsState = useAppSettings(appendLog);
  const { toolCategory, setToolCategory } = useToolCategory();
  const audioModels = useAudioModels();
  const audioTools = useAudioTools({
    appendLog,
    resetJobProgress,
    jobs: runningJobs.tracker,
    activeJobs: runningJobs.active,
  });
  const generatedAudio = useAudioTools({ appendLog, resetJobProgress, jobs: runningJobs.tracker, activeJobs: runningJobs.active });
  const audioGeneration = useAudioGeneration({ action: audioTools.action, visible: toolCategory === "audio", jobs: runningJobs.tracker, activeJobs: runningJobs.active, appendLog, loadPreview: path => generatedAudio.loadAudio(path, undefined, true) });
  const { refresh: refreshAudioModel } = audioModels;
  const audioAction = audioTools.action;
  useEffect(() => {
    if (toolCategory === "audio" && isAudioModel(audioAction)) void refreshAudioModel(audioAction);
  }, [audioAction, refreshAudioModel, toolCategory]);
  const savedSettings = appSettingsState.savedAppSettings;
  const savedDevice = savedSettings.preferredModelDevice;
  const deviceRows = processingDevices(toolState.devices, toolState.cudaDevices, toolState.cpuName);
  const deviceOrder = processingDeviceOrder(savedSettings, deviceRows);
  const preferredCudaDevice = savedSettings.processingDevicePriority.length
    ? backendDevice(deviceOrder, deviceRows, "cuda", true)
    : cudaPreference(savedDevice, toolState.devices, toolState.cudaDevices);
  const dubbing = useAudioTranslation(runningJobs.tracker, runningJobs.active, appendLog,
    whisperxDeviceOrder(deviceOrder, deviceRows), savedSettings.automaticDubDevices);
  const imageTools = useImageTools({
    toolCategory,
    preferredModelDevice: savedSettings.processingDevicePriority.length ? "priority" : savedDevice,
    preferredCudaDevice,
    jobs: runningJobs.tracker,
    activeJobs: runningJobs.active,
    appendLog,
    resetJobProgress,
  });
  const videoController = useVideoWorkspaceController({
    appendLog,
    resetJobProgress,
    jobs: runningJobs.tracker,
    activeJobs: runningJobs.active,
    visible: toolCategory === "video",
    appSettingsState,
    toolState,
  });

  const transcription = useTranscription({
    media: toolCategory === "audio" ? "audio" : "video",
    outputName: toolCategory === "audio" ? audioTools.outputName : videoController.videoForm.outputName,
    preferredDevice: backendDevice(deviceOrder, deviceRows, "cuda", true) === "-1" ? "cpu" : "cuda",
    enabled: (toolCategory === "audio" && audioTools.action === "transcribe") || (toolCategory === "video" && videoController.videoForm.action === "transcribe") || (settingsState.isSettingsOpen && settingsState.settingsTab === "audio"),
    frame: toolCategory === "video" && videoController.videoMedia.metadata ? {
      width: Math.abs(videoController.videoMedia.metadata.rotation ?? 0) % 180 === 90 ? videoController.videoMedia.metadata.height : videoController.videoMedia.metadata.width,
      height: Math.abs(videoController.videoMedia.metadata.rotation ?? 0) % 180 === 90 ? videoController.videoMedia.metadata.width : videoController.videoMedia.metadata.height,
    } : undefined,
    source: toolCategory === "audio" ? audioTools.audioPath : videoController.videoMedia.inputPath,
    duration: toolCategory === "audio" ? audioTools.metadata?.duration ?? 0 : videoController.videoMetrics.duration,
    start: toolCategory === "audio" ? audioTools.trimStart : videoController.videoInteraction.trimStart,
    end: toolCategory === "audio" ? audioTools.trimEnd : videoController.videoInteraction.trimEnd,
    currentTime: toolCategory === "audio" ? audioTools.currentTime : videoController.videoMedia.currentTime,
    seek: toolCategory === "audio" ? audioTools.seekTo : videoController.videoPlayback.seek,
    blocked: toolCategory === "audio" ? audioTools.isLoading : videoController.videoMedia.isLoading,
  }, appendLog, runningJobs.tracker);

  useAppLifecycle({ appendLog, setJobProgress, setJobStep, updateJob: runningJobs.tracker.update });

  const toolManagement = useToolManagement({
    appendLog,
    faceFusionRuntime: videoController.videoForm.faceFusionRuntime,
    models: toolState.models,
    rifeModels: toolState.rifeModels,
    refreshToolState: toolState.refreshToolState,
  });
  const { derivedState, filePickers, modelCompare, videoForm } = videoController;
  const lastNotificationIdRef = useRef(0);
  const { ensureTool } = toolState;
  function openFontSettings() {
    settingsState.setSettingsTab("fonts");
    settingsState.setIsSettingsOpen(true);
  }
  const requiredTools = actionTools(toolCategory, toolCategory === "video" ? videoForm.action : imageTools.imageAction, (videoController.videoMedia.isLoading || Boolean(videoController.videoMedia.metadata)), imageTools.compressorSettings.format);
  const pendingTools = requiredTools.filter(tool => toolState.checks[tool] !== "checked");
  const failedTools = pendingTools.filter(tool => toolState.checks[tool] === "failed");
  const retryToolChecks = failedTools.length ? () => { void toolState.refreshToolState(failedTools); } : undefined;
  const runtimeSettingsKey = JSON.stringify([appSettingsState.savedAppSettings.cudaBinFolder, appSettingsState.savedAppSettings.cudnnBinFolder]);
  const previousRuntimeSettings = useRef(runtimeSettingsKey);
  useEffect(() => {
    if (previousRuntimeSettings.current === runtimeSettingsKey) return;
    previousRuntimeSettings.current = runtimeSettingsKey;
    void toolState.refreshToolState();
  }, [runtimeSettingsKey, toolState.refreshToolState]);

  useEffect(() => {
    const action = toolCategory === "video" ? videoForm.action : imageTools.imageAction;
    for (const tool of actionTools(toolCategory, action, (videoController.videoMedia.isLoading || Boolean(videoController.videoMedia.metadata)), imageTools.compressorSettings.format)) {
      void ensureTool(tool);
    }
  }, [toolCategory, videoForm.action, imageTools.imageAction, videoController.videoMedia.isLoading, videoController.videoMedia.metadata, imageTools.compressorSettings.format, ensureTool]);


  useEffect(() => {
    if (!notification || notification.id === lastNotificationIdRef.current) return;
    lastNotificationIdRef.current = notification.id;
    if (!appSettingsState.savedAppSettings.playNotifications) return;
    const soundUrl = notification.outcome === "failure" ? failSoundUrl : successSoundUrl;

    const audio = new Audio(soundUrl);
    audio.volume = 0.85;
    void audio.play().catch(() => {
      // Browsers can block audio until the user interacts with the app.
    });
  }, [appSettingsState.savedAppSettings.playNotifications, notification]);

  const lastDubNotification = useRef(0);
  useEffect(() => {
    const notification = dubbing.notification;
    if (!notification || notification.id === lastDubNotification.current) return;
    lastDubNotification.current = notification.id;
    if (!appSettingsState.savedAppSettings.playNotifications) return;
    const audio = new Audio(notification.kind === "failure" ? failSoundUrl : successSoundUrl);
    audio.volume = 0.85;
    void audio.play().catch(() => {});
  }, [appSettingsState.savedAppSettings.playNotifications, dubbing.notification]);

  return (
    <RunningJobsContext.Provider value={runningJobs}>
    <HelpProvider showInfoIcons={appSettingsState.appSettings.showInfoIcons}>
      <main className="app-shell">
        <AppHeader
          appVersion={appVersion}
          toolCategory={toolCategory}
          allServicesAvailable={derivedState.allServicesAvailable}
          toolsChecked={["ffmpeg", "ffprobe", "git", "conda", "realesrgan", "rife"].every(key => toolState.checks[key] === "checked")}
          activeActions={{ video: videoForm.action, image: imageTools.imageAction, audio: audioTools.action }}
          onChooseTool={(category, action) => {
            if (category === "video") videoForm.setAction(action);
            if (category === "image") imageTools.setImageAction(action);
            if (category === "audio") audioTools.setAction(action);
            setToolCategory(category);
          }}
          onOpenSettings={() => settingsState.setIsSettingsOpen(true)} />

        {toolCategory === "video" && (
          <VideoWorkspace
            transcription={transcription}
            videoInteraction={videoController.videoInteraction}
            videoMetrics={videoController.videoMetrics}
            videoMedia={videoController.videoMedia}
            videoForm={videoController.videoForm}
            videoTimeline={videoController.videoTimeline}
            videoPlayback={videoController.videoPlayback}
            videoJobs={{ ...videoController.videoJobs, runJob: async () => {
              if (pendingTools.some(tool => tool !== "devices" && tool !== "cudaDevices")) {
                appendLog("Wait for the selected tool check to finish, or retry it if it failed.");
                return;
              }
              await videoController.videoJobs.runJob();
            } }}
            toolState={toolState}
            filePickers={filePickers}
            modelCompare={modelCompare}
            derivedState={derivedState}
            preferredModelDevice={videoController.preferredVulkanDevice}
            log={log}
            onRetryToolChecks={retryToolChecks}
            onOpenFonts={openFontSettings}
            onOpenUpscaleSetup={(engine) => {
              if (engine === "flashvsr" || videoForm.action === "flashvsr_upscale") {
                settingsState.openToolSettings("video", "flashvsr", "FlashVSR");
                return;
              }
              const family = videoForm.action === "rife_interpolate" ? "rife" : "realesrgan";
              const name = family === "rife" ? videoForm.selectedRifeModel : videoForm.selectedModel;
              const selected = installModelCatalog[family].find(model => model.name === name);
              if (selected) settingsState.openToolSettings("video", family, selected.label);
            }}
            onOpenMuseTalkSetup={() => settingsState.openToolSettings("video", "", "MuseTalk")}
            onOpenWanSetup={() => {
              const title = videoForm.action === "wan21_generate" ? "Wan 2.1 · T2V-1.3B" : "Wan 2.2 · TI2V-5B";
              settingsState.openToolSettings("video", "wan", title);
            }}
            jobProgress={jobProgress}
            jobStep={jobStep}
            appendLog={appendLog} />
        )}
        {toolCategory === "image" && (
          <ImageWorkspace
            imageTools={imageTools}
            flux2Check={toolState.checks.flux2}
            flux2Ready={Boolean(toolState.flux2Status?.runtimeReady)}
            onOpenFlux2Setup={() => settingsState.openToolSettings("image", "", "FLUX.2")}
            vosrReady={Boolean(toolState.vosrStatus?.runtimeReady && toolState.vosrStatus.cudaReady)}
            vosrDevices={toolState.vosrStatus?.cudaDevices ?? []}
            vosrMessage={toolState.vosrStatus?.message}
            vosrInstalling={toolManagement.isInstallingVosr}
            onOpenVosrSetup={() => settingsState.openToolSettings("image", "", "VOSR 2.0")}
            aspectRatios={aspectRatios}
            ditherAlgorithms={ditherAlgorithms}
            ditherAlgorithmHelp={ditherAlgorithmHelp(imageTools.ditherSettings.algorithm)}
            devices={toolState.cudaDevices}
            preferredModelDevice={preferredCudaDevice}
            log={log}
            onRetryToolChecks={retryToolChecks}
            jobProgress={jobProgress}
            jobStep={jobStep} />
        )}

        {toolCategory === "audio" && isAudioGeneration(audioAction) && (
          <AudioGenerationWorkspace settingsOpen={settingsState.isSettingsOpen} generation={audioGeneration} preview={generatedAudio} transcription={transcription} log={log}
            onSettings={model => { settingsState.openToolSettings("audio", "", generationVariantTitles[model]); }}
            onWhisperSettings={() => settingsState.openToolSettings("audio", "", "WhisperX")}
            onAudioModelSettings={model => settingsState.openToolSettings("audio", "", model === "bandit" ? "BANDIT" : "DeepFilterNet")} />
        )}
        {toolCategory === "audio" && audioAction === "translate_audio" && (
          <AudioTranslationWorkspace dub={dubbing} transcription={transcription} log={log}
            onSettings={model => settingsState.openToolSettings("audio", "", model)} />
        )}
        {toolCategory === "audio" && audioAction !== "translate_audio" && !isAudioGeneration(audioAction) && (
          <AudioWorkspace
            transcription={transcription}
            audioTools={audioTools}
            modelReady={isAudioModel(audioAction) && Boolean(audioModels.statuses[audioAction]?.installed) && !audioModels.busy}
            onOpenAudioSettings={() => { settingsState.openToolSettings("audio", "", audioAction === "bandit" ? "BANDIT" : "DeepFilterNet"); }}
            onOpenFonts={openFontSettings}
            log={log}
            onRetryToolChecks={retryToolChecks}
            jobProgress={jobProgress}
            jobStep={jobStep} />
        )}

        <ModelCompareDialog key={modelCompare.comparisonRun}
          modelCompare={modelCompare} imageSource={imageSource} />

        <SettingsDialog
          dubbing={dubbing}
          transcription={transcription}
          audioModels={audioModels}
          audioGeneration={audioGeneration}
          settingsState={settingsState}
          appSettingsState={appSettingsState}
          filePickers={filePickers}
          toolManagement={toolManagement}
          derivedState={derivedState}
          toolState={toolState}
          videoForm={videoForm} />
      </main>
    </HelpProvider>
    </RunningJobsContext.Provider>
  );
}

export default App;
