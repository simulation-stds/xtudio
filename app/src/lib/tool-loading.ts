import type { ToolKey } from "@/hooks/use-tool-state";

export function actionTools(category: string, action: string, hasVideo: boolean, format = ""): ToolKey[] {
  if (category === "audio") return ["ffmpeg", "ffprobe"];
  if (category === "video") {
    const selected: Record<string, ToolKey[]> = {
      choose_upscale: ["realesrgan", "flashvsr", "devices", "cudaDevices"],
      flashvsr_upscale: ["flashvsr", "cudaDevices"],
      realesrgan_upscale: ["realesrgan", "devices", "cudaDevices"], rife_interpolate: ["rife", "devices", "cudaDevices"],
      facefusion: ["facefusion"], wan21_generate: ["wan21", "cudaDevices", "devices"], wan22_generate: ["wan22", "cudaDevices", "devices"],
    };
    return [...(hasVideo ? ["ffmpeg", "ffprobe"] as ToolKey[] : []), ...(selected[action] || [])];
  }
  if (action === "vosr") return ["vosr"];
  if (action === "flux2") return ["flux2", "cudaDevices", "devices"];
  if (action === "compress") {
    const codecs: Record<string, ToolKey> = { png: "oxipng", avif: "libavif", webp: "libwebp", jpg: "mozjpeg", jpeg: "mozjpeg" };
    return ["imagemagick", ...(codecs[format] ? [codecs[format]] : [])];
  }
  return [];
}

export function settingsTools(tab: string, subtab: string, isWindows = false): ToolKey[] {
  if (tab === "general") return subtab === "devices" ? ["devices", "cudaDevices", "cpuDevice"] : [];
  if (tab === "audio") return ["devices", "cudaDevices"];
  if (tab === "must") {
    if (subtab === "runtimes") return isWindows ? ["git", "conda", "windowsDeveloperMode"] : ["git", "conda"];
    return ["ffmpeg", "ffprobe", "imagemagick"];
  }
  if (tab === "video") return subtab === "generative" ? ["facefusion", "wan21", "wan22"] : ["realesrgan", "rife", "flashvsr"];
  if (tab === "image") return subtab === "generative" ? ["flux2"] : ["vosr", "oxipng", "libavif", "libwebp", "mozjpeg"];
  return [];
}
