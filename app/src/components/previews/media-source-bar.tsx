import type { ComponentPropsWithRef, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function MediaSourceBar({ name, path, metadata, actions, className, ...props }: ComponentPropsWithRef<"header"> & {
  name: string;
  path?: string;
  metadata?: string;
  actions: ReactNode;
}) {
  return (
    <header className={cn("media-source-bar", className)} {...props}>
      <div className="media-source-identity">
        <strong title={path}>{name}</strong>
        {metadata && <span>{metadata}</span>}
      </div>
      <div className="media-source-actions">{actions}</div>
    </header>
  );
}
