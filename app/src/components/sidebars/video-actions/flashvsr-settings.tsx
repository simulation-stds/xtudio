import { FormRow, SelectControl } from "@/components/app-controls";
import { Input } from "@/components/ui/input";
import type { useVideoForm } from "@/hooks/use-video-form";
import type { RealEsrganDevice } from "@/hooks/use-tool-state";
import { cudaDeviceOptions } from "@/lib/model-devices";
import { flashVsrScales, flashVsrOutputSize, maxFlashVsrDimension } from "@/lib/flashvsr";

export function FlashVsrSettings({ form, source, devices, preferredDevice, disabled }: {
  form: ReturnType<typeof useVideoForm>;
  source: { width: number; height: number; rotation?: number } | null;
  devices: RealEsrganDevice[];
  preferredDevice: string;
  disabled: boolean;
}) {
  const size = flashVsrOutputSize(source, form.flashScale, form.flashWidth, form.flashHeight);

  function changeScale(scale: string) {
    if (scale === "custom") {
      const initialSize = size ?? flashVsrOutputSize(source, "1", "", "");
      if (initialSize) {
        if (!form.flashWidth) form.setFlashWidth(String(initialSize.width));
        if (!form.flashHeight) form.setFlashHeight(String(initialSize.height));
      }
    }
    form.setFlashScale(scale);
  }

  return <fieldset className="flashvsr-settings" disabled={disabled} aria-label="FlashVSR settings">
    <dl className="flashvsr-facts"><dt>Engine</dt><dd>FlashVSR v1.1</dd></dl>
    <FormRow label="Scale" help="Choose a size multiplier or enter custom output dimensions."><SelectControl value={form.flashScale} onChange={changeScale} options={flashVsrScales} disabled={disabled} /></FormRow>
    {form.flashScale === "custom" && <div className="flashvsr-dimensions">
      <FormRow label="Width" help="Output width in pixels when Custom scale is selected.">
        <Input aria-label="Output width in pixels" type="number" min={1} max={maxFlashVsrDimension}
          value={form.flashWidth} onChange={event => form.setFlashWidth(event.target.value)} />
      </FormRow>
      <FormRow label="Height" help="Output height in pixels when Custom scale is selected.">
        <Input aria-label="Output height in pixels" type="number" min={1} max={maxFlashVsrDimension}
          value={form.flashHeight} onChange={event => form.setFlashHeight(event.target.value)} />
      </FormRow>
    </div>}
    <dl className="flashvsr-facts">
      <dt>Output size</dt><dd><output aria-live="polite">{size ? `${size.width} × ${size.height} px` : "—"}</output></dd>
    </dl>
    {source && !size && <small role="alert">Use whole dimensions from 1 to {maxFlashVsrDimension} px.</small>}
    <FormRow label="CUDA device" help="Choose the NVIDIA GPU that runs FlashVSR.">
      <SelectControl value={form.selectedCudaDevice} onChange={form.setSelectedCudaDevice} disabled={disabled}
        options={cudaDeviceOptions(devices, preferredDevice)} />
    </FormRow>
    <FormRow label="Decoding" help="Segmented decoding uses less memory. Full clip decodes the entire selection at once.">
      <SelectControl value={form.flashDecode} onChange={form.setFlashDecode} disabled={disabled}
        options={[{ value: "segmented", label: "Segmented" }, { value: "full", label: "Full clip" }]} />
    </FormRow>
    <small>Segmented decoding uses less VRAM.</small>
  </fieldset>;
}
