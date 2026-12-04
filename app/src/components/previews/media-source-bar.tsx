import type { ComponentPropsWithRef, ReactNode } from "react";
import { AudioLines, Film, Image } from "lucide-react";
import { cn } from "@/lib/utils";

export function MediaSourceBar({ name, path, metadata, details, actions, intake, className, ...props }: ComponentPropsWithRef<"header"> & {
  intake?: "audio" | "image" | "video";
  name: string;
  path?: string;
  metadata?: string;
  details?: ReactNode;
  actions: ReactNode;
}) {
  if (intake) {
    const { icon: Icon, title, instruction, hint } = {
      audio: { icon: AudioLines, title: "Add audio or video", instruction: "Drop media here or import a file.", hint: "To resume saved work, open the menu next to Import media." },
      image: { icon: Image, title: "Add an image", instruction: "Drop an image here or browse your files.", hint: "PNG, JPEG, GIF, BMP, WebP, AVIF or APNG" },
      video: { icon: Film, title: "Add a video to start", instruction: "Drop your source here, or browse your files.", hint: "" },
    }[intake];
    return (
      <header className="media-intake" data-medium={intake} {...props}>
        <div className="media-intake-card">
          <span className="media-intake-icon"><Icon aria-hidden="true" /></span>
          <div className="media-intake-copy"><h2>{title}</h2><p>{instruction}</p>{hint && <small>{hint}</small>}</div>
          <div className="media-source-actions">{actions}</div>
        </div>
      </header>
    );
  }
  return (
    <header className={cn("media-source-bar", className)} {...props}>
      <div className="media-source-main">
        <div className="media-source-identity">
          <strong title={path}>{name}</strong>
          {metadata && <span>{metadata}</span>}
        </div>
        {details}
      </div>
      <div className="media-source-actions">{actions}</div>
    </header>
  );
}
