import { MuseTalkSettings } from "./musetalk-settings";
import { SettingsPath } from "./settings-path";
import type { ReactNode } from "react";
import { CatalogFamily, CatalogToolRow } from "./catalog-tool-row";
import { SecondaryButton } from "@/components/app-controls";
import { FaceFusionToolSection, Flux2ToolSection, ModelFamilySection, Wan21ToolSection, Wan22ToolSection } from "@/components/settings/video-tool-sections";
import { FlashVsrRuntimeSettings } from "@/components/settings/flashvsr-runtime-settings";
import { Accordion } from "@/components/ui/accordion";
import type { FaceFusionStatus, Flux2Status, ToolStatus, ToolStorage, Wan21Status, Wan22Status } from "@/hooks/use-tool-state";
import { imageCodecToolCatalog, type ImageCodecTool, type ModelSettingsRow, type ModelTool } from "@/lib/app-options";
import { Trash2 } from "lucide-react";

type VideoSettingsProps = {
  tools: ToolStatus | null;
  expandedTool: string;
  realEsrganModelRows: ModelSettingsRow[];
  rifeModelRows: ModelSettingsRow[];
  basicRealEsrganModel: string;
  basicRifeModel: string;
  hasRealEsrganModels: boolean;
  hasRifeModels: boolean;
  isUpdatingEsrgan: boolean;
  isUpdatingRife: boolean;
  isUpdatingFaceFusion: boolean;
  faceFusionUpdateError: string;
  isUpdatingWan21: boolean;
  isUpdatingWan22: boolean;
  hasRealEsrganUpdate: boolean;
  hasRifeUpdate: boolean;
  hasFaceFusionUpdate: boolean;
  hasWan21Update: boolean;
  hasWan22Update: boolean;
  faceFusionStatus: FaceFusionStatus | null;
  wan21Status: Wan21Status | null;
  wan22Status: Wan22Status | null;
  faceFusionRuntime: string;
  storageFor: (key: string) => ToolStorage | undefined;
  onSetExpandedTool: (value: string) => void;
  onDeleteModel: (tool: ModelTool, model: string) => void;
  onDeleteAllModels: (tool: ModelTool) => void;
  onUpdateRealEsrgan: (model?: string) => void;
  onUpdateRife: (model: string) => void;
  modelSetupErrors: Record<string, string>;
  onUpdateFaceFusion: () => void;
  onUpdateWan21: () => void;
  onDeleteWan21: () => void;
  onUpdateWan22: () => void;
  onDeleteWan22: () => void;
  onSetFaceFusionRuntime: (runtime: string) => void;
};

export function VideoSettings({
  tools,
  expandedTool,
  realEsrganModelRows,
  rifeModelRows,
  basicRealEsrganModel,
  basicRifeModel,
  hasRealEsrganModels,
  hasRifeModels,
  isUpdatingEsrgan,
  isUpdatingRife,
  isUpdatingFaceFusion,
  faceFusionUpdateError,
  isUpdatingWan21,
  isUpdatingWan22,
  hasRealEsrganUpdate,
  hasRifeUpdate,
  hasFaceFusionUpdate,
  hasWan21Update,
  hasWan22Update,
  faceFusionStatus,
  wan21Status,
  wan22Status,
  faceFusionRuntime,
  storageFor,
  onSetExpandedTool,
  onDeleteModel,
  onDeleteAllModels,
  onUpdateRealEsrgan,
  onUpdateRife,
  modelSetupErrors,
  onUpdateFaceFusion,
  onUpdateWan21,
  onDeleteWan21,
  onUpdateWan22,
  onDeleteWan22,
  onSetFaceFusionRuntime,
}: VideoSettingsProps) {
  const wanInstalled = [wan21Status, wan22Status].filter(status => status?.state === "installed").length;
  return (
    <Accordion type="single" collapsible value={expandedTool} onValueChange={onSetExpandedTool} className="settings-accordion">
      <CatalogFamily value="wan" title="WAN" description="Video generation · Separate environments for 2.1 and 2.2" updateAvailable={(hasWan21Update && wan21Status?.state === "installed") || (hasWan22Update && wan22Status?.state === "installed")} count={`${wanInstalled}/2 installed`}>

          <Wan21ToolSection
            wan21Status={wan21Status}
            setupError={modelSetupErrors.wan21}
            isUpdatingWan21={isUpdatingWan21}
            hasWan21Update={hasWan21Update}
            storageFor={storageFor}
            onUpdateWan21={onUpdateWan21}
            onDeleteWan21={onDeleteWan21} />
          <Wan22ToolSection
            wan22Status={wan22Status}
            setupError={modelSetupErrors.wan22}
            isUpdatingWan22={isUpdatingWan22}
            hasWan22Update={hasWan22Update}
            storageFor={storageFor}
            onUpdateWan22={onUpdateWan22}
            onDeleteWan22={onDeleteWan22} />
      </CatalogFamily>
      <ModelFamilySection tool="rife"
        tools={tools}
        rows={rifeModelRows}
        basicModel={basicRifeModel}
        hasModels={hasRifeModels}
        isUpdating={isUpdatingRife}
        hasUpdate={hasRifeUpdate}
        storageFor={storageFor}
        onDeleteModel={onDeleteModel}
        onDeleteAllModels={onDeleteAllModels}
        onInstallModel={onUpdateRife}
        errors={modelSetupErrors} />
      <ModelFamilySection tool="realesrgan"
        tools={tools}
        rows={realEsrganModelRows}
        basicModel={basicRealEsrganModel}
        hasModels={hasRealEsrganModels}
        isUpdating={isUpdatingEsrgan}
        hasUpdate={hasRealEsrganUpdate}
        storageFor={storageFor}
        onDeleteModel={onDeleteModel}
        onDeleteAllModels={onDeleteAllModels}
        onInstallModel={onUpdateRealEsrgan}
        onRepairRuntime={() => onUpdateRealEsrgan()}
        errors={modelSetupErrors} />
      <CatalogFamily value="flashvsr" title="FlashVSR" description="Multi-frame video restoration" count={tools?.flashvsr ? "1/1 installed" : "0/1 installed"}>
        <FlashVsrRuntimeSettings path={tools?.flashvsr} />
      </CatalogFamily>
      <MuseTalkSettings />
      <FaceFusionToolSection
        faceFusionStatus={faceFusionStatus}
        faceFusionRuntime={faceFusionRuntime}
        isUpdatingFaceFusion={isUpdatingFaceFusion}
        updateError={faceFusionUpdateError}
        hasUpdate={hasFaceFusionUpdate}
        onUpdateFaceFusion={onUpdateFaceFusion}
        onSetFaceFusionRuntime={onSetFaceFusionRuntime} />
    </Accordion>
  );
}

export function ImageModelSettings({
  vosrSettings,
  tools,
  flux2Status,
  flux2SetupError,
  isUpdatingFlux2,
  hasFlux2Update,
  updatingImageCodecTool,
  imageCodecUpdates,
  storageFor,
  onUpdateFlux2,
  onUpdateImageCodecTool,
  onDeleteImageCodecTool,
}: {
  vosrSettings: ReactNode;
  tools: ToolStatus | null;
  flux2Status: Flux2Status | null;
  flux2SetupError?: string;
  isUpdatingFlux2: boolean;
  hasFlux2Update: boolean;
  updatingImageCodecTool: ImageCodecTool | "";
  imageCodecUpdates: Record<ImageCodecTool, boolean>;
  storageFor: (key: string) => ToolStorage | undefined;
  onUpdateFlux2: () => void;
  onUpdateImageCodecTool: (tool: ImageCodecTool) => void;
  onDeleteImageCodecTool: (tool: ImageCodecTool) => void;
}) {
  return (
    <>
      {vosrSettings}
      <Flux2ToolSection
        hasConda={Boolean(tools?.conda)}
        flux2Status={flux2Status}
        setupError={flux2SetupError}
        isUpdatingFlux2={isUpdatingFlux2}
        hasFlux2Update={hasFlux2Update}
        storageFor={storageFor}
        onUpdateFlux2={onUpdateFlux2} />
      {imageCodecToolCatalog.map((tool) => (
        <ImageCodecToolSection
          key={tool.key}
          tool={tool}
          tools={tools}
          storage={storageFor(tool.key)}
          isUpdating={updatingImageCodecTool === tool.key}
          hasUpdate={imageCodecUpdates[tool.key]}
          onUpdate={() => onUpdateImageCodecTool(tool.key)}
          onDelete={() => onDeleteImageCodecTool(tool.key)} />
      ))}
    </>
  );
}

function ImageCodecToolSection({
  tool,
  tools,
  storage,
  isUpdating,
  hasUpdate,
  onUpdate,
  onDelete,
}: {
  tool: (typeof imageCodecToolCatalog)[number];
  tools: ToolStatus | null;
  storage: ToolStorage | undefined;
  isUpdating: boolean;
  hasUpdate: boolean;
  onUpdate: () => void;
  onDelete: () => void;
}) {
  const installedPath = tools?.[tool.key] || "";
  const installed = Boolean(installedPath);
  const summary = installed
    ? `Tool folder: ${storage?.currentLabel || "0 B"}`
    : `Estimated: ${storage?.estimatedInstallLabel || tool.estimate}`;

  return (
    <CatalogToolRow tool={tool.key} title={tool.key === "mozjpeg" ? "MozJPEG" : tool.label}
      description={{ oxipng: "PNG compression", libavif: "AVIF encoder", libwebp: "WebP encoder", mozjpeg: "JPEG encoder" }[tool.key]}
      fact={`Executable · ${tool.executableLabel}`} installed={installed} busy={isUpdating} onInstall={onUpdate} updateAvailable={hasUpdate}
      secondaryActions={installed && <SecondaryButton className="danger-action" disabled={isUpdating} onClick={onDelete}><Trash2 />Uninstall</SecondaryButton>}>
      <p>{summary}</p>
      <p>{tool.description}</p>
      <p>Source: {tool.sourceLabel}. The app will use {tool.executableLabel} for image conversion and optimization workflows.</p>
      <SettingsPath label="Executable" path={installedPath} />
    </CatalogToolRow>
  );
}
