import { MustHaveEnvironmentsSection, MustHaveGpuSection, MustHaveToolsSection } from "@/components/settings/must-have-sections";
import type { FaceFusionStatus, ToolStatus, ToolStorage } from "@/hooks/use-tool-state";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type RuntimeTab = "environments" | "gpu";

type MustHaveSettingsProps = {
  tools: ToolStatus | null;
  tab: "tools" | "runtimes";
  runtimeTab: RuntimeTab;
  onRuntimeTab: (tab: RuntimeTab) => void;
  expandedTool: string;
  isUpdatingFfmpeg: boolean;
  isUpdatingImageMagick: boolean;
  isUpdatingMiniforge: boolean;
  hasFfmpegUpdate: boolean;
  hasImageMagickUpdate: boolean;
  hasMiniforgeUpdate: boolean;
  faceFusionStatus: FaceFusionStatus | null;
  cudaFolderLabel: string;
  cudnnFolderLabel: string;
  gitDownloadUrl: string;
  cudaDownloadUrl: string;
  cudnnDownloadUrl: string;
  storageFor: (key: string) => ToolStorage | undefined;
  onSetExpandedTool: (value: string) => void;
  onUpdateFfmpeg: () => void;
  onUpdateImageMagick: () => void;
  onDeleteImageMagick: () => void;
  onUpdateMiniforge: () => void;
  onChooseRuntimeFolder: (key: "cudaBinFolder" | "cudnnBinFolder") => void;
  onOpenExternalDownload: (url: string) => void;
};

export function MustHaveSettings({
  tools,
  tab, runtimeTab, onRuntimeTab,
  expandedTool,
  isUpdatingFfmpeg,
  isUpdatingImageMagick,
  isUpdatingMiniforge,
  hasFfmpegUpdate,
  hasImageMagickUpdate,
  hasMiniforgeUpdate,
  faceFusionStatus,
  cudaFolderLabel,
  cudnnFolderLabel,
  gitDownloadUrl,
  cudaDownloadUrl,
  cudnnDownloadUrl,
  storageFor,
  onSetExpandedTool,
  onUpdateFfmpeg,
  onUpdateImageMagick,
  onDeleteImageMagick,
  onUpdateMiniforge,
  onChooseRuntimeFolder,
  onOpenExternalDownload,
}: MustHaveSettingsProps) {
  if (tab === "tools") {
    return (
      <MustHaveToolsSection
        tools={tools}
        expandedTool={expandedTool}
        isUpdatingFfmpeg={isUpdatingFfmpeg}
        isUpdatingImageMagick={isUpdatingImageMagick}
        hasFfmpegUpdate={hasFfmpegUpdate}
        hasImageMagickUpdate={hasImageMagickUpdate}
        storageFor={storageFor}
        onSetExpandedTool={onSetExpandedTool}
        onUpdateFfmpeg={onUpdateFfmpeg}
        onUpdateImageMagick={onUpdateImageMagick}
        onDeleteImageMagick={onDeleteImageMagick} />
    );
  }
  return (
    <section className="runtime-page">
      <h2>Runtimes</h2>
      <Tabs className="gap-3" value={runtimeTab} onValueChange={value => onRuntimeTab(value as RuntimeTab)}>
        <TabsList variant="line" className="settings-catalog-tabs" aria-label="Runtime categories">
          <TabsTrigger value="environments">Environments</TabsTrigger><TabsTrigger value="gpu">GPU libraries</TabsTrigger>
        </TabsList>
        <TabsContent value="environments" className="runtime-environments">
          <h3>Environment tools</h3>
          <p>Xtudio uses these tools to install and locate package environments.</p>
          <MustHaveEnvironmentsSection
            tools={tools}
            expandedTool={expandedTool}
            isUpdatingMiniforge={isUpdatingMiniforge}
            hasMiniforgeUpdate={hasMiniforgeUpdate}
            faceFusionStatus={faceFusionStatus}
            gitDownloadUrl={gitDownloadUrl}
            storageFor={storageFor}
            onSetExpandedTool={onSetExpandedTool}
            onUpdateMiniforge={onUpdateMiniforge}
            onOpenExternalDownload={onOpenExternalDownload} />
        </TabsContent>
        <TabsContent value="gpu">
          <MustHaveGpuSection
            cudaFolderLabel={cudaFolderLabel}
            cudnnFolderLabel={cudnnFolderLabel}
            cudaDownloadUrl={cudaDownloadUrl}
            cudnnDownloadUrl={cudnnDownloadUrl}
            onChooseRuntimeFolder={onChooseRuntimeFolder}
            onOpenExternalDownload={onOpenExternalDownload} />
        </TabsContent>
      </Tabs>
    </section>
  );
}
