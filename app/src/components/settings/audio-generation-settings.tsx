import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { FormRow, PrimaryButton, SecondaryButton, SelectControl } from "@/components/app-controls";
import { Accordion } from "@/components/ui/accordion";
import { CatalogFamily, CatalogRow } from "./catalog-tool-row";
import { SettingsPath } from "./settings-path";
import { generationVariantTitles, type AudioGeneration, type GenerationModel } from "@/hooks/use-audio-generation";
import type { Transcription } from "@/hooks/use-transcription";

const qwenVariants = ["qwen_06", "qwen_17", "qwen_clone_06", "qwen_clone_17", "qwen_design"] as const;
const descriptions: Record<GenerationModel, string> = {
  qwen_06: "Preset voices · Suggested starting model",
  qwen_17: "Preset voices and delivery instructions",
  qwen_clone_06: "Voice cloning · Lower memory use",
  qwen_clone_17: "Voice cloning · Larger model",
  qwen_design: "Create a voice from a description",
  stable_audio: "Sound effects · Up to 11 s",
  sensevoice: "Voice-to-voice · Emotion and speech event analysis",
  phoneme_aligner: "Voice-to-voice · English phoneme timing",
  translation_qwen_4b: "Translate audio · Local translation without an API key",
  omnivoice_q8: "Translate audio · Local Vulkan speech synthesis",
  dub_hybrid: "Translate audio · Duration-controlled speech",
};

function GenerationModelRow({ id, generation: g, transcription: t }: {
  id: GenerationModel; generation: AudioGeneration; transcription: Transcription;
}) {
  const [removing, setRemoving] = useState(false);
  const [linkError, setLinkError] = useState("");
  const status = g.statuses[id];
  const working = g.busy === id;
  const blocked = Boolean(g.busy || g.generating);
  const error = g.setupErrors[id];
  const stable = id === "stable_audio";
  const sense = id === "sensevoice";
  const phoneme = id === "phoneme_aligner";
  const translation = id === "translation_qwen_4b";
  const omni = id === "omnivoice_q8";
  const hybrid = id === "dub_hybrid";
  const cpu = sense;
  const title = generationVariantTitles[id];
  return <CatalogRow title={title} description={descriptions[id]} installed={Boolean(status?.installed)}
    status={working ? "Working…" : error ? "Check failed" : status?.installed ? "Installed" : status ? "Not installed" : "Checking…"}
    disabled={blocked} action="Check installation" onAction={() => void g.refresh(id)}
    secondaryActions={status?.hasFiles && !removing && <SecondaryButton className="danger-action" disabled={blocked} onClick={() => setRemoving(true)}>Remove model…</SecondaryButton>}
    primaryActions={<PrimaryButton disabled={blocked || !status} onClick={() => void g.manage(id, false)}>{status?.hasFiles ? "Repair" : "Install"}</PrimaryButton>}>
    <FormRow label="Runtime" help={translation ? "Runs on NVIDIA CUDA when no DeepSeek key is configured." : omni ? "Runs locally on Linux x86-64 using the Vulkan runtime." : hybrid ? "Runs locally on Linux x86-64 using Vulkan with CPU fallback." : sense ? "SenseVoice analyzes source audio on the CPU." : "The verified NVIDIA CUDA runtime for this model variant."}>
      <SelectControl value={cpu ? "cpu" : "cuda"} onChange={() => {}} disabled options={[{ value: cpu ? "cpu" : "cuda", label: cpu ? "CPU" : translation ? "NVIDIA GPU · CUDA 12.8" : omni ? "GPU · Vulkan" : hybrid ? "GPU · Vulkan / CPU" : "NVIDIA GPU · CUDA 12.6" }]} />
    </FormRow>
    <p className="settings-note">{translation ? "Qwen3 4B Instruct · 4-bit · English to Spanish" : omni ? "OmniVoice Q8 · 32 steps · Mono 24 kHz WAV" : hybrid ? "MOSS-TTS v1.5 and CosyVoice 3 · About 11.7 GB" : sense ? "CPU · Broad emotion and speech event tags" : phoneme ? "English · eSpeak NG and Rubber Band system libraries required" : stable ? "FP16 · 8 steps · Batch 1 · English prompts · Stereo 44.1 kHz WAV" : "BF16 · PyTorch SDPA · Batch 1 · Mono 24 kHz WAV"}</p>
    {stable && <section className="audio-generation-access" aria-label="Stable Audio model access">
      <p>Accept the model conditions on Hugging Face. Manage the shared read-only token in Settings → Preferences.</p>
      <SecondaryButton onClick={() => void openUrl("https://huggingface.co/stabilityai/stable-audio-open-small").catch(() => setLinkError("Could not open model conditions."))}>Model conditions</SecondaryButton>
      <small>{t.status?.tokenConfigured ? "Shared Hugging Face token configured" : "Add your Hugging Face read-only token in Settings → Preferences."}</small>
      {linkError && <p role="alert">{linkError}</p>}
    </section>}
    <SettingsPath label="Runtime and model folder" path={status?.path} />
    {working && <div role="status"><p>{g.setupStep || "Preparing model…"}</p><SecondaryButton onClick={g.cancelSetup}>Cancel setup</SecondaryButton></div>}
    {error && <p role="alert">{error}</p>}
    {removing && <section className="runtime-confirmation" aria-label="Confirm model removal">
      <h3>Remove {title}?</h3><p>This variant becomes unavailable for new jobs. Saved audio and projects stay in your output folder.</p>
      <div className="catalog-package-actions"><SecondaryButton autoFocus disabled={blocked} onClick={() => setRemoving(false)}>Cancel</SecondaryButton><SecondaryButton className="danger-action" disabled={blocked} onClick={() => { setRemoving(false); void g.manage(id, true); }}>Remove model</SecondaryButton></div>
    </section>}
  </CatalogRow>;
}

export function AudioGenerationSettings({ generation: g, transcription: t }: { generation: AudioGeneration; transcription: Transcription }) {
  useEffect(() => { void t.refresh(); }, [t.refresh]);
  useEffect(() => { for (const id of [...qwenVariants, "stable_audio", "sensevoice", "phoneme_aligner", "translation_qwen_4b", "omnivoice_q8", "dub_hybrid"] as GenerationModel[]) void g.refresh(id); }, [g.refresh]);
  const count = qwenVariants.filter(id => g.statuses[id]?.installed).length;
  return <>
    <Accordion type="single" collapsible defaultValue="qwen" className="settings-accordion">
      <CatalogFamily value="qwen" title="Qwen3-TTS" description="Preset voices, cloning and voice design" count={`${count}/${qwenVariants.length} installed`}>
        {qwenVariants.map(id => <GenerationModelRow key={id} id={id} generation={g} transcription={t} />)}
      </CatalogFamily>
    </Accordion>
    <GenerationModelRow id="sensevoice" generation={g} transcription={t} />
    <GenerationModelRow id="phoneme_aligner" generation={g} transcription={t} />
    <GenerationModelRow id="stable_audio" generation={g} transcription={t} />
    <GenerationModelRow id="omnivoice_q8" generation={g} transcription={t} />
    <GenerationModelRow id="dub_hybrid" generation={g} transcription={t} />
    <GenerationModelRow id="translation_qwen_4b" generation={g} transcription={t} />
  </>;
}
