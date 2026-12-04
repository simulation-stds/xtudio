import { matchingDevice } from "@/lib/model-devices";
import { useEffect, useMemo } from "react";
import {
  faceFusionProviderOptions,
  installModelCatalog,
  mergeModelRows,
} from "@/lib/app-options";
import type {
  FaceFusionStatus,
  RealEsrganDevice,
  RealEsrganModel,
  RifeModel,
  ToolStatus,
  ToolStorage,
} from "@/hooks/use-tool-state";

function recommendedRuntimeForDevice(name: string) {
  const lower = name.toLowerCase();
  if (lower.includes("nvidia") || lower.includes("geforce") || lower.includes("rtx") || lower.includes("gtx") || lower.includes("quadro")) {
    return "CUDA";
  }
  if (lower.includes("intel") || lower.includes("arc") || lower.includes("iris") || lower.includes("uhd")) {
    return "OpenVINO";
  }
  if (lower.includes("amd") || lower.includes("radeon")) {
    return "DirectML";
  }
  if (lower.includes("cpu")) {
    return "CPU";
  }
  return "DirectML";
}

type UseDerivedUiStateArgs = {
  selectedModel: string;
  selectedFrames: number;
  rifeMultiplier: string;
  models: RealEsrganModel[];
  rifeModels: RifeModel[];
  devices: RealEsrganDevice[];
  cudaDevices: RealEsrganDevice[];
  preferredModelDevice: string;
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
  devices,
  cudaDevices,
  preferredModelDevice,
  faceFusionStatus,
  faceFusionProvider,
  setFaceFusionProvider,
  tools,
  toolStorage,
}: UseDerivedUiStateArgs) {
  const activeModel = models.find((item) => item.name === selectedModel);
  const roughUpscaleEta = selectedFrames ? `${Math.ceil(selectedFrames / 3)}s+` : "Load video first";
  const roughRifeEta = selectedFrames ? `${Math.ceil(selectedFrames * Number(rifeMultiplier || 2) / 12)}s+` : "Load video first";
  const cudaMatches = cudaDevices.map(device => {
    const match = matchingDevice(device, devices);
    return match && matchingDevice(match, cudaDevices) ? match : undefined;
  });
  const vulkanOnly = devices.filter(device => !cudaMatches.includes(device));
  const detectedDeviceRows = [
    ...cudaDevices.map((device, index) => {
      const match = cudaMatches[index];
      return {
        id: match && match.id === preferredModelDevice ? match.id : device.id,
        name: device.name,
        runtime: match ? "CUDA · Vulkan" : "CUDA",
      };
    }),
    ...vulkanOnly.map(device => ({
      id: device.id,
      name: device.name,
      runtime: /Linux/i.test(navigator.userAgent) ? "Vulkan" : recommendedRuntimeForDevice(device.name),
    })),
    { id: "", name: "CPU", runtime: "CPU" },
  ].map((device, index) => ({ index: index + 1, ...device }));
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
    detectedDeviceRows,
    availableFaceFusionProviders,
    allServicesAvailable,
    storageFor,
    realEsrganModelRows,
    rifeModelRows,
  };
}
