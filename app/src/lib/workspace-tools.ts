import { AudioLines, Captions, FileOutput, Film, Image, ScanFace, Scissors, Sparkles, Split, WandSparkles } from "lucide-react";
import type { ToolCategory } from "@/lib/app-options";

type Tool = { id: string; label: string; description: string };
type Group = { label: string; icon: typeof Film; tools: Tool[] };

export const workspaceTools: Record<ToolCategory, { label: string; icon: typeof Film; columns: Group[][] }> = {
  video: {
    label: "Video",
    icon: Film,
    columns: [
      [
        { label: "Edit & style", icon: Scissors, tools: [
          { id: "trim_mp4", label: "Trim video", description: "Trim a selected range and export it as MP4." },
          { id: "video_effects", label: "Apply video effects", description: "Preview and apply effects to the selected video." },
        ] },
        { label: "Captions", icon: Captions, tools: [
          { id: "transcribe", label: "Create captions", description: "Transcribe speech and edit subtitles." },
        ] },
      ],
      [
        { label: "Extract", icon: Split, tools: [
          { id: "extract_frame", label: "Extract a frame", description: "Save the current video frame as an image." },
          { id: "contact_sheet", label: "Create a contact sheet", description: "Arrange sampled frames in a single image." },
        ] },
        { label: "Enhance", icon: WandSparkles, tools: [
          { id: "choose_upscale", label: "Upscale video", description: "Choose an upscaler, compare models, and increase video resolution." },
          { id: "rife_interpolate", label: "Interpolate frames", description: "Generate intermediate frames to smooth motion." },
          { id: "facefusion", label: "Swap or enhance faces", description: "Process faces using FaceFusion." },
          { id: "lipsync", label: "Lip Sync", description: "Match the speaker’s mouth to a selected audio track." },
        ] },
      ],
      [
        { label: "Generate", icon: Sparkles, tools: [
          { id: "wan22_generate", label: "WAN", description: "Generate video with WAN 2.1 or WAN 2.2." },
        ] },
        { label: "Deliver", icon: FileOutput, tools: [
          { id: "video_audio", label: "Extract video audio", description: "Save the video soundtrack as a WAV or MP3 file." },
          { id: "social_export", label: "Export for social", description: "Export using a social platform preset." },
        ] },
      ],
    ],
  },
  image: {
    label: "Image",
    icon: Image,
    columns: [
      [
        { label: "Style", icon: WandSparkles, tools: [
          { id: "dither", label: "Dither an image", description: "Reduce colors and apply a dithering pattern." },
        ] },
        { label: "Optimize", icon: Image, tools: [
          { id: "compress", label: "Compress an image", description: "Preview a smaller file and compare it with the original." },
        ] },
        { label: "Extract", icon: Split, tools: [
          { id: "palette", label: "Extract a palette", description: "Sample colors from an image and export the palette." },
        ] },
      ],
      [
        { label: "Enhance", icon: ScanFace, tools: [
          { id: "vosr", label: "Upscale an image", description: "Restore or enlarge a still image with VOSR." },
          { id: "skin-enhance", label: "Skin Enhance", description: "Enhance skin detail inside a mask at the original image size." },
        ] },
        { label: "Generate", icon: Sparkles, tools: [
          { id: "flux2", label: "Generate an image", description: "Generate an image with FLUX.2 and optional references." },
        ] },
      ],
    ],
  },
  audio: {
    label: "Audio",
    icon: AudioLines,
    columns: [
      [
        { label: "Edit & convert", icon: Scissors, tools: [
          { id: "trim", label: "Trim audio", description: "Mark a waveform range and save the selected audio." },
          { id: "convert", label: "Convert audio", description: "Change format, bitrate, sample rate, or channels." },
        ] },
        { label: "Captions", icon: Captions, tools: [
          { id: "transcribe", label: "Create captions", description: "Transcribe speech and edit subtitles." },
        ] },
      ],
      [
        { label: "Enhance", icon: WandSparkles, tools: [
          { id: "bandit", label: "Separate into stems", description: "Separate dialogue, music, and effects with BANDIT." },
          { id: "deepfilter", label: "Clean up speech", description: "Reduce background noise with DeepFilterNet." },
        ] },
        { label: "Generate", icon: Sparkles, tools: [
          { id: "generate_voice", label: "Generate voice", description: "Create speech locally with Qwen3-TTS." },
          { id: "sound_effects", label: "Sound effects", description: "Generate sound effects with Stable Audio Open Small." },
          { id: "translate_audio", label: "Translate audio", description: "Translate and dub an audio or video recording." },
        ] },
      ],
    ],
  },
};

export function workspaceTool(category: ToolCategory, action: string) {
  const id = action === "wan21_generate" ? "wan22_generate"
    : category === "video" && ["realesrgan_upscale", "flashvsr_upscale"].includes(action) ? "choose_upscale" : action;
  return workspaceTools[category].columns.flat().flatMap(group => group.tools).find(tool => tool.id === id);
}
