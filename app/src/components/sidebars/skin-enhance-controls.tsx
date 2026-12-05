import { PrimaryButton, RangeControl, SecondaryButton } from "@/components/app-controls";
import { SavedOutputAlert } from "@/components/saved-output-alert";
import { SidebarAlert } from "@/components/sidebar-alert";
import type { useImageTools } from "@/hooks/use-image-tools";

type SkinProps = { tools: ReturnType<typeof useImageTools>; showingSaved?: boolean };

export function SkinEnhanceControls({ tools, showingSaved }: SkinProps) {
  const fromVosr = tools.imageAction === "vosr";
  if (!tools.skinInputReady) return <p className="skin-tool-description">Enhance skin texture at the original image size.</p>;
  if (!(fromVosr ? tools.vosrDetailPath : tools.skinPhotoResult) || showingSaved) return null;
  return (
    <div className="skin-comparison-settings">
      <h3>{fromVosr ? "VOSR" : "Original"} vs. enhanced skin</h3>
      <div className="skin-strength">
        <div aria-hidden="true">Skin strength <code>{tools.skinStrength}%</code></div>
        <RangeControl label="Skin strength" help="Sets how much enhanced detail is blended into the original image inside the mask." min={0} max={100} step={1} value={tools.skinStrength}
          onChange={value => tools.setSkinStrength(Number(value))} />
      </div>
      <div className="skin-strength-presets" role="group" aria-label="Skin strength presets">
        {[0, 25, 50, 70, 100].map(strength => (
          <SecondaryButton key={strength} type="button" aria-pressed={strength === tools.skinStrength}
            onClick={() => tools.setSkinStrength(strength)}>{strength}%</SecondaryButton>
        ))}
      </div>
    </div>
  );
}

export function SkinEnhanceActions({ tools, showingSaved, onBack }: SkinProps & { onBack: () => void }) {
  const fromVosr = tools.imageAction === "vosr";
  if (!tools.skinInputReady || tools.skinMaskEditing) return null;
  if (showingSaved) return <SecondaryButton className="skin-back-to-comparison" type="button" onClick={onBack}>Back to comparison</SecondaryButton>;
  const disabled = tools.isRunningVosr || tools.isEnhancingVosr || tools.isDetectingSkin || tools.isSavingVosrBlend;
  const edit = () => tools.setSkinMaskEditing(true);
  if (!(fromVosr ? tools.vosrDetailPath : tools.skinPhotoResult)) {
    return <PrimaryButton type="button" disabled={disabled} onClick={edit}>Edit skin mask</PrimaryButton>;
  }
  const refine = <SecondaryButton type="button" disabled={disabled} onClick={edit}>Refine mask</SecondaryButton>;
  const save = <PrimaryButton type="button" disabled={disabled} onClick={() => void tools.saveVosrBlend("skin")}>
    {tools.isSavingVosrBlend ? "Saving…" : fromVosr ? "Save blend" : "Save image"}
  </PrimaryButton>;
  return fromVosr ? (
    <div className="skin-vosr-review-actions">
      <div>{save}{refine}</div>
      {tools.vosrBlendSource && <SecondaryButton type="button" disabled={disabled}
        onClick={() => tools.setVosrCompareDetail(false)}>Compare original and VOSR</SecondaryButton>}
    </div>
  ) : <>{refine}{save}</>;
}

export function SkinEnhanceStatus({ tools, showingSaved }: SkinProps) {
  const running = tools.vosrActivity;
  if (running && (tools.isEnhancingVosr || tools.isDetectingSkin)) {
    const detecting = tools.isDetectingSkin;
    return (
      <SidebarAlert severity="running" title={detecting ? "Detecting skin" : "Enhancing skin"}
        detail={detecting ? "Local CPU" : "Skin Enhance"} progress={running.progress || undefined}>
        <p>{running.cancelling ? "Cancelling…" : detecting ? "Finding skin in the selected area." : "Applying detail inside the refined mask."}</p>
      </SidebarAlert>
    );
  }
  if (tools.skinError) {
    return <SidebarAlert severity="failure" title="Skin Enhance needs attention"><p>{tools.skinError}</p></SidebarAlert>;
  }
  if (showingSaved) return <SavedOutputAlert path={tools.skinSavedPath} title={tools.imageAction === "vosr" ? "Blend saved" : "Enhanced image saved"}
    description="A separate PNG was saved in the Image output folder." />;
  if (tools.imageAction === "skin-enhance" && tools.imageSrc && !tools.skinInputReady) {
    return <SidebarAlert severity="setup" title="Still photo required"><p>Choose a local PNG, JPEG, WebP, BMP, or AVIF photo.</p></SidebarAlert>;
  }
  return null;
}
