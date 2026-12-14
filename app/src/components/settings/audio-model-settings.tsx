import { SettingsPath } from "./settings-path";
import { useEffect, useState } from "react";
import { FormRow, PrimaryButton, SecondaryButton, SelectControl } from "@/components/app-controls";
import { CatalogRow } from "./catalog-tool-row";
import type { AudioModel, BanditDevice, useAudioModels } from "@/hooks/use-audio-models";

const models = ["deepfilter", "bandit"] as const satisfies readonly AudioModel[];

export function AudioModelSettings({ audioModels, preferredDevice }: { audioModels: ReturnType<typeof useAudioModels>; preferredDevice: BanditDevice }) {
  const { statuses, errors, busy, progress, refresh, manage } = audioModels;
  const [selectedDevice, setSelectedDevice] = useState<BanditDevice>();
  const device = selectedDevice ?? preferredDevice;

  useEffect(() => {
    for (const model of models) void refresh(model);
  }, [refresh]);

  return models.map((model) => {
    const status = statuses[model];
    const working = busy === model;
    const ready = status?.installed;
    const changingDevice = model === "bandit" && ready && device !== status?.banditDevice;
    const deviceLabel = device === "cuda" ? "NVIDIA CUDA" : "CPU";
    const state = working ? "Working…" : errors[model] ? "Check failed" : ready ? "Installed" : status?.hasFiles ? "Needs setup" : status ? "Not installed" : "Checking…";

    return (
      <CatalogRow key={model} title={model === "bandit" ? "BANDIT" : "DeepFilterNet"} description={model === "bandit" ? "Separate dialogue, music and effects" : "CPU speech enhancement · Built-in model"}
        fact={model === "bandit" ? "Checkpoint · 447 MB · Shared by CPU and CUDA" : status?.path}
        installed={Boolean(ready)} status={state} action={errors[model] ? "Retry check" : ready ? "Check installation" : undefined}
        secondaryActions={status?.hasFiles && <SecondaryButton className="danger-action" disabled={Boolean(busy)} onClick={() => void manage(model, true)}>Uninstall</SecondaryButton>}
        primaryActions={<PrimaryButton disabled={Boolean(busy) || !status} onClick={() => void manage(model, false, model === "bandit" ? device : undefined)}>
          {changingDevice ? `Set up ${deviceLabel}` : status?.hasFiles ? "Repair" : "Install"}
        </PrimaryButton>}
        disabled={Boolean(busy) || (!status && !errors[model])}
        onAction={() => void (ready || errors[model] ? refresh(model) : manage(model, false, model === "bandit" ? device : undefined))}>
        {model === "bandit" && (
          <FormRow label="Setup device" help="Installs the runtime for this device. Both runtimes can reuse the same checkpoint.">
              <SelectControl
                value={device}
                disabled={Boolean(busy)}
                onChange={(value) => setSelectedDevice(value as BanditDevice)}
                options={[
                  { value: "cpu", label: "CPU" },
                  { value: "cuda", label: "NVIDIA GPU (CUDA 12.6)" },
                ]}
              />
          </FormRow>
        )}
        <div className="catalog-runtime-options">
          {model === "bandit" && <>
            <p>Active runtime · {ready ? (status?.banditDevice === "cuda" ? "NVIDIA CUDA" : "CPU") : "Unavailable"} · Model {status?.modelReady ? "downloaded" : "missing"}</p>
            <p>CPU and NVIDIA CUDA use separate runtimes and share a 447 MB checkpoint.</p>
            <p>Weights by Karn N. Watcharasupat, Chih-Wei Wu, and Iroro Orife. Zenodo DOI 10.5281/zenodo.12701995 · CC BY-SA 4.0.</p>
          </>}
          <SettingsPath label="Runtime folder" path={status?.path} />
        </div>
        {working && <p role="status">{progress?.message ?? "Preparing…"}</p>}
        {errors[model] && <p role="alert">{errors[model]}</p>}
      </CatalogRow>
    );
  });
}
