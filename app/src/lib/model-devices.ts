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

export type ProcessingDevice = ModelDevice & { runtime: string; vulkan?: string; cuda?: string };
type DeviceSettings = { preferredModelDevice: string; processingDevicePriority: string[] };

const cpuId = "";
const softwareVulkan = /llvmpipe|lavapipe|swiftshader|software rasterizer/i;

export function processingDevices(vulkan: ModelDevice[], cuda: ModelDevice[], cpuName = "CPU"): ProcessingDevice[] {
  const claimed = new Set<ModelDevice>();
  const nvidia = cuda.map(device => {
    const candidate = matchingDevice(device, vulkan);
    const match = candidate && matchingDevice(candidate, cuda) ? candidate : undefined;
    if (match) claimed.add(match);
    return { ...device, cuda: device.id, vulkan: match?.id, runtime: match ? "CUDA · Vulkan" : "CUDA" };
  });
  const remaining = vulkan.filter(device => !claimed.has(device)).map(device => ({
    ...device, vulkan: device.id, runtime: softwareVulkan.test(device.name) ? "Software Vulkan" : "Vulkan",
  }));
  return [...nvidia, ...remaining.filter(device => device.runtime === "Vulkan"),
    { id: cpuId, name: cpuName || "CPU", runtime: "CPU" },
    ...remaining.filter(device => device.runtime === "Software Vulkan")];
}

export function processingDeviceOrder(settings: DeviceSettings, devices: ProcessingDevice[]) {
  const saved = settings.processingDevicePriority.length
    ? settings.processingDevicePriority
    : [settings.preferredModelDevice];
  const canonical = saved.map(id => {
    if (id === "-1") return cpuId;
    if (devices.some(device => device.id === id)) return id;
    return devices.find(device => device.vulkan === id)?.id ?? id;
  });
  return [...new Set([...canonical, ...devices.map(device => device.id)])];
}

export function nextDeviceInOrder(order: string[], devices: ProcessingDevice[], id: string, direction: -1 | 1) {
  const visible = new Set(devices.map(device => device.id));
  const orderIndex = order.indexOf(id);
  if (orderIndex < 0) return order;
  let next = orderIndex + direction;
  while (next >= 0 && next < order.length && !visible.has(order[next])) next += direction;
  if (next < 0 || next >= order.length) return order;
  const reordered = [...order];
  [reordered[orderIndex], reordered[next]] = [reordered[next], reordered[orderIndex]];
  return reordered;
}

export function backendDevice(order: string[], devices: ProcessingDevice[], backend: "cuda" | "vulkan", supportsCpu = false) {
  for (const id of order) {
    if (id === cpuId && supportsCpu) return "-1";
    const candidate = devices.find(device => device.id === id)?.[backend];
    if (candidate) return candidate;
  }
  return supportsCpu ? "-1" : "";
}

export function whisperxDeviceOrder(order: string[], devices: ProcessingDevice[]) {
  return order.flatMap(id => {
    if (id === cpuId || id.startsWith("GPU-")) return [id];
    const cuda = devices.find(device => device.id === id)?.cuda;
    return cuda ? [cuda] : [];
  });
}
