import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";

export function useNativeMediaDrop<T extends HTMLElement = HTMLElement>(onDrop: (paths: string[]) => void, disabled: boolean) {
  const dropTarget = useRef<T>(null);
  const options = useRef({ onDrop, disabled });
  options.current = { onDrop, disabled };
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

      const current = options.current;
      const position = payload.position.toLogical(window.devicePixelRatio);
      const element = document.elementFromPoint(position.x, position.y);
      const inside = !!element && dropTarget.current?.contains(element) && !current.disabled;
      setDragging(Boolean(inside && payload.type !== "drop"));
      if (inside && payload.type === "drop") current.onDrop(payload.paths);
    });
    void listener.catch(error => console.error("Media drop listener failed:", error));

    return () => {
      disposed = true;
      void listener.then(unlisten => unlisten()).catch(() => {});
    };
  }, []);

  return { dropTarget, dragging };
}
