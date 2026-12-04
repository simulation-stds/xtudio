import { FolderOpen, Upload } from "lucide-react";
import { SecondaryButton } from "@/components/app-controls";
import { MediaSourceBar } from "@/components/previews/media-source-bar";
import { Button } from "@/components/ui/button";
import { useNativeMediaDrop } from "@/hooks/use-native-media-drop";
import type { useVideoMedia } from "@/hooks/use-video-media";
import { fileName, formatTimecode } from "@/lib/media-utils";

export function VideoSourceBar({ media, canOpenProject, onOpenProject, onBackToTool }: {
  media: ReturnType<typeof useVideoMedia>;
  canOpenProject: boolean;
  onOpenProject: () => void;
  onBackToTool?: () => void;
}) {
  const { dropTarget, dragging } = useNativeMediaDrop(paths => void media.loadDroppedVideo(paths), media.isLoading || Boolean(onBackToTool));
  const { metadata } = media;
  return (
    <MediaSourceBar intake={!metadata && !media.isLoading ? "video" : undefined} ref={dropTarget} className="video-source-bar" aria-label="Video file drop zone"
      aria-busy={media.isLoading} data-dragging={dragging}
      onDrop={onBackToTool ? event => event.preventDefault() : media.handleDrop} onDragOver={event => event.preventDefault()}
      name={metadata ? fileName(media.inputPath) : media.isLoading ? "Loading video…" : "No video loaded"}
      path={metadata ? media.inputPath : undefined}
      metadata={metadata
        ? `${metadata.width} × ${metadata.height} · ${metadata.fps.toLocaleString(undefined, { maximumFractionDigits: 3 })} fps · ${formatTimecode(metadata.duration)}`
        : "Drop a video here or browse for a file."}
      actions={<>
        {canOpenProject && <Button variant="ghost" type="button" onClick={onOpenProject}>Open subtitle project</Button>}
        {onBackToTool ? <SecondaryButton type="button" onClick={onBackToTool}>Back to tool</SecondaryButton> : (
          <SecondaryButton type="button" disabled={media.isLoading} onClick={() => void media.chooseInputVideo()}>
            {metadata ? <FolderOpen aria-hidden="true" /> : <Upload aria-hidden="true" />}
            {metadata ? "Replace file" : "Choose video"}
          </SecondaryButton>)}
      </>} />
  );
}
