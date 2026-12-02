import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { FolderOpen, Upload } from "lucide-react";
import { SecondaryButton } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import type { useVideoMedia } from "@/hooks/use-video-media";
import { fileName, formatTimecode } from "@/lib/media-utils";

export function VideoSourceBar({ media, canOpenProject, onOpenProject }: {
  media: ReturnType<typeof useVideoMedia>;
  canOpenProject: boolean;
  onOpenProject: () => void;
}) {
  const dropTarget = useRef<HTMLElement>(null);
  const mediaRef = useRef(media);
  mediaRef.current = media;
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const listener = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (disposed) return;
      if (payload.type === "leave") {
        setDragging(false);
        return;
      }

      const current = mediaRef.current;
      const position = payload.position.toLogical(window.devicePixelRatio);
      const element = document.elementFromPoint(position.x, position.y);
      const inside = !!element && dropTarget.current?.contains(element) && !current.isLoading;
      setDragging(Boolean(inside && payload.type !== "drop"));
      if (inside && payload.type === "drop") void current.loadDroppedVideo(payload.paths);
    });
    void listener.catch(error => console.error("Video drop listener failed:", error));

    return () => {
      disposed = true;
      void listener.then(unlisten => unlisten()).catch(() => {});
    };
  }, []);

  const { metadata } = media;
  return (
    <header ref={dropTarget} className="video-source-bar" aria-label="Video file drop zone"
      aria-busy={media.isLoading} data-dragging={dragging}
      onDrop={media.handleDrop} onDragOver={event => event.preventDefault()}>
      <div className="video-source-identity">
        <strong title={metadata ? media.inputPath : undefined}>
          {metadata ? fileName(media.inputPath) : media.isLoading ? "Loading video…" : "No video loaded"}
        </strong>
        <span>
          {metadata
            ? `${metadata.width} × ${metadata.height} · ${metadata.fps.toLocaleString(undefined, { maximumFractionDigits: 3 })} fps · ${formatTimecode(metadata.duration)}`
            : "Drop a video here or browse for a file."}
        </span>
      </div>
      <div className="video-source-actions">
        {canOpenProject && <Button variant="ghost" type="button" onClick={onOpenProject}>Open subtitle project</Button>}
        <SecondaryButton type="button" disabled={media.isLoading} onClick={() => void media.chooseInputVideo()}>
          {metadata ? <FolderOpen aria-hidden="true" /> : <Upload aria-hidden="true" />}
          {metadata ? "Replace file" : "Browse video"}
        </SecondaryButton>
      </div>
    </header>
  );
}
