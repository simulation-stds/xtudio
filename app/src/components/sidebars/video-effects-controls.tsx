import { useEffect, useState } from "react";
import { FormRow, PrimaryButton, RangeControl, SecondaryButton, SelectControl, SwitchRow } from "@/components/app-controls";
import { InspectorPopover } from "@/components/inspector-popover";
import { Input } from "@/components/ui/input";
import type { Transcription } from "@/hooks/use-transcription";

const ditherAlgorithms = [
  { value: "none", label: "Off" },
  { value: "bayer", label: "Ordered Bayer" },
  { value: "floyd_steinberg", label: "Floyd–Steinberg" },
  { value: "sierra2_4a", label: "Sierra Lite" },
  { value: "blue_noise", label: "Blue Noise Dithering" },
];

const palettes = [
  { value: "mono", label: "Black & white" },
  { value: "gray", label: "16 grayscale colors" },
  { value: "gameboy", label: "Game Boy · 4 colors" },
  { value: "cga", label: "CGA · 16 colors" },
  { value: "rgb8", label: "RGB · 8 colors" },
  { value: "rgb64", label: "RGB · 64 colors" },
  { value: "rgb256", label: "RGB · 256 colors" },
  { value: "custom", label: "Custom color count (source colors)" },
];

const posterization = [256, 64, 32, 16, 8, 4, 2].map(value => ({
  value: String(value),
  label: value === 256 ? "Off" : `${value} levels per channel`,
}));

function EffectRange({ label, help, value, min, max, step = 1, onChange }: {
  label: string;
  help: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <RangeControl label={label} help={help} min={min} max={max} step={step} value={value}
      displayValue={step < 1 ? value.toFixed(2) : String(value)} onChange={next => onChange(Number(next))} />
  );
}

function isColorCount(value: string) {
  const count = Number(value);
  return value.trim() !== "" && Number.isInteger(count) && count >= 2 && count <= 256;
}

function ColorCount({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  return (
    <Input type="number" aria-label="Number of colors" min={2} max={256} step={1} value={draft}
      aria-invalid={!isColorCount(draft)} onChange={event => {
        const next = event.currentTarget.value;
        setDraft(next);
        if (isColorCount(next)) onChange(Number(next));
      }} onBlur={() => setDraft(String(value))} />
  );
}

export function VideoEffectsControls({ tools }: { tools: Transcription }) {
  const effects = tools.videoEffects;
  const settings = effects.settings;
  const disabled = tools.busy || tools.blocked;

  return (
    <section className="video-effects-controls">
      <fieldset disabled={disabled} className="video-effect-fields">
        {settings.enabled && (
          <>
            <section>
              <FormRow label="Dither" help="Choose the pattern used to approximate colors that are outside the palette.">
                <SelectControl value={settings.dither} options={ditherAlgorithms}
                  onChange={value => effects.update({ dither: value as typeof settings.dither })} />
              </FormRow>
              {settings.dither !== "none" && (
                <>
                  <FormRow label="Palette" help="Choose which palette supplies colors for the dither effect.">
                    <SelectControl value={settings.palette} options={palettes}
                      onChange={value => effects.update({ palette: value as typeof settings.palette })} />
                  </FormRow>
                  {settings.palette === "custom" && (
                    <FormRow label="Number of colors" help="Extract up to this many colors from the full video for both preview and export.">
                      <ColorCount value={settings.colorCount} onChange={colorCount => effects.update({ colorCount })} />
                    </FormRow>
                  )}
                  {settings.dither === "blue_noise" && (
                    <EffectRange label="Blue-noise strength" help="Adjust how strongly the blue-noise pattern affects the image."
                      value={settings.noiseStrength} min={0} max={2} step={0.05} onChange={noiseStrength => effects.update({ noiseStrength })} />
                  )}
                  {settings.dither === "bayer" && (
                    <EffectRange label="Dither pattern strength" help="Adjust the visibility of the ordered Bayer pattern."
                      value={settings.patternScale} min={0} max={5} onChange={patternScale => effects.update({ patternScale })} />
                  )}
                </>
              )}
            </section>
            <section>
              <h3>Color</h3>
              <EffectRange label="Brightness" help="Lighten or darken the entire image."
                value={settings.brightness} min={-1} max={1} step={0.01} onChange={brightness => effects.update({ brightness })} />
              <EffectRange label="Contrast" help="Adjust the separation between dark and light tones."
                value={settings.contrast} min={0} max={3} step={0.01} onChange={contrast => effects.update({ contrast })} />
              <EffectRange label="Saturation" help="Adjust the intensity of colors."
                value={settings.saturation} min={0} max={3} step={0.01} onChange={saturation => effects.update({ saturation })} />
              <SwitchRow help="Converts the image to grayscale before applying the color treatment." checked={settings.monochrome} onCheckedChange={monochrome => effects.update({ monochrome })}>Monochrome</SwitchRow>
              <FormRow label="Posterization" help="Reduce the number of tonal levels in each color channel.">
                <SelectControl value={String(settings.posterize)} options={posterization}
                  onChange={value => effects.update({ posterize: Number(value) })} />
              </FormRow>
            </section>
            <section>
              <h3>Texture</h3>
              <InspectorPopover label="Texture settings" disabled={disabled}>
                <EffectRange label="Pixel size" help="Group neighboring pixels into visible blocks."
                  value={settings.pixelSize} min={1} max={32} onChange={pixelSize => effects.update({ pixelSize })} />
                <EffectRange label="Grain" help="Add fine random variation across the image."
                  value={settings.grain} min={0} max={50} onChange={grain => effects.update({ grain })} />
                <EffectRange label="Scanline strength" help="Adjust the visibility of horizontal scanlines."
                  value={settings.scanlines} min={0} max={1} step={0.01} onChange={scanlines => effects.update({ scanlines })} />
                <EffectRange label="Vignette" help="Darken the edges of the image."
                  value={settings.vignette} min={0} max={1} step={0.01} onChange={vignette => effects.update({ vignette })} />
              </InspectorPopover>
            </section>
            <section>
              <h3>Preview and export</h3>
              <SwitchRow help="Shows the source and effects preview side by side for inspection." checked={effects.showComparison} onCheckedChange={effects.setShowComparison}>Compare original</SwitchRow>
              <SwitchRow help="Export the marked timeline range instead of the full video." checked={effects.selectionOnly} onCheckedChange={effects.setSelectionOnly}>Export selection only</SwitchRow>
              <SwitchRow checked={settings.affectSubtitles} onCheckedChange={affectSubtitles => effects.update({ affectSubtitles })}
                help="Apply the effect after composing subtitles so the text is styled too.">
                Apply effects to subtitles too
              </SwitchRow>
              {tools.project && (
                <SwitchRow help="Include the current subtitle project in the comparison and burn its captions into the exported MP4." checked={effects.includeCaptions} onCheckedChange={effects.setIncludeCaptions}>
                  Include subtitles in comparison and MP4
                </SwitchRow>
              )}
            </section>
          </>
        )}
        <SecondaryButton type="button" onClick={effects.reset}>Reset video effects</SecondaryButton>
      </fieldset>
      {!tools.frame && <small>Load a video to compare or export effects.</small>}
    </section>
  );
}

export function VideoEffectsExport({ tools }: { tools: Transcription }) {
  const effects = tools.videoEffects;
  const { running, progress, message } = tools.captionExport;
  return (
    <div className="video-effects-export">
      {!running && progress === 1 && <small role="status">{message}</small>}
      {tools.error && effects.settings.enabled && <p className="transcription-error" role="alert">{tools.error}</p>}
      {running ? (
        <div role="status">
          <progress aria-label="Video effects export progress" max={1} value={progress} />
          <p>{message}</p>
          <SecondaryButton type="button" onClick={() => void tools.cancel()}>Cancel effects export</SecondaryButton>
        </div>
      ) : (
        <PrimaryButton type="button" disabled={!effects.settings.enabled || !tools.frame || !tools.duration || tools.isGroupingPreview || tools.busy || tools.blocked}
          onClick={() => void tools.exportVideo(undefined, false, effects.includeCaptions, effects.selectionOnly)}>
          Export styled video
        </PrimaryButton>
      )}
    </div>
  );
}
