import { Button } from "@/components/ui/button";

export type UpscaleEngine = "realesrgan" | "flashvsr";

const upscalers = [
  { id: "realesrgan", title: "Real-ESRGAN", method: "Frame-by-frame", scale: "2×, 3×, 4×", gpu: "Vulkan", use: "General / anime" },
  { id: "flashvsr", title: "FlashVSR", method: "Multi-frame", scale: "1×–4×, Custom", gpu: "NVIDIA CUDA", use: "Temporal stability" },
] as const;

export function UpscaleChooser({ available, pending, disabled, flashSupported, onChoose, onSetup }: {
  available: Record<UpscaleEngine, boolean>;
  pending: Record<UpscaleEngine, boolean>;
  disabled: boolean;
  flashSupported: boolean;
  onChoose: (engine: UpscaleEngine) => void;
  onSetup: (engine: UpscaleEngine) => void;
}) {
  return <section className="upscale-chooser" aria-label="Choose a model">
    <div><h3>Choose a model</h3><p>Compare the specs or preview models on the current frame.</p></div>
    {upscalers.map(model => {
      const ready = available[model.id];
      const checking = pending[model.id];
      const supported = model.id !== "flashvsr" || flashSupported;
      const status = !supported ? "Linux only" : checking ? "Checking…" : ready ? "Ready" : "Needs Setup";
      return <article className="upscale-model-card" key={model.id} aria-label={model.title}>
        <div className="upscale-card-content">
          <div className="upscale-card-heading"><h4>{model.title}</h4>
            <span data-needs-setup={supported && !checking && !ready}>{status}</span>
          </div>
          <dl>
            <dt>Method</dt><dd>{model.method}</dd>
            <dt>Scale</dt><dd>{model.scale}</dd>
            <dt>GPU backend</dt><dd>{model.gpu}</dd>
            <dt>Best suited to</dt><dd>{model.use}</dd>
          </dl>
        </div>
        <Button type="button" className="upscale-card-action" data-needs-setup={!ready}
          aria-label={ready ? `Choose ${model.title}` : `Set up ${model.title}`}
          disabled={disabled || checking || !supported} onClick={() => ready ? onChoose(model.id) : onSetup(model.id)}>
          {ready ? "Choose model" : "Setup model"}
        </Button>
      </article>;
    })}
  </section>;
}
