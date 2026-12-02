import { FormRow, HelpIcon, RangeControl, SecondaryButton, SelectControl } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { useImageTools } from "@/hooks/use-image-tools";
import type { VosrDevice } from "@/hooks/use-tool-state";
import { vosrDeviceOptions } from "@/lib/vosr-devices";
import { SidebarAlert } from "@/components/sidebar-alert";
import { SavedOutputAlert } from "@/components/saved-output-alert";

export function VosrControls({ tools, reviewing, devices }: {
  tools: ReturnType<typeof useImageTools>;
  reviewing: boolean;
  devices: VosrDevice[];
}) {
  const busy = tools.isRunningVosr || tools.isEnhancingVosr || tools.isDetectingSkin;
  const detailBlend = tools.vosrCompareDetail && Boolean(tools.vosrDetailPath);
  const strength = detailBlend ? tools.skinStrength : tools.vosrStrength;
  const setStrength = detailBlend ? tools.setSkinStrength : tools.setVosrStrength;
  return (
    <section className="vosr-inspector">
      {reviewing && <>
      {!tools.skinMaskEditing && tools.vosrDetailPath && tools.vosrBlendSource && (
        <FormRow label="Preview">
          <SelectControl value={tools.vosrCompareDetail ? "detail" : "blend"}
            options={[{ value: "detail", label: "VOSR vs. enhanced skin" }, { value: "blend", label: "Original vs. VOSR blend" }]}
            onChange={value => tools.setVosrCompareDetail(value === "detail")} />
        </FormRow>
      )}
      {!tools.skinMaskEditing && (detailBlend || tools.vosrBlendSource) && (
          <RangeControl label={detailBlend ? "Skin strength" : "VOSR strength"}
            help={detailBlend ? "0% shows the VOSR result and 100% shows full skin enhancement." : "0% shows the original and 100% shows the full VOSR result."}
            min={0} max={100} step={1} value={strength} displayValue={`${strength}%`}
            onChange={value => setStrength(Number(value))} />
      )}
      {tools.vosrStatus && (!tools.vosrOutcome || tools.skinMaskEditing) && <p role="status" className="image-preview-note">{tools.vosrStatus}</p>}
      </>}
      {!reviewing && <fieldset className="vosr-inspector" disabled={busy}>
        <h3>Upscale settings</h3>
        <div className="vosr-engine"><span>Engine</span><code>VOSR 2.0</code></div>
        <fieldset className="image-format-options">
          <legend>Upscale</legend>
          {[{ value: "1", label: "1× Restore" }, { value: "2", label: "2×" }, { value: "4", label: "4×" }].map(option => (
            <Button key={option.value} type="button" variant={tools.vosrUpscale === option.value ? "default" : "outline"}
              aria-pressed={tools.vosrUpscale === option.value} onClick={() => tools.setVosrUpscale(option.value)}>{option.label}</Button>
          ))}
        </fieldset>
        <fieldset className="image-format-options">
          <legend>Memory use</legend>
          {[{ value: "512", label: "Standard" }, { value: "256", label: "Lower memory" }].map(option => (
            <Button key={option.value} type="button" variant={tools.vosrTileSize === option.value ? "default" : "outline"}
              aria-pressed={tools.vosrTileSize === option.value} onClick={() => tools.setVosrTileSize(option.value)}>{option.label}</Button>
          ))}
        </fieldset>
        <FormRow label="Device" help="Choose the NVIDIA GPU used for upscaling.">
          <SelectControl value={tools.vosrDevice} onChange={tools.setVosrDevice}
            options={vosrDeviceOptions(devices)} />
        </FormRow>
        <FormRow label="Seed" help="Use the same seed to repeat a result with the same settings.">
          <Input value={tools.vosrSeed} inputMode="numeric" onChange={event => tools.setVosrSeed(event.currentTarget.value)} />
        </FormRow>
        <details className="vosr-advanced">
          <summary>Advanced</summary>
          <FormRow label="Attention backend" help="Choose how the vision encoder runs. Unsupported xFormers operations fall back to PyTorch.">
            <SelectControl value={tools.vosrBackend} onChange={tools.setVosrBackend}
              options={[{ value: "auto", label: "Auto" }, { value: "pytorch", label: "PyTorch" }, { value: "xformers", label: "xFormers (with fallback)" }]} />
          </FormRow>
          <FormRow label="Color correction" help="Match the restored image's colors to the original.">
            <SelectControl value={tools.vosrColorCorrection} onChange={tools.setVosrColorCorrection}
              options={[{ value: "wavelet", label: "Wavelet (default)" }, { value: "adain", label: "Match color statistics" }, { value: "nofix", label: "None" }]} />
          </FormRow>
          <FormRow label="Restoration tile overlap" help="Overlap in pixels, with a minimum of one eighth of each tile. Larger overlaps can take longer.">
            <SelectControl value={tools.vosrTileOverlap} onChange={tools.setVosrTileOverlap}
              options={[0, 32, 64, 128].map(value => ({ value: String(value), label: value === 0 ? "Minimum (automatic)" : `${value} px${value === 64 ? " (default)" : ""}` }))} />
          </FormRow>
          <FormRow label="VAE processing" help="Larger tiles use more GPU memory. Full image uses much more memory and may fail on larger photos.">
            <SelectControl value={tools.vosrVaeTileSize} onChange={tools.setVosrVaeTileSize}
              options={[{ value: "512", label: "Tiled · 512 px" }, { value: "1024", label: "Tiled · 1024 px (default)" }, { value: "2048", label: "Tiled · 2048 px" }, { value: "0", label: "Full image (high memory)" }]} />
          </FormRow>
          {tools.vosrVaeTileSize !== "0" && <FormRow label="VAE tile overlap" help="Overlap in pixels for image encoding and decoding.">
            <SelectControl value={tools.vosrVaeTileOverlap} onChange={tools.setVosrVaeTileOverlap}
              options={[0, 64, 128, 256].map(value => ({ value: String(value), label: value === 0 ? "Follow restoration overlap" : `${value} px${value === 128 ? " (default)" : ""}` }))} />
          </FormRow>}
          <SecondaryButton type="button" onClick={() => {
            tools.setVosrBackend("auto"); tools.setVosrColorCorrection("wavelet");
            tools.setVosrTileOverlap("64"); tools.setVosrVaeTileSize("1024"); tools.setVosrVaeTileOverlap("128");
          }}>Reset advanced settings</SecondaryButton>
        </details>
      </fieldset>}
    </section>
  );
}

export function VosrReviewActions({ tools }: { tools: ReturnType<typeof useImageTools> }) {
  const disabled = tools.isRunningVosr || tools.isEnhancingVosr || tools.isDetectingSkin || tools.isSavingVosrBlend;
  const detailBlend = tools.vosrCompareDetail && Boolean(tools.vosrDetailPath);
  return (
    <div className="vosr-review-actions">
      {!tools.skinMaskEditing && (detailBlend || tools.vosrBlendSource) && (
        <SecondaryButton type="button" disabled={disabled}
          onClick={() => void tools.saveVosrBlend(detailBlend ? "skin" : "vosr")}>
          {tools.isSavingVosrBlend ? "Saving blend…" : "Save blend"}
        </SecondaryButton>
      )}
      <section className="vosr-review-skin" aria-labelledby="skin-enhance-heading">
        <h3 id="skin-enhance-heading" className="setting-label">
          Skin Enhance
          <HelpIcon text="Adds fine brightness detail inside a skin mask you can detect and refine at the current image size." />
        </h3>
        <SecondaryButton type="button" disabled={disabled || tools.skinMaskEditing}
          onClick={() => tools.setSkinMaskEditing(true)}>
          {tools.skinMaskEditing ? "Editing mask…" : "Edit skin mask"}
        </SecondaryButton>
        <SecondaryButton type="button" disabled={disabled} onClick={tools.openSkinResult}>
          Open skin result
        </SecondaryButton>
      </section>
    </div>
  );
}

export function VosrJobStatus({ tools, ready, installing, setupMessage, reviewing, progress, onOpenSetup }: {
  tools: ReturnType<typeof useImageTools>;
  ready: boolean;
  installing: boolean;
  setupMessage?: string;
  reviewing: boolean;
  progress: number;
  onOpenSetup: () => void;
}) {
  if (tools.isRunningVosr || tools.isEnhancingVosr || tools.isDetectingSkin) {
    const title = tools.isRunningVosr ? "Upscaling image" : tools.isEnhancingVosr ? "Enhancing skin texture" : "Detecting skin";
    return (
      <SidebarAlert severity="running" title={title} progress={progress > 0 ? progress : undefined}
        actions={<Button type="button" variant="outline" disabled={tools.vosrStatus === "Cancellation requested."}
          onClick={() => void tools.cancelVosr()}>Cancel</Button>}>
        <p>{tools.vosrStatus}</p>
      </SidebarAlert>
    );
  }

  if (reviewing && tools.vosrOutcome?.kind === "saved") {
    return <SavedOutputAlert key={tools.vosrOutcome.path} path={tools.vosrOutcome.path} title="Image saved" />;
  }

  if (!tools.imagePath || reviewing) return null;

  if (!ready || installing) {
    return (
      <SidebarAlert severity="setup" title={installing ? "Installing VOSR" : "VOSR setup required"} detail="VOSR 2.0"
        actions={!installing && <Button type="button" onClick={onOpenSetup}>Set up VOSR</Button>}>
        <p>{installing ? "Setup is running. Check progress in Log." : setupMessage || "Set up the model and a compatible device in Settings."}</p>
      </SidebarAlert>
    );
  }

  if (tools.isAnimatedGif) {
    return <SidebarAlert severity="setup" title="Still image required"><p>Choose a still image to use VOSR.</p></SidebarAlert>;
  }

  const failed = tools.vosrOutcome?.kind === "failed";
  const cancelled = tools.vosrOutcome?.kind === "cancelled";
  return (
    <SidebarAlert severity={failed ? "failure" : cancelled ? "cancelled" : "ready"}
      title={failed ? "Upscale failed" : cancelled ? "Upscale cancelled" : "Ready to upscale"}
      actions={<Button type="button" onClick={() => void tools.runVosr()}>{failed || cancelled ? "Retry upscale" : "Upscale image"}</Button>}>
      <p>{failed || cancelled ? tools.vosrStatus : "Your source image and upscale settings are ready."}</p>
    </SidebarAlert>
  );
}
