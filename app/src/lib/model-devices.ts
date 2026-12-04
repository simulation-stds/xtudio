import type { SelectOption } from "@/components/app-controls";

export type ModelDevice = {
  id: string;
  name: string;
};

const fallbackGpuIds = ["0", "1"];

export function resolveModelDevice(selectedDevice: string, preferredModelDevice: string) {
  return selectedDevice === "favorite" ? preferredModelDevice.trim() : selectedDevice;
}

export function defaultModelDevice(preferredModelDevice: string) {
  return preferredModelDevice.trim() ? "favorite" : "";
}

export function modelDeviceOptions(devices: ModelDevice[], preferredModelDevice: string, includeCpu = false): SelectOption[] {
  const detectedIds = new Set(devices.map((device) => device.id));
  const favoriteLabel = preferredModelDevice.trim()
    ? `Favourite - GPU ${preferredModelDevice.trim()}`
    : "Favourite - Auto";
  const options: SelectOption[] = [
    { value: "", label: "Auto" },
    { value: "favorite", label: favoriteLabel },
  ];

  if (includeCpu) {
    options.push({ value: "-1", label: "CPU" });
  }

  options.push(
    ...devices.map((device) => ({
      value: device.id,
      label: `GPU ${device.id} - ${device.name}`,
    })),
  );

  options.push(
    ...fallbackGpuIds
      .filter((id) => !detectedIds.has(id))
      .map((id) => ({
        value: id,
        label: `GPU ${id}`,
      })),
  );

  return options;
}

export function matchingDevice(device: ModelDevice, others: ModelDevice[]) {
  // Vulkan and CUDA can enumerate the same physical GPU in different orders.
  const matches = others.filter(item => item.name.trim().toLowerCase() === device.name.trim().toLowerCase());
  return matches.length === 1 ? matches[0] : undefined;
}

export function cudaPreference(preferred: string, vulkan: ModelDevice[], cuda: ModelDevice[]) {
  if (cuda.some(device => device.id === preferred)) return preferred;
  const legacy = vulkan.find(device => device.id === preferred);
  if (!legacy) return "";
  const match = matchingDevice(legacy, cuda);
  return match && matchingDevice(match, vulkan) ? match.id : "";
}

export function vulkanPreference(preferred: string, vulkan: ModelDevice[], cuda: ModelDevice[]) {
  if (!preferred.startsWith("GPU-")) return preferred;
  const selected = cuda.find(device => device.id === preferred);
  if (!selected) return "";
  const match = matchingDevice(selected, vulkan);
  return match && matchingDevice(match, cuda) ? match.id : "";
}

export function cudaDeviceOptions(devices: ModelDevice[], preferred: string, includeCpu = false): SelectOption[] {
  const preferredDevice = devices.find(device => device.id === preferred);
  const options = [
    { value: "", label: "Auto" },
    { value: "favorite", label: preferredDevice ? `Preferred GPU - ${preferredDevice.name}` : "Use default device" },
    ...devices.map(device => ({ value: device.id, label: device.name })),
  ];
  if (includeCpu) options.push({ value: "-1", label: "CPU" });
  return options;
}
