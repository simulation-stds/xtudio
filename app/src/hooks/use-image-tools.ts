import { outputFileName } from "@/lib/output-filename";
import type { JobTracker, RunningJob } from "@/hooks/use-running-jobs";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import type { GenerativeReferenceItem } from "@/components/generative-controls";
import { useDitherActions } from "@/hooks/use-dither-actions";
import { useImageFileInput } from "@/hooks/use-image-file-input";
import { useDitherRenderEffect, usePaletteExtractionEffect, type AnimatedImageFrame } from "@/hooks/use-image-render-effects";
import { usePaletteActions } from "@/hooks/use-palette-actions";
import { defaultDitherSettings, defaultImageCompressorSettings, defaultPaletteSettings, type DitherSettings, type ImageCompressorSettings, type PaletteResult, type PaletteSettings, type ToolCategory } from "@/lib/app-options";
import type { DitherViewport } from "@/lib/dither";
import { computeGenerativeHeight } from "@/lib/generative-sizing";
import { appendTailLog } from "@/lib/job-log";
import { fileName, localAssetSrc } from "@/lib/media-utils";
import { defaultModelDevice, resolveModelDevice } from "@/lib/model-devices";
import type { DetectedSkinMask, SkinCrop, SkinDetectionMode, SkinStroke } from "@/lib/skin-mask";
import { encodeSkinBlend, encodeVosrBlend, loadSkinBlendImages, loadVosrBlendSource } from "@/lib/vosr-blend";

type JobResult = {
  outputPath: string;
  log: string;
};

type ImageCompressResult = JobResult & {
  inputSizeLabel: string;
  outputSizeLabel: string;
  savedLabel: string;
};

export type CompressorSizeSummary = {
  before: string;
  after: string;
  saved: string;
};

type SkinDraft = {
  error?: string;
  outputName?: string;
  savedPath?: string;
  strength: number;
  editing: boolean;
  strokes: SkinStroke[];
  mask: DetectedSkinMask | null;
  crop: SkinCrop | null;
  coverage: number;
};

function emptySkinDraft(): SkinDraft {
  return { strength: 70, editing: false, strokes: [], mask: null, crop: null, coverage: 50 };
}

type GifFrameSet = {
  width: number;
  height: number;
  totalDurationMs: number;
  frames: AnimatedImageFrame[];
  log: string;
};

type UseImageToolsArgs = {
  toolCategory: ToolCategory;
  preferredModelDevice: string;
  preferredCudaDevice: string;
  appendLog: (message: string) => void;
  resetJobProgress: () => void;
  jobs: JobTracker;
  activeJobs: RunningJob[];
};

export const FLUX2_MAX_REFERENCES = 4;

export function useImageTools({ toolCategory, preferredModelDevice, preferredCudaDevice, appendLog, resetJobProgress, jobs, activeJobs }: UseImageToolsArgs) {
  const ditherCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const ditherSourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const paletteCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const paletteSourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [imageAction, setImageAction] = useState("dither");
  const [ditherAspectRatio, setDitherAspectRatio] = useState("original");
  const [imageMeta, setImageMeta] = useState("");
  const [imageOutputName, setImageOutputName] = useState("");
  const [ditherComparePreview, setDitherComparePreview] = useState(false);
  const [compressorSettings, setCompressorSettings] = useState<ImageCompressorSettings>(defaultImageCompressorSettings);
  const [compressorStatus, setCompressorStatus] = useState("Choose an image to compress.");
  const [compressorPreview, setCompressorPreview] = useState<{
    key: string;
    outputPath: string;
    sizes: CompressorSizeSummary;
    savedPath?: string;
  } | null>(null);
  const [isRunningCompressor, setIsRunningCompressor] = useState(false);
  const compressorPreviewRequestRef = useRef(0);
  const [ditherSettings, setDitherSettings] = useState<DitherSettings>(defaultDitherSettings);
  const [ditherViewport, setDitherViewport] = useState<DitherViewport>({ zoom: 1, panX: 0, panY: 0 });
  const [gifFrames, setGifFrames] = useState<AnimatedImageFrame[]>([]);
  const [ditherGifFrames, setDitherGifFrames] = useState<AnimatedImageFrame[]>([]);
  const [ditherStatus, setDitherStatus] = useState("Choose an image to render.");
  const [isDitherReady, setIsDitherReady] = useState(false);
  const [paletteSettings, setPaletteSettings] = useState<PaletteSettings>(defaultPaletteSettings);
  const [paletteResult, setPaletteResult] = useState<PaletteResult | null>(null);
  const [paletteStatus, setPaletteStatus] = useState("Choose an image to extract colors.");
  const [vosrUpscale, setVosrUpscale] = useState("2");
  const [vosrTileSize, setVosrTileSize] = useState("512");
  const [vosrBackend, setVosrBackend] = useState("auto");
  const [vosrColorCorrection, setVosrColorCorrection] = useState("wavelet");
  const [vosrTileOverlap, setVosrTileOverlap] = useState("64");
  const [vosrVaeTileSize, setVosrVaeTileSize] = useState("1024");
  const [vosrVaeTileOverlap, setVosrVaeTileOverlap] = useState("128");
  const [vosrSeed, setVosrSeed] = useState("42");
  const [vosrDevice, setVosrDevice] = useState("");
  const [vosrStatus, setVosrStatus] = useState("Choose a photo to upscale with VOSR 2.0.");
  const [vosrOutcome, setVosrOutcome] = useState<{ kind: "failed" | "cancelled" } | { kind: "saved"; path: string } | null>(null);
  const [vosrResult, setVosrResult] = useState<{ path: string; blendSource: string; detailPath?: string } | null>(null);
  const vosrOutputPath = vosrResult?.path ?? "";
  const vosrBlendSource = vosrResult?.blendSource ?? "";
  const vosrDetailPath = vosrResult?.detailPath ?? "";
  const [vosrCompareDetail, setVosrCompareDetail] = useState(false);
  const [vosrJob, setVosrJob] = useState<"upscale" | "enhance" | "detect" | null>(null);
  const isRunningVosr = vosrJob === "upscale";
  const isEnhancingVosr = vosrJob === "enhance";
  const isDetectingSkin = vosrJob === "detect";
  const vosrRunningRef = useRef(false);
  const vosrResultRevision = useRef(0);
  const [vosrStrength, setVosrStrength] = useState(100);
  const [photoSkinDraft, setPhotoSkinDraft] = useState(emptySkinDraft);
  const [vosrSkinDraft, setVosrSkinDraft] = useState(emptySkinDraft);
  const [skinPhotoResult, setSkinPhotoResult] = useState("");
  const [skinStatus, setSkinStatus] = useState("");
  const [skinDetectionMode, setSkinDetectionMode] = useState<SkinDetectionMode>("fast");
  const standaloneSkin = imageAction === "skin-enhance";
  const [skinDraft, setSkinDraft] = standaloneSkin
    ? [photoSkinDraft, setPhotoSkinDraft]
    : [vosrSkinDraft, setVosrSkinDraft];
  const { strength: skinStrength, editing: skinMaskEditing, strokes: skinStrokes,
    mask: detectedSkinMask, crop: skinCrop, coverage: skinMaskCoverage, error: skinError } = skinDraft;
  const skinSavedPath = skinDraft.savedPath ?? "";
  const skinOutputName = standaloneSkin ? imageOutputName
    : skinDraft.outputName ?? `${fileName(vosrOutputPath).replace(/\.png$/i, "").replace(/_vosr$/i, "") || "source"}_skin-enhanced.png`;

  function updateSkinDraft(patch: Partial<SkinDraft>) {
    setSkinDraft(previous => ({ ...previous, ...patch }));
  }

  const setSkinStrength = (strength: number) => updateSkinDraft({ strength });
  const setSkinMaskEditing = (editing: boolean) => updateSkinDraft({ editing });
  const setSkinStrokes = (strokes: SkinStroke[]) => updateSkinDraft({ strokes });
  const setDetectedSkinMask = (mask: DetectedSkinMask | null) => updateSkinDraft({ mask });
  const setSkinCrop = (crop: SkinCrop | null) => updateSkinDraft({ crop });
  const setSkinMaskCoverage = (coverage: number) => updateSkinDraft({ coverage });
  const setSkinError = (error: string) => updateSkinDraft({ error });
  const setSkinOutputName = standaloneSkin ? setImageOutputName : (outputName: string) => updateSkinDraft({ outputName });
  const [isSavingVosrBlend, setIsSavingVosrBlend] = useState(false);
  const [flux2Prompt, setFlux2Prompt] = useState("");
  const [flux2AspectRatio, setFlux2AspectRatio] = useState("1:1");
  const [flux2Width, setFlux2Width] = useState("1024");
  const [flux2Height, setFlux2Height] = useState("1024");
  const [flux2Steps, setFlux2Steps] = useState(4);
  const [flux2Guidance, setFlux2Guidance] = useState(1);
  const [flux2Seed, setFlux2Seed] = useState("");
  const [flux2Device, setFlux2Device] = useState(defaultModelDevice(preferredModelDevice));
  const [flux2CpuOffload, setFlux2CpuOffload] = useState(true);
  const [flux2References, setFlux2References] = useState<GenerativeReferenceItem[]>([]);
  const [flux2Status, setFlux2Status] = useState("");
  const [flux2Result, setFlux2Result] = useState<{ path: string; prompt: string; references: string[] } | null>(null);
  const [flux2Failure, setFlux2Failure] = useState<{ cancelled: boolean; message: string } | null>(null);
  const [isRunningFlux2, setIsRunningFlux2] = useState(false);
  const flux2InFlight = useRef(false);

  const {
    imagePath,
    imageSrc,
    imageObjectUrl,
    imageName,
    imageFileName,
    imageDimensions,
    isAnimatedGif,
    chooseInputImage,
    loadDroppedImage,
    handleImageDrop,
  } = useImageFileInput({
    appendLog,
    resetJobProgress,
    onImageLoaded: (loadedLabel) => {
      compressorPreviewRequestRef.current++;
      setIsRunningCompressor(false);
      vosrResultRevision.current++;
      setVosrResult(null);
      setVosrCompareDetail(false);
      setPhotoSkinDraft({ ...emptySkinDraft(), editing: true });
      setVosrSkinDraft(emptySkinDraft());
      setSkinPhotoResult("");
      setSkinStatus("");
      setVosrStrength(100);
      setVosrStatus("Choose a photo to upscale with VOSR 2.0.");
      setVosrOutcome(null);
      setDitherStatus(`Loaded ${loadedLabel}`);
      setPaletteStatus(`Loaded ${loadedLabel}`);
      setCompressorStatus(`Loaded ${loadedLabel}`);
      setFlux2Status("");
      setCompressorPreview(null);
      appendLog(`Image ready: ${loadedLabel}`);
    },
  });

  const { compareOriginal: compareCompressor, ...encodingSettings } = compressorSettings;
  const compressorKey = JSON.stringify([imagePath, encodingSettings]);
  const activeCompressorPreview = compressorPreview?.key === compressorKey ? compressorPreview : null;
  const compressorOutputPath = activeCompressorPreview?.outputPath ?? "";
  const compressorSavedPath = activeCompressorPreview?.savedPath ?? "";
  const compressorSizeSummary = activeCompressorPreview?.sizes ?? null;

  const skinInputPath = standaloneSkin ? imagePath : vosrResult?.path ?? "";
  const skinInputSrc = standaloneSkin ? imageSrc : localAssetSrc(skinInputPath);
  const skinInputReady = Boolean(skinInputPath && skinInputSrc &&
    (!standaloneSkin || /\.(?:png|jpe?g|webp|bmp|avif|apng)$/i.test(skinInputPath)));
  const setSkinJobStatus = standaloneSkin ? setSkinStatus : setVosrStatus;

  useDitherRenderEffect({
    imageSrc,
    isAnimatedGif,
    animatedGifFrames: gifFrames,
    toolCategory,
    imageAction,
    ditherSettings,
    ditherCanvasRef,
    ditherSourceCanvasRef,
    ditherViewport,
    setDitherGifFrames,
    setImageMeta,
    setDitherStatus,
    setIsDitherReady,
    appendLog,
  });

  usePaletteExtractionEffect({
    imageSrc,
    toolCategory,
    imageAction,
    paletteSettings,
    paletteCanvasRef,
    paletteSourceCanvasRef,
    setImageMeta,
    setPaletteResult,
    setPaletteStatus,
    appendLog,
  });

  useEffect(() => {
    setDitherViewport({ zoom: 1, panX: 0, panY: 0 });
  }, [ditherSettings.fitMode, imageAction, imageSrc]);

  useEffect(() => {
    setGifFrames([]);
    setDitherGifFrames([]);
    if (!isAnimatedGif) return;
    if (!imagePath) {
      setDitherStatus("GIF drag/drop needs a local file path. Use Browse Image for animated GIFs.");
      appendLog("GIF: drag/drop did not provide a local file path.");
      return;
    }
    let cancelled = false;
    setIsDitherReady(false);
    setDitherStatus("Decoding GIF frames.");
    appendLog("GIF: decoding frames...");
    invoke<GifFrameSet>("extract_gif_frames", { inputPath: imagePath })
      .then((result) => {
        if (cancelled) return;
        setGifFrames(result.frames);
        setImageMeta(`${result.frames.length} GIF frames | ${(result.totalDurationMs / 1000).toFixed(2)}s | ${result.width}x${result.height}`);
        setDitherStatus("GIF frames ready.");
        appendLog(result.log);
      })
      .catch((error) => {
        if (cancelled) return;
        const message = `GIF decode failed: ${String(error)}`;
        setDitherStatus(message);
        appendLog(message);
      });
    return () => {
      cancelled = true;
    };
  }, [appendLog, imagePath, isAnimatedGif, setImageMeta]);

  useEffect(() => {
    if (ditherAspectRatio !== "original" || !imageDimensions?.width || !imageDimensions.height) {
      return;
    }
    const ratio = imageDimensions.width / imageDimensions.height;
    setDitherSettings((current) => ({
      ...current,
      outputHeight: Math.max(8, Math.round(current.outputWidth / ratio)),
    }));
  }, [ditherAspectRatio, imageDimensions]);

  useEffect(() => {
    setFlux2Device(defaultModelDevice(preferredModelDevice));
  }, [preferredModelDevice]);

  useEffect(() => {
    if (imageAction === "skin-enhance") {
      setImageOutputName(`${imageName || "source"}_skin-enhanced.png`);
      return;
    }
    if (!imageName) {
      setImageOutputName("");
      return;
    }
    setImageOutputName(`${imageName}_${imageAction}`);
  }, [imageAction, imageName]);

  useEffect(() => {
    if (imageAction === "flux2" && !imageName) {
      setImageOutputName("flux2_generate");
    }
  }, [imageAction, imageName]);

  useEffect(() => {
    setFlux2Height(String(computeGenerativeHeight(flux2Width, flux2AspectRatio)));
  }, [flux2AspectRatio, flux2Width]);

  useEffect(() => {
    compressorPreviewRequestRef.current++;
    setCompressorPreview(null);
    setIsRunningCompressor(false);
    setCompressorStatus(imagePath ? "Ready to compress." : "Choose an image from disk before compressing.");
  }, [compressorKey, imagePath]);

  const {
    updateDitherSettings,
    updateDitherWidth,
    updateDitherHeight,
    updateDitherAspectRatio,
    downloadDitherPng,
  } = useDitherActions({
    ditherAspectRatio,
    ditherSettings,
    ditherCanvasRef,
    ditherGifFrames,
    isAnimatedGif,
    imageDimensions,
    imageName,
    imagePath,
    jobs,
    outputName: imageOutputName,
    isDitherReady,
    appendLog,
    setDitherAspectRatio,
    setDitherSettings,
    setDitherStatus,
  });

  const {
    updatePaletteSettings,
    copyPaletteCss,
    downloadPaletteCss,
    downloadPaletteSheet,
  } = usePaletteActions({
    paletteResult,
    paletteCanvasRef,
    imageName,
    outputName: imageOutputName,
    appendLog,
    setPaletteSettings,
    setPaletteStatus,
  });

  async function runVosr() {
    if (vosrRunningRef.current || isSavingVosrBlend) return;
    if (!imagePath || isAnimatedGif) {
      setVosrStatus("Choose a still image from disk before running VOSR.");
      return;
    }
    const seed = Number(vosrSeed);
    if (!/^\d+$/.test(vosrSeed) || !Number.isInteger(seed) || seed > 4294967295) {
      setVosrStatus("Enter a whole-number seed between 0 and 4294967295.");
      setVosrOutcome({ kind: "failed" });
      return;
    }
    const id = jobs.begin({
      category: "image", action: "vosr", source: imagePath, label: "Upscale an image",
      sourceLabel: fileName(imagePath),
    });
    if (!id) return;
    const revision = ++vosrResultRevision.current;
    vosrRunningRef.current = true;
    setVosrJob("upscale");
    setVosrOutcome(null);
    setVosrResult(null);
    setVosrCompareDetail(false);
    setVosrSkinDraft(emptySkinDraft());
    setVosrStatus("VOSR 2.0 is upscaling the image.");
    resetJobProgress();
    appendLog("Starting VOSR 2.0 upscale...");
    try {
      const result = await invoke<JobResult>("run_vosr_image_job", {
        jobId: id, options: {
        inputPath: imagePath, outputName: outputFileName(imageOutputName, ".png"),
        upscale: Number(vosrUpscale), tileSize: Number(vosrTileSize), seed,
        device: vosrDevice, backend: vosrBackend, colorCorrection: vosrColorCorrection,
        tileOverlap: Number(vosrTileOverlap), vaeTileSize: Number(vosrVaeTileSize),
        vaeTileOverlap: Number(vosrVaeTileOverlap),
      }});
      appendTailLog(appendLog, result.log);
      if (revision === vosrResultRevision.current) {
        setVosrResult({ path: result.outputPath, blendSource: imageSrc });
        setVosrStrength(100);
        setVosrStatus(`Saved: ${result.outputPath}`);
        setVosrOutcome({ kind: "saved", path: result.outputPath });
      }
      appendLog(`VOSR complete: ${result.outputPath}`);
    } catch (error) {
      const message = String(error);
      const cancelled = /\bcancell?ed\b/i.test(message);
      if (revision === vosrResultRevision.current) {
        setVosrStatus(message);
        setVosrOutcome({ kind: cancelled ? "cancelled" : "failed" });
      }
      appendLog(cancelled ? "VOSR cancelled." : `VOSR failed: ${message}`);
    } finally {
      jobs.finish(id);
      vosrRunningRef.current = false;
      setVosrJob(null);
    }
  }

  async function openVosrResult() {
    if (vosrRunningRef.current || isSavingVosrBlend) return;
    const revision = ++vosrResultRevision.current;
    try {
      const path = await openDialog({
        multiple: false,
        directory: false,
        filters: [{ name: "VOSR result", extensions: ["png"] }],
      });
      if (typeof path !== "string" || revision !== vosrResultRevision.current) return;
      const blendSource = await loadVosrBlendSource(isAnimatedGif ? "" : imageSrc, localAssetSrc(path));
      if (revision !== vosrResultRevision.current) return;
      setVosrResult({ path, blendSource });
      setVosrCompareDetail(false);
      setVosrSkinDraft(emptySkinDraft());
      setVosrStrength(100);
      setVosrStatus(`Opened: ${path}`);
      setVosrOutcome(null);
    } catch (error) {
      if (revision === vosrResultRevision.current) setVosrStatus(String(error));
    }
  }

  async function openSkinResult() {
    if (!vosrResult || vosrRunningRef.current || isSavingVosrBlend) return;
    const revision = ++vosrResultRevision.current;
    try {
      const path = await openDialog({
        multiple: false,
        directory: false,
        filters: [{ name: "Skin Enhance result", extensions: ["png"] }],
      });
      if (typeof path !== "string" || revision !== vosrResultRevision.current) return;
      await loadSkinBlendImages(localAssetSrc(vosrResult.path), localAssetSrc(path));
      if (revision !== vosrResultRevision.current) return;
      setVosrResult({ ...vosrResult, detailPath: path });
      updateSkinDraft({ strength: 100, editing: false, savedPath: "", error: "" });
      setVosrCompareDetail(true);
      setVosrStatus(`Opened Skin Enhance result: ${path}`);
    } catch (error) {
      if (revision === vosrResultRevision.current) setVosrStatus(String(error));
    }
  }

  async function saveVosrBlend(kind: "vosr" | "skin") {
    if (isSavingVosrBlend || vosrRunningRef.current) return;
    const detail = kind === "skin";
    const baseSrc = detail ? skinInputSrc : vosrBlendSource;
    const resultPath = detail ? (standaloneSkin ? skinPhotoResult : vosrDetailPath) : vosrOutputPath;
    if (!baseSrc || !resultPath) return;
    const revision = vosrResultRevision.current;
    const strength = detail ? skinStrength : vosrStrength;
    const model = detail ? "Skin Enhance" : "VOSR";
    const encode = detail ? encodeSkinBlend : encodeVosrBlend;
    const outputName = detail
      ? `${skinOutputName.trim().replace(/\.[^./\\]+$/, "") || "skin-enhanced"}.png`
      : `${fileName(resultPath).replace(/\.png$/i, "")}_blend-${strength}.png`;
    setIsSavingVosrBlend(true);
    if (detail) setSkinError("");
    try {
      const dataUrl = await encode(baseSrc, localAssetSrc(resultPath), strength);
      const result = await invoke<JobResult>("save_data_url_to_downloads", {
        outputName, dataUrl, tool: detail ? "skin-enhance" : "upscale",
      });
      if (revision === vosrResultRevision.current) {
        if (detail) updateSkinDraft({ savedPath: result.outputPath });
        else {
          setVosrStatus(`Saved ${strength}% ${model} blend: ${result.outputPath}`);
          setVosrOutcome({ kind: "saved", path: result.outputPath });
        }
      }
      appendLog(`Saved ${model} blend (${strength}%): ${result.outputPath}`);
    } catch (error) {
      const message = `Could not save ${model} blend: ${String(error)}`;
      if (revision === vosrResultRevision.current) {
        if (detail) setSkinError(message);
        else setVosrStatus(message);
      }
      appendLog(message);
    } finally {
      setIsSavingVosrBlend(false);
    }
  }

  function clearSkinMask() {
    setDetectedSkinMask(null);
    setSkinStrokes([]);
  }

  async function detectSkinMask() {
    if (!skinInputReady || vosrRunningRef.current || isSavingVosrBlend) return;
    const id = jobs.begin({
      category: "image", action: "detect-skin", source: skinInputPath, label: "Detect skin",
      sourceLabel: fileName(skinInputPath),
    });
    if (!id) return;
    const revision = ++vosrResultRevision.current;
    vosrRunningRef.current = true;
    setVosrJob("detect");
    setSkinJobStatus("Detecting skin with Stars Speck on CPU.");
    setSkinError("");
    resetJobProgress();
    try {
      const mask = await invoke<DetectedSkinMask>("detect_skin_mask", {
        jobId: id,
        inputPath: skinInputPath,
        mode: skinDetectionMode,
        crop: skinCrop,
      });
      if (revision === vosrResultRevision.current) {
        setDetectedSkinMask(mask);
        setSkinJobStatus("Skin detected. Refine the selection with the brush or eraser.");
      }
      appendLog("Skin mask ready.");
    } catch (error) {
      const message = String(error);
      if (revision === vosrResultRevision.current) {
        setSkinError(message);
        if (!standaloneSkin) setVosrStatus(message);
      }
      appendLog(`Skin detection failed: ${message}`);
    } finally {
      jobs.finish(id);
      vosrRunningRef.current = false;
      setVosrJob(null);
    }
  }

  async function enhanceVosrSkin() {
    if (!skinInputReady || vosrRunningRef.current || isSavingVosrBlend) return;
    if (!detectedSkinMask && !skinStrokes.some(stroke => !stroke.erase)) return;
    const id = jobs.begin({
      category: "image", action: "skin-enhance", source: skinInputPath, label: "Skin Enhance",
      sourceLabel: fileName(skinInputPath),
    });
    if (!id) return;
    const revision = ++vosrResultRevision.current;
    vosrRunningRef.current = true;
    setVosrJob("enhance");
    setSkinJobStatus("Enhancing skin texture.");
    setSkinError("");
    resetJobProgress();
    appendLog(`Skin Enhance: ${skinInputPath}`);
    try {
      const result = await invoke<JobResult>("run_skin_enhance", {
        jobId: id,
        inputPath: skinInputPath,
        previewOnly: true,
        useVosrRuntime: !standaloneSkin,
        device: standaloneSkin ? "" : vosrDevice,
        strokes: skinStrokes,
        autoMask: detectedSkinMask?.dataUrl ?? null,
        maskBounds: detectedSkinMask?.bounds ?? null,
        maskCoverage: skinMaskCoverage,
      });
      appendTailLog(appendLog, result.log);
      if (revision === vosrResultRevision.current) {
        if (standaloneSkin) {
          setSkinPhotoResult(result.outputPath);
        } else if (vosrResult) {
          setVosrResult({ ...vosrResult, detailPath: result.outputPath });
          setVosrCompareDetail(true);
        }
        updateSkinDraft({ strength: 50, editing: false, savedPath: "" });
        setSkinJobStatus("Preview ready");
      }
      appendLog(`Skin Enhance complete: ${result.outputPath}`);
    } catch (error) {
      const message = String(error);
      if (revision === vosrResultRevision.current) {
        setSkinError(message);
        if (!standaloneSkin) setVosrStatus(message);
      }
      appendLog(`Skin Enhance failed: ${message}`);
    } finally {
      jobs.finish(id);
      vosrRunningRef.current = false;
      setVosrJob(null);
    }
  }

  const vosrActivity = activeJobs.find(job => job.category === "image" &&
    (job.action === "vosr" || job.action === "skin-enhance" || job.action === "detect-skin"));
  function cancelVosr() {
    return vosrActivity ? jobs.cancel(vosrActivity.id) : Promise.resolve();
  }

  async function runFlux2() {
    if (flux2InFlight.current) return;
    if (!flux2Prompt.trim()) {
      setFlux2Status("Enter a prompt before running Flux.2.");
      appendLog("Flux.2 needs a prompt.");
      return;
    }
    const id = jobs.begin({
      category: "image", action: "flux2", source: flux2References[0]?.path ?? "", label: "FLUX.2",
      sourceLabel: flux2References.map(reference => reference.name).join(", ") || "Text prompt",
    });
    if (!id) return;
    flux2InFlight.current = true;
    setIsRunningFlux2(true);
    setFlux2Result(null);
    setFlux2Failure(null);
    setFlux2Status("Flux.2 is running.");
    resetJobProgress();
    appendLog("Starting Flux.2 generation...");
    try {
      const result = await invoke<JobResult>("run_flux2_image_job", {
        jobId: id,
        options: {
          prompt: flux2Prompt,
          outputName: outputFileName(imageOutputName || "flux2_generate", ".png"),
          width: Number(flux2Width),
          height: Number(flux2Height),
          steps: flux2Steps,
          guidance: flux2Guidance,
          seed: flux2Seed,
          referencePaths: flux2References.map((reference) => reference.path),
          device: resolveModelDevice(flux2Device, preferredCudaDevice),
          cpuOffload: flux2CpuOffload,
        },
      });
      appendTailLog(appendLog, result.log);
      setFlux2Result({ path: result.outputPath, prompt: flux2Prompt, references: flux2References.map(reference => reference.name) });
      setFlux2Status("");
      appendLog(`Flux.2 complete: ${result.outputPath}`);
    } catch (error) {
      const message = String(error).trim();
      setFlux2Failure({ cancelled: /\bcancell?ed\b/i.test(message), message });
      appendLog(`Flux.2 failed: ${message}`);
    } finally {
      jobs.finish(id);
      flux2InFlight.current = false;
      setIsRunningFlux2(false);
    }
  }

  async function addFlux2References() {
    const selected = await openDialog({
      multiple: true,
      directory: false,
      filters: [
        {
          name: "Image",
          extensions: ["png", "jpg", "jpeg", "gif", "bmp", "webp", "avif", "apng"],
        },
      ],
    });
    const paths = Array.isArray(selected) ? selected : typeof selected === "string" ? [selected] : [];
    addFlux2ReferencePaths(paths);
  }

  function handleFlux2ReferenceDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    const files = Array.from(event.dataTransfer.files) as Array<File & { path?: string }>;
    if (!files.length) return;

    const imageFiles = files.filter((file) => file.type.startsWith("image/") || /\.(png|jpe?g|gif|bmp|webp|avif|apng)$/i.test(file.name));
    if (!imageFiles.length) {
      setFlux2Status("Dropped files are not images.");
      appendLog("Flux.2 references need image files.");
      return;
    }

    const paths = imageFiles.map((file) => file.path || "").filter(Boolean);
    if (!paths.length) {
      setFlux2Status("Drop needs local image files. Use Browse image(s) if needed.");
      appendLog("Flux.2 reference drop did not provide local file paths.");
      return;
    }

    addFlux2ReferencePaths(paths);
  }

  function useCurrentImageAsFlux2Reference() {
    if (!imagePath) {
      setFlux2Status("Choose a local image before using it as a reference.");
      appendLog("Flux.2 reference needs a local image path.");
      return;
    }
    addFlux2ReferencePaths([imagePath]);
  }

  function addFlux2ReferencePaths(paths: string[]) {
    if (!paths.length) return;

    const existing = new Set(flux2References.map((reference) => normalizeReferencePath(reference.path)));
    const nextReferences: GenerativeReferenceItem[] = [];
    for (const path of paths) {
      const trimmed = path.trim();
      if (!trimmed) continue;
      const normalized = normalizeReferencePath(trimmed);
      if (existing.has(normalized)) continue;
      existing.add(normalized);
      nextReferences.push({
        id: `${Date.now()}_${nextReferences.length}_${Math.random().toString(36).slice(2)}`,
        path: trimmed,
        name: fileName(trimmed),
        src: localAssetSrc(trimmed),
      });
    }

    if (!nextReferences.length) {
      setFlux2Status("Reference image is already added.");
      appendLog("Flux.2 reference already added.");
      return;
    }

    const availableSlots = Math.max(0, FLUX2_MAX_REFERENCES - flux2References.length);
    if (!availableSlots) {
      setFlux2Status(`Flux.2 supports up to ${FLUX2_MAX_REFERENCES} reference images.`);
      appendLog(`Flux.2 reference limit reached: ${FLUX2_MAX_REFERENCES}.`);
      return;
    }

    const accepted = nextReferences.slice(0, availableSlots);
    setFlux2References([...flux2References, ...accepted]);
    setFlux2Status(`${accepted.length} reference image${accepted.length === 1 ? "" : "s"} added.`);
    appendLog(`Flux.2 references added: ${accepted.map((reference) => reference.name).join(", ")}`);
    if (nextReferences.length > availableSlots) {
      setFlux2Status(`Flux.2 kept the first ${FLUX2_MAX_REFERENCES} reference images.`);
      appendLog(`Flux.2 supports up to ${FLUX2_MAX_REFERENCES} references; extra images were skipped.`);
    }
  }

  function removeFlux2Reference(id: string) {
    setFlux2References((current) => current.filter((reference) => reference.id !== id));
    setFlux2Status("Reference image removed.");
  }

  function clearFlux2References() {
    setFlux2References([]);
    setFlux2Status("Reference images cleared.");
  }

  const fluxActivity = activeJobs.find(job => job.category === "image" && job.action === "flux2");
  function cancelFlux2() {
    return fluxActivity ? jobs.cancel(fluxActivity.id) : Promise.resolve();
  }

  function updateCompressorSettings(patch: Partial<ImageCompressorSettings>) {
    setCompressorSettings((current) => {
      const next = { ...current, ...patch };
      if (patch.format && patch.format !== "webp" && patch.format !== "avif") {
        next.lossless = false;
      }
      if (patch.paletteColors !== undefined) {
        next.paletteColors = Math.max(2, Math.min(256, Math.round(Number(patch.paletteColors) || 128)));
      }
      return next;
    });
  }

  useEffect(() => {
    if (!isAnimatedGif || imageAction !== "compress") return;
    if (compressorSettings.format === "gif" || compressorSettings.format === "webp" || compressorSettings.format === "apng") {
      return;
    }
    updateCompressorSettings({ format: "gif" });
  }, [compressorSettings.format, imageAction, isAnimatedGif]);

  async function runCompressorPreview(mode: "manual" | "live") {
    if (!imagePath) {
      setCompressorStatus("Choose an image from disk before compressing.");
      if (mode === "manual") {
        appendLog("Image compressor needs a local image file path.");
      }
      return;
    }
    const jobId = mode === "manual" ? jobs.begin({
      category: "image", action: "compress", source: imagePath,
      sourceLabel: imageFileName || fileName(imagePath), label: "Preview compression",
    }) : crypto.randomUUID();
    if (!jobId) return;
    const requestId = compressorPreviewRequestRef.current + 1;
    compressorPreviewRequestRef.current = requestId;
    setIsRunningCompressor(true);
    if (mode === "manual" || !compareCompressor) {
      setCompressorPreview(null);
    }
    setCompressorStatus(mode === "live" ? "Building live compressor preview." : "Compressing image.");
    if (mode === "manual") {
      resetJobProgress();
      appendLog("Starting image compressor...");
    }
    try {
      const result = await invoke<ImageCompressResult>("run_image_compress_job", {
        jobId,
        options: {
          inputPath: imagePath,
          outputName: outputFileName(imageOutputName, `.${encodingSettings.format}`),
          ...encodingSettings,
          previewOnly: true,
        },
      });
      if (requestId !== compressorPreviewRequestRef.current) return;
      if (mode === "manual") {
        appendTailLog(appendLog, result.log);
      }
      setCompressorPreview({
        key: compressorKey,
        outputPath: result.outputPath,
        sizes: {
          before: result.inputSizeLabel,
          after: result.outputSizeLabel,
          saved: result.savedLabel,
        },
      });
      setCompressorStatus(`Compressor preview: ${result.outputPath}`);
      if (mode === "manual") {
        appendLog(`Image compressor preview ready: ${result.outputPath}`);
      }
    } catch (error) {
      if (requestId !== compressorPreviewRequestRef.current) return;
      const message = String(error).trim();
      setCompressorStatus(`Compressor failed: ${message}`);
      appendLog(`Image compressor failed: ${message}`);
    } finally {
      if (mode === "manual") jobs.finish(jobId);
      if (requestId === compressorPreviewRequestRef.current) {
        setIsRunningCompressor(false);
      }
    }
  }

  function previewCompressor() {
    void runCompressorPreview("manual");
  }

  useEffect(() => {
    if (imageAction !== "compress" || !imagePath || isAnimatedGif) {
      return;
    }
    const timer = window.setTimeout(() => {
      void runCompressorPreview("live");
    }, 500);
    return () => window.clearTimeout(timer);
  }, [imageAction, imagePath, isAnimatedGif, compressorKey]);

  async function saveCompressorPreview() {
    if (!activeCompressorPreview || isRunningCompressor) {
      setCompressorStatus("Generate a compressor preview before saving.");
      appendLog("Image compressor save needs a preview first.");
      return;
    }
    const requestId = ++compressorPreviewRequestRef.current;
    setIsRunningCompressor(true);
    resetJobProgress();
    appendLog("Saving image compressor preview...");
    try {
      const result = await invoke<JobResult>("save_image_compress_preview", {
        options: {
          previewPath: activeCompressorPreview.outputPath,
          outputName: outputFileName(imageOutputName, `.${compressorSettings.format}`),
          format: compressorSettings.format,
        },
      });
      appendLog(result.log);
      appendLog(`Image compressor saved: ${result.outputPath}`);
      if (requestId !== compressorPreviewRequestRef.current) return;
      setCompressorPreview({ ...activeCompressorPreview, savedPath: result.outputPath });
      setCompressorStatus(`Compressor output: ${result.outputPath}`);
    } catch (error) {
      const message = String(error).trim();
      if (requestId === compressorPreviewRequestRef.current) setCompressorStatus(`Compressor save failed: ${message}`);
      appendLog(`Image compressor save failed: ${message}`);
    } finally {
      if (requestId === compressorPreviewRequestRef.current) setIsRunningCompressor(false);
    }
  }

  return {
    ditherCanvasRef,
    ditherSourceCanvasRef,
    paletteCanvasRef,
    paletteSourceCanvasRef,
    imagePath,
    imageSrc,
    imageObjectUrl,
    imageName,
    imageFileName,
    isAnimatedGif,
    imageDimensions,
    imageAction,
    ditherAspectRatio,
    imageMeta,
    imageOutputName,
    ditherComparePreview,
    compressorSettings,
    compressorStatus,
    compressorOutputPath,
    compressorSavedPath,
    compressorSizeSummary,
    isRunningCompressor,
    gifFrames,
    ditherGifFrames,
    ditherSettings,
    ditherViewport,
    ditherStatus,
    isDitherReady,
    paletteSettings,
    paletteResult,
    paletteStatus,
    vosrUpscale, setVosrUpscale, vosrTileSize, setVosrTileSize,
    vosrSeed, setVosrSeed, vosrDevice, setVosrDevice,
    vosrBackend, setVosrBackend, vosrColorCorrection, setVosrColorCorrection,
    vosrTileOverlap, setVosrTileOverlap, vosrVaeTileSize, setVosrVaeTileSize,
    vosrVaeTileOverlap, setVosrVaeTileOverlap,
    vosrStatus, vosrOutcome, vosrOutputPath, isRunningVosr, vosrActivity, fluxActivity, runVosr, cancelVosr,
    vosrStrength, setVosrStrength, openVosrResult, vosrBlendSource, isSavingVosrBlend, saveVosrBlend,
    vosrDetailPath, vosrCompareDetail, setVosrCompareDetail, isEnhancingVosr, enhanceVosrSkin,
    skinStrength, setSkinStrength, openSkinResult,
    skinInputPath, skinInputSrc, skinInputReady, skinPhotoResult, skinSavedPath, skinStatus, skinError,
    skinOutputName, setSkinOutputName,
    skinMaskEditing, setSkinMaskEditing, skinStrokes, setSkinStrokes,
    detectedSkinMask, detectSkinMask, clearSkinMask, isDetectingSkin,
    skinDetectionMode, setSkinDetectionMode, skinCrop, setSkinCrop, skinMaskCoverage, setSkinMaskCoverage,
    flux2Prompt,
    flux2AspectRatio,
    flux2Width,
    flux2Height,
    flux2Steps,
    flux2Guidance,
    flux2Seed,
    flux2Device,
    flux2CpuOffload,
    flux2References,
    flux2Status,
    flux2Result,
    flux2Failure,
    isRunningFlux2,
    setImageAction,
    setImageOutputName,
    setDitherComparePreview,
    updateCompressorSettings,
    setDitherViewport,
    setFlux2Prompt,
    setFlux2AspectRatio,
    setFlux2Width,
    setFlux2Steps,
    setFlux2Guidance,
    setFlux2Seed,
    setFlux2Device,
    setFlux2CpuOffload,
    addFlux2References,
    addFlux2ReferencePaths,
    handleFlux2ReferenceDrop,
    useCurrentImageAsFlux2Reference,
    removeFlux2Reference,
    clearFlux2References,
    chooseInputImage,
    loadDroppedImage,
    handleImageDrop,
    updateDitherSettings,
    updateDitherWidth,
    updateDitherHeight,
    updateDitherAspectRatio,
    downloadDitherPng,
    previewCompressor,
    saveCompressorPreview,
    updatePaletteSettings,
    copyPaletteCss,
    downloadPaletteCss,
    downloadPaletteSheet,
    runFlux2,
    cancelFlux2,
  };
}

function normalizeReferencePath(path: string) {
  return path.trim().replace(/\\/g, "/").toLowerCase();
}
