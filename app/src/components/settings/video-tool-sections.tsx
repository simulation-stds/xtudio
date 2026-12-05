import { LinuxVideoRuntimeSettings } from "./linux-video-runtime-settings";
import { SettingsPath } from "./settings-path";
import { useContext } from "react";
import { CatalogFamily, CatalogNavigation, CatalogRow, CatalogToolRow } from "./catalog-tool-row";
import { ToolCheckContext } from "./tool-check-context";
import { RealEsrganRuntimeSettings } from "@/components/settings/realesrgan-runtime-settings";
import { FieldLabel, PrimaryButton, SecondaryButton } from "@/components/app-controls";
import { ModelRows } from "@/components/settings/model-rows";
import { SidebarAlert } from "@/components/sidebar-alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { FaceFusionStatus, Flux2Status, ToolStatus, ToolStorage, Wan21Status, Wan22Status } from "@/hooks/use-tool-state";
import type { ModelSettingsRow, ModelTool } from "@/lib/app-options";
import { Download, RefreshCw, Trash2 } from "lucide-react";

type ModelToolSectionProps = {
  tools: ToolStatus | null;
  rows: ModelSettingsRow[];
  basicModel: string;
  hasModels: boolean;
  isUpdating: boolean;
  hasUpdate: boolean;
  storageFor: (key: string) => ToolStorage | undefined;
  onDeleteModel: (tool: ModelTool, model: string) => void;
  onDeleteAllModels: (tool: ModelTool) => void;
  onInstallModel: (model: string) => void;
  errors: Record<string, string>;
  onRepairRuntime?: () => void;
};

export function ModelFamilySection({ tool, tools, rows, basicModel, hasModels, isUpdating, hasUpdate, storageFor,
  onDeleteModel, onDeleteAllModels, onInstallModel, errors, onRepairRuntime,
}: ModelToolSectionProps & { tool: ModelTool }) {
  const title = tool === "rife" ? "RIFE" : "Real-ESRGAN";
  const canInstall = tool !== "rife" || /Windows|Linux/i.test(navigator.userAgent);
  const modelActions = <>
    {tool === "rife" && hasModels && <SecondaryButton className="danger-action" disabled={isUpdating} onClick={() => onDeleteAllModels(tool)}>Remove all models</SecondaryButton>}
  </>;
  return <CatalogFamily value={tool} title={title} description={tool === "rife" ? "Frame interpolation · Shared runtime, individual models" : "Video upscaling · Shared Vulkan runtime, individual models"}
    updateAvailable={hasUpdate && hasModels} count={rows.filter(row => row.installed).length + "/" + rows.length + " installed"}>
    <ModelRows tool={tool} rows={rows} basicModel={basicModel} busy={isUpdating} onDeleteModel={onDeleteModel} onDownloadModel={onInstallModel} errors={errors} canInstall={canInstall} />
    <CatalogRow title={title + " runtime"} description="Shared runtime and models" installed={Boolean(tools?.[tool])}
      status={tools?.[tool] ? "Installed" : "Not installed"} updateAvailable={hasUpdate && hasModels} primaryActions={tool === "rife" && modelActions}>
        {tool === "realesrgan" && errors["realesrgan-runtime"] && <SidebarAlert severity="failure" title="Runtime repair failed">
          <p>{errors["realesrgan-runtime"]}</p>
        </SidebarAlert>}
        {tool === "realesrgan" && <RealEsrganRuntimeSettings modelActions={modelActions} models={rows} installing={isUpdating} onRepair={onRepairRuntime ?? (() => {})} />}
        {tool === "rife" && /Linux/i.test(navigator.userAgent) && <LinuxVideoRuntimeSettings tool="rife" />}
        {tool === "rife" && !/Linux/i.test(navigator.userAgent) && tools?.[tool] && <code>{tools[tool]}</code>}
        {storageFor(tool)?.currentLabel && <p>Storage · {storageFor(tool)?.currentLabel}</p>}
    </CatalogRow>
  </CatalogFamily>;
}

export function FaceFusionToolSection({
  faceFusionStatus,
  faceFusionRuntime,
  isUpdatingFaceFusion,
  updateError,
  hasUpdate,
  onUpdateFaceFusion,
  onSetFaceFusionRuntime,
}: {
  faceFusionStatus: FaceFusionStatus | null;
  faceFusionRuntime: string;
  isUpdatingFaceFusion: boolean;
  updateError: string;
  hasUpdate: boolean;
  onUpdateFaceFusion: () => void;
  onSetFaceFusionRuntime: (runtime: string) => void;
}) {
  const navigation = useContext(CatalogNavigation);
  if (/Linux/i.test(navigator.userAgent)) {
    return <CatalogRow storageKey="facefusion" title="FaceFusion" description="Face swap and enhancement" installed={faceFusionStatus?.state === "installed"}
      status={faceFusionStatus?.state === "installed" ? "Installed" : "Not installed"} fact="Linux · Managed Python · ONNX Runtime">
      <label><FieldLabel help="Choose which verified runtime backend processes faces on this system.">Execution provider</FieldLabel>
        <Select value={faceFusionRuntime} onValueChange={onSetFaceFusionRuntime}>
          <SelectTrigger className="settings-select-trigger"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="default">CPU</SelectItem><SelectItem value="cuda">CUDA · NVIDIA</SelectItem><SelectItem value="openvino">OpenVINO · Intel</SelectItem></SelectContent>
        </Select>
      </label>
      <LinuxVideoRuntimeSettings tool="facefusion" provider={faceFusionRuntime} onProviderChange={onSetFaceFusionRuntime} />
    </CatalogRow>;
  }
  const faceFusionInstalled = faceFusionStatus?.state === "installed";
  return (
    <CatalogToolRow tool="facefusion" title="FaceFusion" description="Face swap and enhancement" detailDescription="Swap or enhance faces in a video." installed={faceFusionInstalled}
      fact="Provider · ONNX Runtime" customSetup busy={isUpdatingFaceFusion} onInstall={onUpdateFaceFusion} updateAvailable={hasUpdate}
      primaryActions={<>
        {navigation && <SecondaryButton onClick={() => navigation.openRuntime("gpu")}>Check GPU libraries</SecondaryButton>}
        {faceFusionInstalled && hasUpdate && !updateError && (
          <SecondaryButton disabled={isUpdatingFaceFusion} onClick={onUpdateFaceFusion}><RefreshCw className="app-icon" />
            {isUpdatingFaceFusion ? "Updating…" : "Update"}
          </SecondaryButton>
        )}
        {!faceFusionInstalled && !updateError && <PrimaryButton disabled={isUpdatingFaceFusion} onClick={onUpdateFaceFusion}>
          {isUpdatingFaceFusion ? "Setting up…" : "Set up FaceFusion"}
        </PrimaryButton>}
      </>}>
      <div className="settings-grid compact-settings">
        <label>
          <FieldLabel help="DirectML is the best Windows default and works broadly with AMD, NVIDIA, and Intel GPUs. CUDA is NVIDIA-only and usually fastest when CUDA is set up. OpenVINO is best for Intel hardware. CPU / Default is slow but the least hardware-specific fallback.">Execution provider</FieldLabel>
          <Select value={faceFusionRuntime} onValueChange={onSetFaceFusionRuntime}>
            <SelectTrigger className="settings-select-trigger">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="settings-select-content" position="popper" side="bottom" align="start" sideOffset={4}>
              <SelectItem value="directml">DirectML</SelectItem>
              <SelectItem value="cuda">CUDA</SelectItem>
              <SelectItem value="openvino">OpenVINO</SelectItem>
              <SelectItem value="default">CPU / Default</SelectItem>
            </SelectContent>
          </Select>
        </label>
      </div>
      <dl className="settings-package-facts"><dt>Windows CUDA</dt><dd>CUDA 12.x + cuDNN 9</dd></dl>
      <p>{faceFusionStatus?.providerWarning || "Choose DirectML or CPU if Windows CUDA libraries are unavailable."}</p>
      {updateError && (
        <SidebarAlert severity="failure" title={faceFusionInstalled ? "Couldn’t update FaceFusion" : "Couldn’t set up FaceFusion"}
          actions={<SecondaryButton type="button" onClick={onUpdateFaceFusion}>Retry</SecondaryButton>}>
          <p>{updateError}</p>
        </SidebarAlert>
      )}
    </CatalogToolRow>
  );
}

export function Flux2ToolSection({ flux2Status, hasConda, setupError, isUpdatingFlux2, hasFlux2Update, storageFor, onUpdateFlux2 }: {
  flux2Status: Flux2Status | null;
  hasConda: boolean;
  setupError?: string;
  isUpdatingFlux2: boolean;
  hasFlux2Update: boolean;
  storageFor: (key: string) => ToolStorage | undefined;
  onUpdateFlux2: () => void;
}) {
  const navigation = useContext(CatalogNavigation);
  const checks = useContext(ToolCheckContext);
  const installed = flux2Status?.state === "installed";
  const requiresConda = flux2Status?.requiresConda ?? true;
  const needsConda = requiresConda && checks?.checks.conda === "checked" && !hasConda && !flux2Status?.runtimeReady;
  return (
    <CatalogToolRow tool="flux2" title="FLUX.2" description="Local image generation"
      fact={`${requiresConda ? "Conda environment" : "Managed Python runtime"} · Weights download on first use`}
      customSetup installed={installed} busy={isUpdatingFlux2} onInstall={onUpdateFlux2} updateAvailable={hasFlux2Update}
      primaryActions={<>
        {needsConda && navigation ? <PrimaryButton onClick={() => navigation.openRuntime("environments", "Miniforge")}>Set up Miniforge</PrimaryButton>
          : (!installed || hasFlux2Update || setupError) && <PrimaryButton disabled={isUpdatingFlux2 || !flux2Status || requiresConda && !hasConda && !flux2Status.runtimeReady} onClick={onUpdateFlux2}>
            {isUpdatingFlux2 ? "Setting up…" : setupError ? "Retry setup" : installed ? "Update" : "Install environment"}
          </PrimaryButton>}
      </>}>
      {needsConda && <SidebarAlert severity="setup" title="Conda is required"><p>Set up Miniforge, then return here to install the image generation environment.</p></SidebarAlert>}
      {setupError && <SidebarAlert severity="failure" title="FLUX.2 setup failed"><p>{setupError}</p></SidebarAlert>}
      <dl className="settings-package-facts">
        <dt>Environment folder</dt><dd>{flux2Status?.toolPath || "Checking…"}</dd>
        <dt>Model cache</dt><dd>{flux2Status?.cachePath || "Checking…"}</dd>
        <dt>Estimated storage</dt><dd>{storageFor("flux2")?.estimatedInstallLabel || flux2Status?.estimatedInstallLabel || "12–30 GB, including cached weights"}</dd>
      </dl>
      <p>Model weights download the first time you generate an image.</p>
      {flux2Status?.runtimeReady && <p role="status">{flux2Status.cudaLabel || flux2Status.message}</p>}
    </CatalogToolRow>
  );
}

export function Wan22ToolSection({
  wan22Status,
  setupError,
  isUpdatingWan22,
  hasWan22Update,
  storageFor,
  onUpdateWan22,
  onDeleteWan22,
}: {
  wan22Status: Wan22Status | null;
  setupError?: string;
  isUpdatingWan22: boolean;
  hasWan22Update: boolean;
  storageFor: (key: string) => ToolStorage | undefined;
  onUpdateWan22: () => void;
  onDeleteWan22: () => void;
}) {
  const state = wan22Status?.state || "missing";
  const installed = state === "installed";
  const setupLabel = state === "needs_setup" ? "Set Up" : "Download";
  const summary = installed
    ? `Tool folder: ${storageFor("wan22")?.currentLabel || wan22Status?.currentSizeLabel || "0 B"}`
    : `Estimated: ${storageFor("wan22")?.estimatedInstallLabel || wan22Status?.estimatedInstallLabel || "~25-60 GB"}`;
  const runtimeVersions = [
    wan22Status?.torchVersion ? `torch ${wan22Status.torchVersion}` : "",
    wan22Status?.diffusersVersion ? `diffusers ${wan22Status.diffusersVersion}` : "",
    wan22Status?.transformersVersion ? `transformers ${wan22Status.transformersVersion}` : "",
    wan22Status?.accelerateVersion ? `accelerate ${wan22Status.accelerateVersion}` : "",
  ].filter(Boolean);

  return (
    <CatalogToolRow tool="wan22" title="Wan 2.2 · TI2V-5B" description="Text or image to video" installed={installed}
      customSetup busy={isUpdatingWan22} onInstall={onUpdateWan22} updateAvailable={hasWan22Update}
      secondaryActions={installed && <SecondaryButton className="danger-action" disabled={isUpdatingWan22} onClick={onDeleteWan22}><Trash2 />Uninstall</SecondaryButton>}
      primaryActions={<PrimaryButton disabled={isUpdatingWan22} onClick={onUpdateWan22}>
        {installed ? <RefreshCw /> : <Download />}
        {isUpdatingWan22 ? "Setting up…" : setupError ? "Retry setup" : installed ? (hasWan22Update ? "Update" : "Repair / Update") : setupLabel}
      </PrimaryButton>}>
      {setupError && <SidebarAlert severity="failure" title="Wan 2.2 setup failed"><p>{setupError}</p></SidebarAlert>}
      <p>{summary}</p>
      <p>Wan2.2 TI2V-5B generates short local videos from a prompt, with an optional image reference for image-to-video.</p>
      <p className="settings-note">{wan22Status?.managedRuntime
        ? "For low-memory GPUs, keep Offload model and T5 on CPU enabled in the Video workspace."
        : "Use an NVIDIA CUDA GPU for practical generation. Low-VRAM settings are enabled by default in the Video workspace."}</p>
      <p className="settings-note">{wan22Status?.message || "Status unavailable."}</p>
      <div className="tool-component-row">
        <div>
          <span className="model-title-row">
            <strong>Python runtime</strong>
            <span className={`status-chip ${wan22Status?.runtimeReady ? "installed" : "missing"}`}>
              {wan22Status?.runtimeReady ? "Ready" : "Needs setup"}
            </span>
            <span className={`status-chip ${wan22Status?.modelReady ? "installed" : "missing"}`}>
              {wan22Status?.modelReady ? "Model" : "No model"}
            </span>
            <span className={`status-chip ${wan22Status?.cudaReady ? "installed" : "missing"}`}>
              {wan22Status?.cudaReady ? "CUDA" : "No CUDA"}
            </span>
            <span className={`status-chip ${(wan22Status?.runtimeReady && wan22Status.managedRuntime) || wan22Status?.flashAttnReady ? "installed" : "update"}`}>
              {wan22Status?.managedRuntime ? "PyTorch attention" : wan22Status?.flashAttnReady ? "Flash attention" : "No flash attention"}
            </span>
          </span>
          <span>{runtimeVersions.length ? runtimeVersions.join(" | ") : "PyTorch, Diffusers, Transformers, Accelerate, and Wan runtime packages will be installed into the Wan2.2 environment."}</span>
        </div>
      </div>
      {wan22Status?.flashAttnMessage && !wan22Status.managedRuntime && !wan22Status.flashAttnReady && (
        <p className="settings-note">Flash attention warning: {wan22Status.flashAttnMessage}</p>
      )}
      <div className="settings-paths">
        <SettingsPath label="Repository" path={wan22Status?.repoPath} />
        <SettingsPath label="Model" model path={wan22Status?.modelPath} />
        <SettingsPath label="Model cache" model path={wan22Status?.cachePath} />
      </div>
    </CatalogToolRow>
  );
}

export function Wan21ToolSection({
  wan21Status,
  setupError,
  isUpdatingWan21,
  hasWan21Update,
  storageFor,
  onUpdateWan21,
  onDeleteWan21,
}: {
  wan21Status: Wan21Status | null;
  setupError?: string;
  isUpdatingWan21: boolean;
  hasWan21Update: boolean;
  storageFor: (key: string) => ToolStorage | undefined;
  onUpdateWan21: () => void;
  onDeleteWan21: () => void;
}) {
  const state = wan21Status?.state || "missing";
  const installed = state === "installed";
  const setupLabel = state === "needs_setup" ? "Set Up" : "Download";
  const summary = installed
    ? `Tool folder: ${storageFor("wan21")?.currentLabel || wan21Status?.currentSizeLabel || "0 B"}`
    : `Estimated: ${storageFor("wan21")?.estimatedInstallLabel || wan21Status?.estimatedInstallLabel || "~10-25 GB"}`;
  const runtimeVersions = [
    wan21Status?.torchVersion ? `torch ${wan21Status.torchVersion}` : "",
    wan21Status?.diffusersVersion ? `diffusers ${wan21Status.diffusersVersion}` : "",
    wan21Status?.transformersVersion ? `transformers ${wan21Status.transformersVersion}` : "",
    wan21Status?.accelerateVersion ? `accelerate ${wan21Status.accelerateVersion}` : "",
  ].filter(Boolean);

  return (
    <CatalogToolRow tool="wan21" title="Wan 2.1 · T2V-1.3B" description="Text to video · 480p" installed={installed}
      customSetup busy={isUpdatingWan21} onInstall={onUpdateWan21} updateAvailable={hasWan21Update}
      secondaryActions={installed && <SecondaryButton className="danger-action" disabled={isUpdatingWan21} onClick={onDeleteWan21}><Trash2 />Uninstall</SecondaryButton>}
      primaryActions={<PrimaryButton disabled={isUpdatingWan21} onClick={onUpdateWan21}>
        {installed ? <RefreshCw /> : <Download />}
        {isUpdatingWan21 ? "Setting up…" : setupError ? "Retry setup" : installed ? (hasWan21Update ? "Update" : "Repair / Update") : setupLabel}
      </PrimaryButton>}>
      {setupError && <SidebarAlert severity="failure" title="Wan 2.1 setup failed"><p>{setupError}</p></SidebarAlert>}
      <p>{summary}</p>
      <p>Wan2.1 T2V-1.3B generates prompt-only local videos at 480p. It is kept separate from Wan2.2 because it uses its own runtime, model, and lower-memory generation path.</p>
      <p className="settings-note">Use an NVIDIA CUDA GPU for practical generation. Conservative offload settings are enabled by default in the Video workspace.</p>
      <p className="settings-note">{wan21Status?.message || "Status unavailable."}</p>
      <div className="tool-component-row">
        <div>
          <span className="model-title-row">
            <strong>Python runtime</strong>
            <span className={`status-chip ${wan21Status?.runtimeReady ? "installed" : "missing"}`}>
              {wan21Status?.runtimeReady ? "Ready" : "Needs setup"}
            </span>
            <span className={`status-chip ${wan21Status?.modelReady ? "installed" : "missing"}`}>
              {wan21Status?.modelReady ? "Model" : "No model"}
            </span>
            <span className={`status-chip ${wan21Status?.cudaReady ? "installed" : "missing"}`}>
              {wan21Status?.cudaReady ? "CUDA" : "No CUDA"}
            </span>
            <span className={`status-chip ${(wan21Status?.runtimeReady && wan21Status.managedRuntime) || wan21Status?.flashAttnReady ? "installed" : "update"}`}>
              {wan21Status?.managedRuntime ? "PyTorch attention" : wan21Status?.flashAttnReady ? "Flash attention" : "No flash attention"}
            </span>
          </span>
          <span>{runtimeVersions.length ? runtimeVersions.join(" | ") : "PyTorch, Diffusers, Transformers, Accelerate, and Wan runtime packages will be installed into the Wan2.1 environment."}</span>
        </div>
      </div>
      {wan21Status?.flashAttnMessage && !wan21Status.managedRuntime && !wan21Status.flashAttnReady && (
        <p className="settings-note">Flash attention warning: {wan21Status.flashAttnMessage}</p>
      )}
      <div className="settings-paths">
        <SettingsPath label="Repository" path={wan21Status?.repoPath} />
        <SettingsPath label="Model" model path={wan21Status?.modelPath} />
        <SettingsPath label="Model cache" model path={wan21Status?.cachePath} />
      </div>
    </CatalogToolRow>
  );
}
