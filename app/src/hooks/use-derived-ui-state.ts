import { useEffect, useMemo } from "react";
import {
  faceFusionProviderOptions,
  installModelCatalog,
  mergeModelRows,
} from "@/lib/app-options";
import type {
  FaceFusionStatus,
  RealEsrganModel,
  RifeModel,
  ToolStatus,
  ToolStorage,
} from "@/hooks/use-tool-state";

type UseDerivedUiStateArgs = {
  selectedModel: string;
  selectedFrames: number;
  rifeMultiplier: string;
  models: RealEsrganModel[];
  rifeModels: RifeModel[];
  preferredCudaDevice: string;
  faceFusionStatus: FaceFusionStatus | null;
  faceFusionProvider: string;
  setFaceFusionProvider: (value: string) => void;
  tools: ToolStatus | null;
  toolStorage: ToolStorage[];
};

export function useDerivedUiState({
  selectedModel,
  selectedFrames,
  rifeMultiplier,
  models,
  rifeModels,
  preferredCudaDevice,
  faceFusionStatus,
  faceFusionProvider,
  setFaceFusionProvider,
  tools,
  toolStorage,
}: UseDerivedUiStateArgs) {
  const activeModel = models.find((item) => item.name === selectedModel);
  const roughUpscaleEta = selectedFrames ? `${Math.ceil(selectedFrames / 3)}s+` : "Load video first";
  const roughRifeEta = selectedFrames ? `${Math.ceil(selectedFrames * Number(rifeMultiplier || 2) / 12)}s+` : "Load video first";
  const availableFaceFusionProviders = faceFusionStatus?.availableProviders?.length
    ? faceFusionProviderOptions.filter((item) => faceFusionStatus.availableProviders.includes(item.provider))
    : faceFusionProviderOptions;
  const allServicesAvailable = Boolean(tools?.ffmpeg && tools?.ffprobe && tools?.git && tools?.conda && tools?.realesrgan && tools?.rife);
  const storageFor = (key: string) => toolStorage.find((item) => item.key === key);
  const realEsrganModelRows = useMemo(
    () => mergeModelRows(installModelCatalog.realesrgan, models, "Installed Real-ESRGAN model detected locally."),
    [models],
  );
  const rifeModelRows = useMemo(
    () => mergeModelRows(installModelCatalog.rife, rifeModels, "Installed RIFE model detected locally."),
    [rifeModels],
  );
  useEffect(() => {
    if (!availableFaceFusionProviders.length) return;
    if (!availableFaceFusionProviders.some((item) => item.value === faceFusionProvider)) {
      setFaceFusionProvider(availableFaceFusionProviders[0].value);
    }
  }, [availableFaceFusionProviders, faceFusionProvider, setFaceFusionProvider]);

  return {
    activeModel,
    roughUpscaleEta,
    roughRifeEta,
    preferredCudaDevice,
    availableFaceFusionProviders,
    allServicesAvailable,
    storageFor,
    realEsrganModelRows,
    rifeModelRows,
  };
}
