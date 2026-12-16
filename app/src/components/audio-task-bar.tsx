import { SecondaryButton } from "@/components/app-controls";
import { MediaSourceBar } from "@/components/previews/media-source-bar";
import { fileName } from "@/lib/media-utils";

export function AudioTaskBar({ path, name, metadata, disabled, onNew, onBack, onReview }: {
  path: string;
  name?: string;
  metadata: string;
  disabled: boolean;
  onNew: () => void;
  onBack?: () => void;
  onReview?: () => void;
}) {
  return <MediaSourceBar name={name || fileName(path)} path={path} metadata={metadata} actions={<>
    <SecondaryButton type="button" disabled={disabled} onClick={onNew}>New task</SecondaryButton>
    {onBack ? <SecondaryButton type="button" disabled={disabled} onClick={onBack}>Back to tool</SecondaryButton> :
      onReview && <SecondaryButton type="button" disabled={disabled} onClick={onReview}>Review generated audio</SecondaryButton>}
  </>} />;
}
