import { IconButton, SecondaryButton } from "@/components/app-controls";
import { ModelPicker } from "@/components/generative-controls";
import { CompareDivider } from "@/components/previews/compare-divider";
import { SidebarAlert } from "@/components/sidebar-alert";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { useModelCompare } from "@/hooks/use-model-compare";
import { installModelCatalog } from "@/lib/app-options";
import { X, ZoomIn, ZoomOut } from "lucide-react";

type ModelPreview = {
  model: string;
  scale: string;
  dataUrl?: string;
  data_url?: string;
};

type ModelCompareDialogProps = {
  modelCompare: ReturnType<typeof useModelCompare>;
  formatTime: (seconds: number) => string;
  imageSource: (item: ModelPreview) => string;
};

function modelLabel(preview: ModelPreview) {
  return installModelCatalog.realesrgan.find(model => model.name === preview.model)?.label ?? `${preview.model} (${preview.scale}x)`;
}

export function ModelCompareDialog({
  modelCompare,
  formatTime,
  imageSource,
}: ModelCompareDialogProps) {
  const cancelled = /\bcancell?ed\b/i.test(modelCompare.compareError);
  return (
    <Dialog open={modelCompare.isCompareOpen} onOpenChange={(open) => modelCompare.setIsCompareOpen(open)}>
      <DialogContent className="compare-modal" showCloseButton={false}>
        <header>
          <div>
            <DialogTitle>ESRGAN Model Compare</DialogTitle>
            <DialogDescription>Frame {formatTime(modelCompare.compareFrameTime)}</DialogDescription>
          </div>
          <div className="modal-head-actions">
            <SecondaryButton type="button" title="Zoom out" onClick={modelCompare.zoomOutCompare}>
              <ZoomOut className="app-icon" />
            </SecondaryButton>
            <SecondaryButton type="button" title="Reset zoom" onClick={modelCompare.resetCompareZoom}>
              {Math.round(modelCompare.compareZoom * 100)}%
            </SecondaryButton>
            <SecondaryButton type="button" title="Zoom in" onClick={modelCompare.zoomInCompare}>
              <ZoomIn className="app-icon" />
            </SecondaryButton>
            <ModelPicker
              value={modelCompare.selectedCompareModel}
              onChange={modelCompare.setSelectedCompareModel}
              disabled={!modelCompare.modelPreviews.length}
              options={modelCompare.modelPreviews.map(preview => ({ value: preview.model, label: modelLabel(preview) }))} />
            {modelCompare.activity && <SecondaryButton type="button" disabled={modelCompare.activity.cancelling}
              onClick={modelCompare.cancel}>{modelCompare.activity.cancelling ? "Cancelling…" : "Cancel comparison"}</SecondaryButton>}
            <IconButton type="button" title="Close compare" onClick={() => modelCompare.setIsCompareOpen(false)}>
              <X className="app-icon" />
            </IconButton>
          </div>
        </header>

        {modelCompare.compareError ? (
          <div className="model-compare-recovery">
            <SidebarAlert severity={cancelled ? "cancelled" : "failure"}
              title={cancelled ? "Comparison cancelled" : "Couldn’t generate model previews"}
              actions={<SecondaryButton type="button" onClick={() => void modelCompare.compareModels()}>Retry</SecondaryButton>}>
              <p>{modelCompare.compareError}</p>
            </SidebarAlert>
          </div>
        ) : <div
          ref={modelCompare.compareViewRef}
          className={`compare-view model-compare-view ${modelCompare.compareDragMode === "pan" ? "is-panning" : ""}`}
          onPointerDown={modelCompare.startCompareInteraction}
          onPointerMove={modelCompare.updateCompareInteraction}
          onPointerUp={modelCompare.stopCompareInteraction}
          onPointerCancel={modelCompare.stopCompareInteraction}
          onWheel={modelCompare.scrollCompare}
        >
          {modelCompare.compareOriginal ? (
            <img
              className="compare-image compare-base"
              src={modelCompare.compareOriginal}
              alt="Original frame"
              draggable={false}
              onDragStart={(event) => event.preventDefault()}
              style={{ transform: modelCompare.compareTransform }} />
          ) : (
            <span>Preparing original...</span>
          )}
          {modelCompare.selectedComparePreview ? (
            <div className="compare-overlay" style={{ clipPath: `inset(0 0 0 ${modelCompare.compareSplit}%)` }}>
              <img
                className="compare-image"
                src={imageSource(modelCompare.selectedComparePreview)}
                alt={`${modelCompare.selectedComparePreview.model} preview`}
                draggable={false}
                onDragStart={(event) => event.preventDefault()}
                style={{ transform: modelCompare.compareTransform }} />
            </div>
          ) : (
            <span className="compare-right-empty">{modelCompare.isComparingModels ? "Testing models..." : "No model preview"}</span>
          )}
          {modelCompare.selectedComparePreview && <CompareDivider split={modelCompare.compareSplit} onChange={modelCompare.setCompareSplit} />}
          <span className="compare-label compare-label-left">Original</span>
          <span className="compare-label compare-label-right">
            {modelCompare.selectedComparePreview ? modelLabel(modelCompare.selectedComparePreview) : "Model"}
          </span>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
