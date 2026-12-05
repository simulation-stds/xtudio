import { FormRow, SelectControl } from "@/components/app-controls";
import type { FaceFusionStatus, SelectOption } from "@/components/sidebars/video-actions/types";
import { Button } from "@/components/ui/button";
import { ScanFace } from "lucide-react";

type FaceFusionSettingsProps = {
  faceFusionSourcePath: string;
  faceFusionSourceSrc: string;
  faceFusionSourceName: string;
  faceFusionProcessor: string;
  faceFusionProvider: string;
  faceFusionProviders: SelectOption[];
  faceFusionStatus: FaceFusionStatus | null;
  onChooseFaceFusionSource: () => void;
  onSetFaceFusionProcessor: (value: string) => void;
  onSetFaceFusionProvider: (value: string) => void;
};

export function FaceFusionSettings({
  faceFusionSourcePath,
  faceFusionSourceSrc,
  faceFusionSourceName,
  faceFusionProcessor,
  faceFusionProvider,
  faceFusionProviders,
  faceFusionStatus,
  onChooseFaceFusionSource,
  onSetFaceFusionProcessor,
  onSetFaceFusionProvider,
}: FaceFusionSettingsProps) {
  return (
    <div className="settings-grid">
      <FormRow label="Source face" help="Choose the source identity for a swap or a reference face for enhancement.">
        <Button className="generation-attachment face-attachment" variant="outline" type="button" onClick={onChooseFaceFusionSource}
          aria-label={faceFusionSourcePath ? `Replace source face, ${faceFusionSourceName}` : "Choose source face image"}>
          {faceFusionSourcePath ? <img src={faceFusionSourceSrc} alt="" /> : <span className="face-attachment-empty"><ScanFace /></span>}
          <span title={faceFusionSourceName}>{faceFusionSourcePath ? faceFusionSourceName : "Choose image"}</span>
        </Button>
      </FormRow>
      <FormRow label="Processor preset" help="Choose face swapping, face enhancement, or both for the selected video.">
        <SelectControl
          value={faceFusionProcessor}
          onChange={onSetFaceFusionProcessor}
          options={[
            { value: "face_swap", label: "Face Swap" },
            { value: "swap_enhance", label: "Face Swap + Enhance" },
            { value: "face_enhance", label: "Face Enhance Only" },
          ]} />
      </FormRow>
      <FormRow label="Detected provider" help="Only providers verified in the installed FaceFusion environment are shown. Manage providers in Settings.">
        <SelectControl value={faceFusionProvider} onChange={onSetFaceFusionProvider} options={faceFusionProviders} />
      </FormRow>
      <p>{faceFusionStatus?.message || "FaceFusion status has not been scanned yet."}</p>
      <p>Target: current video selection.</p>
    </div>
  );
}
