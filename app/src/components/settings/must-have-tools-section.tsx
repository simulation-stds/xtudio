import { SettingsPath } from "./settings-path";
import { CatalogToolRow } from "./catalog-tool-row";
import { SecondaryButton } from "@/components/app-controls";
import type { ToolStatus, ToolStorage } from "@/hooks/use-tool-state";

type MustHaveToolsSectionProps = {
  tools: ToolStatus | null;
  expandedTool: string;
  isUpdatingFfmpeg: boolean;
  isUpdatingImageMagick: boolean;
  hasFfmpegUpdate: boolean;
  hasImageMagickUpdate: boolean;
  storageFor: (key: string) => ToolStorage | undefined;
  onSetExpandedTool: (value: string) => void;
  onUpdateFfmpeg: () => void;
  onUpdateImageMagick: () => void;
  onDeleteImageMagick: () => void;
};

export function MustHaveToolsSection({
  tools,
  expandedTool,
  isUpdatingFfmpeg,
  isUpdatingImageMagick,
  hasFfmpegUpdate,
  hasImageMagickUpdate,
  storageFor,
  onSetExpandedTool,
  onUpdateFfmpeg,
  onUpdateImageMagick,
  onDeleteImageMagick,
}: MustHaveToolsSectionProps) {
  const ffmpegInstalled = Boolean(tools?.ffmpeg && tools?.ffprobe);
  const imageMagickPath = tools?.imagemagick || "";
  const imageMagickManaged = isManagedImageMagickPath(imageMagickPath);
  const imageMagickAvailable = Boolean(imageMagickPath);
  const ffmpegStorage = ffmpegInstalled
    ? `Tool folder: ${storageFor("ffmpeg")?.currentLabel || "0 B"}`
    : `Estimated: ${storageFor("ffmpeg")?.estimatedInstallLabel || "~250-450 MB"}`;
  const imageMagickStorage = imageMagickManaged
    ? `Tool folder: ${storageFor("imagemagick")?.currentLabel || "0 B"}`
    : imageMagickAvailable
      ? "External system install"
      : `Estimated: ${storageFor("imagemagick")?.estimatedInstallLabel || "~80-250 MB"}`;

  return (
    <section className="catalog-tools" aria-label="Core tools">
      <CatalogToolRow tool="ffmpeg" title="FFmpeg" description="Media encoding and inspection" fact="Executables · ffmpeg + ffprobe" updateAvailable={hasFfmpegUpdate} installed={ffmpegInstalled}
        busy={isUpdatingFfmpeg} expanded={expandedTool === "ffmpeg"}
        onToggle={() => onSetExpandedTool(expandedTool === "ffmpeg" ? "" : "ffmpeg")} onInstall={onUpdateFfmpeg}>
        <p>{ffmpegStorage}</p>
        <SettingsPath label="Executable" path={tools?.ffmpeg} />
      </CatalogToolRow>
      <CatalogToolRow tool="imagemagick" title="ImageMagick" description="Image conversion" fact="Executable · magick" updateAvailable={imageMagickManaged && hasImageMagickUpdate} installed={imageMagickAvailable}
        busy={isUpdatingImageMagick} expanded={expandedTool === "imagemagick"}
        onToggle={() => onSetExpandedTool(expandedTool === "imagemagick" ? "" : "imagemagick")} onInstall={onUpdateImageMagick}
        secondaryActions={imageMagickManaged && <SecondaryButton className="danger-action" disabled={isUpdatingImageMagick} onClick={onDeleteImageMagick}>Uninstall ImageMagick</SecondaryButton>}>
        <p>{imageMagickStorage}</p>
        <SettingsPath label="Executable" path={imageMagickPath} />
      </CatalogToolRow>
    </section>
  );
}

function isManagedImageMagickPath(path: string) {
  return path.replace(/\\/g, "/").toLowerCase().includes("/tools/imagemagick/");
}
