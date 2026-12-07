import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  FormRow,
  PrimaryButton,
  SecondaryButton,
  SelectControl,
} from "@/components/app-controls";
import { CatalogRow } from "./catalog-tool-row";
import { SettingsPath } from "./settings-path";
import {
  generationModels,
  type AudioGeneration,
  type GenerationModel,
} from "@/hooks/use-audio-generation";
import type { Transcription } from "@/hooks/use-transcription";

export function AudioGenerationSettings({
  generation: g,
  transcription: t,
}: {
  generation: AudioGeneration;
  transcription: Transcription;
}) {
  const [credentialError, setCredentialError] = useState("");
  useEffect(() => { void t.refresh(); }, [t.refresh]);
  const model = g.managedModel === "stable_audio" ? "qwen_06" : g.managedModel;
  useEffect(() => {
    void g.refresh(model);
    void g.refresh("stable_audio");
  }, [g.refresh, model]);
  return ([model, "stable_audio"] as GenerationModel[]).map((id) => {
    const status = g.statuses[id];
    const busy = g.busy === id;
    const stable = id === "stable_audio";
    const error = g.setupErrors[id];
    const blocked = Boolean(g.busy || g.generating);
    return (
      <CatalogRow
        key={stable ? "stable" : "qwen"}
        title={stable ? "Stable Audio Open Small" : "Qwen3-TTS"}
        description={
          stable
            ? "Sound effects · Up to 11 s"
            : "Voice generation · Preset, clone and design"
        }
        installed={Boolean(status?.installed)}
        status={
          busy
            ? "Working…"
            : error
              ? "Check failed"
              : status?.installed
                ? "Installed"
                : status
                  ? "Not installed"
                  : "Checking…"
        }
        primaryActions={
          <PrimaryButton
            disabled={blocked || !status}
            onClick={() => void g.manage(id, false)}
          >
            {status?.hasFiles ? "Repair" : "Install"}
          </PrimaryButton>
        }
        secondaryActions={
          status?.hasFiles && (
            <SecondaryButton
              className="danger-action"
              disabled={blocked}
              onClick={() => void g.manage(id, true)}
            >
              Uninstall
            </SecondaryButton>
          )
        }
        action="Check installation"
        disabled={blocked}
        onAction={() => void g.refresh(id)}
      >
        {!stable && (
          <FormRow
            label="Model variant"
            help="Each variant is installed on demand. Start with the tested 0.6B preset model."
          >
            <SelectControl
              value={model}
              disabled={blocked}
              onChange={(value) => g.setManagedModel(value as GenerationModel)}
              options={Object.entries(generationModels)
                .filter(([key]) => key !== "stable_audio")
                .map(([value, label]) => ({ value, label }))}
            />
          </FormRow>
        )}
        <FormRow
          label="Runtime"
          help="Use the tested NVIDIA CUDA runtime for local audio generation."
        >
          <SelectControl
            value="cuda"
            onChange={() => {}}
            disabled
            options={[{ value: "cuda", label: "NVIDIA GPU · CUDA 12.6" }]}
          />
        </FormRow>
        <p className="settings-note">
          {stable
            ? "FP16 · 8 steps · Batch 1 · English prompts · Stereo 44.1 kHz WAV"
            : "BF16 · PyTorch SDPA · Batch 1 · Mono 24 kHz WAV"}
        </p>
        {!stable && (
          <p className="settings-note">
            0.6B CustomVoice supports presets. Instructions need 1.7B
            CustomVoice; cloning uses Base; voice design uses 1.7B VoiceDesign.
          </p>
        )}
        {stable && (
          <section
            className="audio-generation-access"
            aria-label="Stable Audio model access"
          >
            <p>
              Accept the model conditions on Hugging Face, then save a read
              token. This shares the secure credential already used by WhisperX.
            </p>
            <div className="catalog-package-actions">
              <SecondaryButton
                onClick={() =>
                  void openUrl(
                    "https://huggingface.co/stabilityai/stable-audio-open-small",
                  ).catch(() =>
                    setCredentialError("Could not open model conditions."),
                  )
                }
              >
                Model conditions
              </SecondaryButton>
            </div>
            <small>{t.status?.tokenConfigured ? "Shared Hugging Face token configured" : "Add your Hugging Face read token in Settings → Preferences."}</small>
            {credentialError && <p role="alert">{credentialError}</p>}
          </section>
        )}
        <SettingsPath label="Runtime and model folder" path={status?.path} />
        {busy && (
          <div role="status">
            <p>{g.setupStep || "Preparing model…"}</p>
            <SecondaryButton onClick={g.cancelSetup}>
              Cancel setup
            </SecondaryButton>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
      </CatalogRow>
    );
  });
}
