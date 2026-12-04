import { useEffect, useMemo, useState, type DragEvent } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { baseName, fileName, localAssetSrc } from "@/lib/media-utils";

export type ImageDimensions = {
  width: number;
  height: number;
};

type UseImageFileInputArgs = {
  appendLog: (message: string) => void;
  resetJobProgress: () => void;
  onImageLoaded: (loadedLabel: string) => void;
};

const imageExtension = /\.(png|jpe?g|gif|bmp|webp|avif|apng)$/i;

export function useImageFileInput({
  appendLog,
  resetJobProgress,
  onImageLoaded,
}: UseImageFileInputArgs) {
  const [imagePath, setImagePath] = useState("");
  const [imageObjectUrl, setImageObjectUrl] = useState("");
  const [imageFileName, setImageFileName] = useState("");
  const imageName = imageFileName ? baseName(imageFileName) : "";
  const [imageDimensions, setImageDimensions] = useState<ImageDimensions | null>(null);
  const [isAnimatedGif, setIsAnimatedGif] = useState(false);

  const imageSrc = useMemo(() => {
    if (imageObjectUrl) return imageObjectUrl;
    return localAssetSrc(imagePath);
  }, [imageObjectUrl, imagePath]);

  useEffect(() => {
    return () => {
      if (imageObjectUrl) URL.revokeObjectURL(imageObjectUrl);
    };
  }, [imageObjectUrl]);

  useEffect(() => {
    if (!imageSrc) {
      setImageDimensions(null);
      return;
    }

    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      if (cancelled) return;
      setImageDimensions({
        width: image.naturalWidth,
        height: image.naturalHeight,
      });
    };
    image.onerror = () => {
      if (!cancelled) setImageDimensions(null);
    };
    image.crossOrigin = imageSrc.startsWith("blob:") || imageSrc.startsWith("data:") ? "" : "anonymous";
    image.src = imageSrc;
    return () => {
      cancelled = true;
    };
  }, [imageSrc]);

  function loadImagePath(path: string) {
    resetJobProgress();
    setImagePath(path);
    setImageObjectUrl("");
    setImageFileName(fileName(path));
    setIsAnimatedGif(/\.gif$/i.test(path));
    onImageLoaded(path);
    appendLog(`Image: loaded ${path}`);
  }

  function loadDroppedImage(paths: string[]) {
    const path = paths.find(candidate => imageExtension.test(candidate));
    if (path) loadImagePath(path);
    else appendLog("Dropped file is not an image.");
  }

  async function chooseInputImage() {
    const selected = await openDialog({
      multiple: false,
      directory: false,
      filters: [
        {
          name: "Image",
          extensions: ["png", "jpg", "jpeg", "gif", "bmp", "webp", "avif", "apng"],
        },
      ],
    });

    if (typeof selected === "string") loadImagePath(selected);
  }

  async function handleImageDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    const file = event.dataTransfer.files[0] as (File & { path?: string }) | undefined;
    if (!file) return;

    if (!file.type.startsWith("image/") && !imageExtension.test(file.name)) {
      appendLog("Dropped file is not an image.");
      return;
    }

    resetJobProgress();
    const objectUrl = URL.createObjectURL(file);
    setImageObjectUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return objectUrl;
    });
    setImagePath(file.path || "");
    setImageFileName(fileName(file.path || file.name));
    setIsAnimatedGif(/\.gif$/i.test(file.name));
    onImageLoaded(file.name);
    appendLog(`Image: loaded ${file.name}`);
  }

  return {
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
  };
}
