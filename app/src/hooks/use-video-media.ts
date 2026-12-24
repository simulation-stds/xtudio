import { useEffect, useState, type DragEvent, type MutableRefObject, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { fileName, formatTime, localAssetSrc } from "@/lib/media-utils";

export type VideoMetadata = {
  rotation?: number;
  displayAspectRatio?: number | null;
  duration: number;
  fps: number;
  width: number;
  height: number;
  codec: string;
};

export type Thumbnail = {
  time: number;
  data_url?: string;
  dataUrl?: string;
};

type UseVideoMediaArgs = {
  videoRef: RefObject<HTMLVideoElement | null>;
  previewCanPlayLoggedRef: MutableRefObject<boolean>;
  appendLog: (message: string) => void;
  resetJobProgress: () => void;
  setTimelineHoverTime: (value: number | null) => void;
  setIsVideoPlaying: (value: boolean) => void;
  setTrimStart: (value: number) => void;
  setTrimEnd: (value: number) => void;
};

export function useVideoMedia({
  videoRef,
  previewCanPlayLoggedRef,
  appendLog,
  resetJobProgress,
  setTimelineHoverTime,
  setIsVideoPlaying,
  setTrimStart,
  setTrimEnd,
}: UseVideoMediaArgs) {
  const [inputPath, setInputPath] = useState("");
  const [previewSrc, setPreviewSrc] = useState("");
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null);
  const [thumbnails, setThumbnails] = useState<Thumbnail[]>([]);
  const [previewStart, setPreviewStart] = useState(0);
  const [previewEnd, setPreviewEnd] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [waveformSource, setWaveformSource] = useState<{ path: string; duration: number } | null>(null);
  const [waveformUrl, setWaveformUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setWaveformUrl(null);
    if (waveformSource) {
      invoke<string | null>("generate_video_waveform", waveformSource)
        .then((url) => { if (!cancelled) setWaveformUrl(url); })
        .catch((error) => { if (!cancelled) appendLog(`Waveform unavailable: ${String(error)}`); });
    }
    return () => { cancelled = true; };
  }, [waveformSource, appendLog]);

  async function loadVideo(pathOverride?: string) {
    const path = (pathOverride ?? inputPath).trim();
    if (!path) return;

    setInputPath(path);
    setPreviewSrc("");
    setWaveformSource(null);
    setWaveformUrl(null);
    setMetadata(null);
    setIsLoading(true);
    setThumbnails([]);
    setCurrentTime(0);
    setTimelineHoverTime(null);
    setIsVideoPlaying(false);
    resetJobProgress();
    previewCanPlayLoggedRef.current = false;
    appendLog(`Loading ${fileName(path)}`);

    try {
      const info = await invoke<VideoMetadata>("probe_video", { path });
      setMetadata(info);
      setWaveformSource({ path, duration: info.duration });
      setTrimStart(0);
      setTrimEnd(info.duration);
      setPreviewStart(0);
      setPreviewEnd(info.duration);
      appendLog(`Detected ${info.width}x${info.height}, ${info.codec}, ${info.fps.toFixed(3)} fps.`);

      try {
        const url = await invoke<string | null>("video_preview_url", { path });
        setPreviewSrc(url ?? localAssetSrc(path));
      } catch (error) {
        appendLog(`Preview unavailable: ${String(error)}`);
      }

      const thumbs = await invoke<Thumbnail[]>("generate_thumbnails", {
        path,
        duration: info.duration,
        count: 12,
        start: 0,
        end: info.duration,
      });
      setThumbnails(thumbs);
      appendLog(thumbs.length ? `Loaded ${thumbs.length} thumbnails.` : "No thumbnails were available for this file.");
    } catch (error) {
      appendLog(`Load failed: ${String(error)}`);
    } finally {
      setIsLoading(false);
    }
  }

  async function loadPreviewRange(start: number, end: number) {
    const path = inputPath.trim();
    if (!metadata || !path) return;

    const nextStart = Math.max(0, Math.min(start, metadata.duration));
    const nextEnd = Math.max(nextStart, Math.min(end, metadata.duration));
    setIsLoading(true);
    setThumbnails([]);
    appendLog(
      nextStart > 0 || nextEnd < metadata.duration
        ? `Fitting preview to ${formatTime(nextStart)} - ${formatTime(nextEnd)}.`
        : "Restoring full preview.",
    );

    try {
      const thumbs = await invoke<Thumbnail[]>("generate_thumbnails", {
        path,
        duration: metadata.duration,
        count: 12,
        start: nextStart,
        end: nextEnd,
      });
      setPreviewStart(nextStart);
      setPreviewEnd(nextEnd);
      setThumbnails(thumbs);
      appendLog(thumbs.length ? `Loaded ${thumbs.length} preview thumbnails.` : "No thumbnails were available for this range.");
      setCurrentTime(nextStart);
      if (videoRef.current) {
        videoRef.current.currentTime = nextStart;
      }
    } catch (error) {
      appendLog(`Preview fit failed: ${String(error)}`);
    } finally {
      setIsLoading(false);
    }
  }

  async function chooseInputVideo() {
    const selected = await openDialog({
      multiple: false,
      directory: false,
      filters: [
        {
          name: "Video",
          extensions: ["mp4", "mov", "mkv", "webm", "avi", "m4v"],
        },
      ],
    });

    if (typeof selected === "string") {
      await loadVideo(selected);
    }
  }

  async function handleDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    const file = event.dataTransfer.files[0] as (File & { path?: string }) | undefined;
    if (!file) return;

    if (file.path) {
      await loadDroppedVideo([file.path]);
    } else {
      appendLog("Dropped file path was not available. Use Browse Video instead.");
    }
  }

  async function loadDroppedVideo(paths: string[]) {
    if (isLoading) return;
    const path = paths.find((candidate) => /\.(mp4|mov|mkv|webm|avi|m4v)$/i.test(candidate));
    if (!path) {
      appendLog("Dropped file is not a supported video file.");
      return;
    }
    await loadVideo(path);
  }

  return {
    inputPath,
    previewSrc,
    metadata,
    thumbnails,
    waveformUrl,
    previewStart,
    previewEnd,
    currentTime,
    isLoading,
    setInputPath,
    setPreviewStart,
    setPreviewEnd,
    setCurrentTime,
    setIsLoading,
    loadVideo,
    loadPreviewRange,
    chooseInputVideo,
    handleDrop,
    loadDroppedVideo,
  };
}
