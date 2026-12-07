import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FieldLabel, FormRow, IconButton, SecondaryButton, SelectControl, SwitchRow } from "@/components/app-controls";
import { GenerativePromptBox } from "@/components/generative-controls";
import { AudioPlaybackSpeed } from "@/components/audio-playback-preferences";
import { AudioStemTracks } from "@/components/previews/audio-stem-tracks";
import { SidebarAlert } from "@/components/sidebar-alert";
import { generationModels, type AudioGeneration, type GenerationModel } from "@/hooks/use-audio-generation";

export function AudioComparisonDialog({ generation: g, onSettings }: {
  generation: AudioGeneration; onSettings: (model: GenerationModel) => void;
}) {
  const c = g.comparison;
  const [prompt, setPrompt] = useState(g.options.prompt);
  const [a, setA] = useState<GenerationModel>(g.options.model);
  const [b, setB] = useState<GenerationModel>(g.options.model);
  const choices: GenerationModel[] = g.options.model === "stable_audio" ? ["stable_audio"]
    : g.voiceMode === "clone" ? ["qwen_clone_06", "qwen_clone_17"]
    : g.voiceMode === "design" ? ["qwen_design"] : ["qwen_06", "qwen_17"];
  useEffect(() => {
    if (!c.open) return;
    setPrompt(g.options.prompt); setA(g.options.model);
    setB(choices.find(model => model !== g.options.model) ?? g.options.model);
  }, [c.open]);
  const playbackSettings = <><AudioPlaybackSpeed value={c.speed} onChange={c.setSpeed} />
    <SwitchRow help="Restart playback at the end of the comparison." checked={c.loopPlayback} onCheckedChange={c.setLoopPlayback}>Loop playback</SwitchRow></>;
  const busy = g.comparing || c.busy;
  return <Dialog open={c.open} onOpenChange={c.setOpen}>
    <DialogContent className="compare-modal audio-compare-modal audio-workspace" showCloseButton={false}>
      <header className="model-compare-heading">
        <DialogTitle><FieldLabel help="Generate the same prompt with two model variants, then compare their audio using the shared playback controls.">Compare audio</FieldLabel></DialogTitle>
        <DialogDescription>Generate A and B from the same prompt and voice settings.</DialogDescription>
        <DialogClose asChild><IconButton aria-label="Close comparison" title="Close comparison"><X className="app-icon" /></IconButton></DialogClose>
      </header>
      <div className="model-compare-toolbar">
        <div className="audio-compare-models">
          {([[a, setA, "Model A"], [b, setB, "Model B"]] as const).map(([value, change, label]) =>
            <FormRow label={label} key={label} help={`Choose the model variant for candidate ${label.slice(-1)}. Install missing variants in Settings → Audio → Generative.`}><SelectControl value={value} onChange={v => change(v as GenerationModel)} disabled={busy}
              options={choices.map(model => ({ value: model, label: generationModels[model] }))} /></FormRow>)}
        </div>
        <div className="audio-compare-project-actions">
          <SecondaryButton disabled={busy} onClick={() => void c.openProject()}>Open project…</SecondaryButton>
          <SecondaryButton disabled={busy || !c.sources.a || !c.sources.b} onClick={() => void c.saveProject()}>Save project…</SecondaryButton>
          <SecondaryButton disabled={busy} onClick={() => { c.setOpen(false); onSettings(a); }}>Manage models…</SecondaryButton>
        </div>
      </div>
      <div className="audio-comparison-workspace audio-compare-results" aria-busy={g.comparing}>
        {c.outputs.length ? <AudioStemTracks key={c.revision} outputs={c.outputs} independent insetWaveforms initialEnabled={c.enabled} onEnabledChange={c.setEnabled}
          speed={c.speed} onSpeedChange={c.setSpeed} loopPlayback={c.loopPlayback} renderSettings={() => playbackSettings} />
          : <div className="empty-state"><strong>Compare the same text across audio models</strong><p>Choose models A and B, enter a prompt, then generate both samples.</p></div>}
      </div>
      <div className="audio-compare-composer">
        {g.comparing && <p role="status">{g.comparisonStep}</p>}
        {c.error && <SidebarAlert severity={/cancelled/i.test(c.error) ? "cancelled" : "failure"} title="Comparison could not finish" detail={c.error} />}
        <GenerativePromptBox prompt={prompt} onPromptChange={setPrompt}
          placeholder={g.options.model === "stable_audio" ? "Describe the sound to compare…" : "Enter the same words for both voices…"}
          submitTitle="Generate comparison" isRunning={g.comparing} disabled={busy || g.generating || !prompt.trim()}
          modelPicker={<span className="audio-comparison-note">A / B · {g.options.language}</span>}
          onSubmit={() => void g.compareModels(prompt, [a, b])} onCancel={g.cancelComparison} />
      </div>
    </DialogContent>
  </Dialog>;
}
