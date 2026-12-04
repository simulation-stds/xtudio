import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { outputFileName } from "@/lib/output-filename";
import { baseName, outputExtension, outputSuffix, socialExtension } from "@/lib/media-utils";

type ModelWithScale = {
  name: string;
  scale: string;
};

type UseOutputNameArgs = {
  inputPath: string;
  action: string;
  audioFormat: string;
  selectedModel: string;
  models: ModelWithScale[];
  rifeMultiplier: string;
  socialFormat: string;
  setOutputName: Dispatch<SetStateAction<string>>;
};

export function useOutputName({
  inputPath,
  action,
  audioFormat,
  selectedModel,
  models,
  rifeMultiplier,
  socialFormat,
  setOutputName,
}: UseOutputNameArgs) {
  const previous = useRef<{ inputPath: string; action: string; defaultName: string } | undefined>(undefined);
  useEffect(() => {
    const selectedScale = models.find((item) => item.name === selectedModel)?.scale || "4";
    const suffix =
      action === "realesrgan_upscale"
        ? `upscaled_${selectedScale}x`
        : action === "social_export"
          ? `social_${socialFormat.replace("h264_", "")}`
          : action === "wan21_generate"
            ? "wan21"
          : action === "wan22_generate"
            ? "wan22"
          : action === "rife_interpolate"
              ? `rife_${rifeMultiplier}x`
              : outputSuffix(action, audioFormat);
    const extension =
      action === "social_export"
        ? socialExtension(socialFormat)
        : action === "realesrgan_upscale"
          ? ".mp4"
          : action === "wan21_generate"
            ? ".mp4"
          : action === "wan22_generate"
            ? ".mp4"
          : outputExtension(action, audioFormat);
    const stem = inputPath.trim() ? baseName(inputPath) : "output";
    const defaultName = `${stem}_${suffix}${extension}`;
    const last = previous.current;
    previous.current = { inputPath, action, defaultName };
    // Keep an edited name when format/model options change on the same source.
    setOutputName(current => !last || last.inputPath !== inputPath || last.action !== action || !current || current === last.defaultName
      ? defaultName : outputFileName(current, extension));
  }, [inputPath, action, audioFormat, selectedModel, models, rifeMultiplier, socialFormat, setOutputName]);
}
