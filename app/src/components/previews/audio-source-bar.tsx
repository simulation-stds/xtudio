import { DropdownMenu, Popover } from "radix-ui";
import { ChevronDown, FolderOpen } from "lucide-react";
import { MediaSourceBar } from "@/components/previews/media-source-bar";
import { SecondaryButton } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import type { Transcription } from "@/hooks/use-transcription";
import type { useAudioTools } from "@/hooks/use-audio-tools";
import { useNativeMediaDrop } from "@/hooks/use-native-media-drop";
import { formatTimecode } from "@/lib/media-utils";

export function AudioSourceBar({ audio, transcription }: {
  audio: ReturnType<typeof useAudioTools>;
  transcription: Transcription;
}) {
  const disabled = audio.isLoading || audio.isRunning;
  const { dropTarget, dragging } = useNativeMediaDrop(paths => void audio.loadDroppedMedia(paths), disabled);
  const metadata = audio.metadata;

  return (
    <MediaSourceBar intake={!audio.audioSrc && !audio.audioPath && !audio.isLoading && !audio.modelOutputs.length ? "audio" : undefined} className="audio-source-bar" ref={dropTarget} data-dragging={dragging}
      aria-label="Audio or video file drop zone" aria-busy={audio.isLoading}
      name={audio.isLoading ? "Loading media…" : audio.audioFileName || "No audio loaded"} path={audio.audioPath || undefined}
      onDrop={audio.handleDrop} onDragOver={event => event.preventDefault()}
      details={metadata && (
        <Popover.Root>
          <Popover.Trigger asChild>
            <Button type="button" className="audio-media-info" variant="ghost">Media info <ChevronDown aria-hidden="true" /></Button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content side="bottom" align="start" sideOffset={4} className="audio-media-popover" aria-label="Audio media info">
              <dl>
                <div><dt>Duration</dt><dd>{formatTimecode(metadata.duration)}</dd></div>
                {metadata.codec && <div><dt>Codec</dt><dd>{metadata.codec}</dd></div>}
                {metadata.sampleRate > 0 && <div><dt>Sample rate</dt><dd>{metadata.sampleRate / 1000} kHz</dd></div>}
                {metadata.channels > 0 && <div><dt>Channels</dt><dd>{metadata.channels}</dd></div>}
              </dl>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
      actions={audio.modelOutputs.length > 0 ? (
        <SecondaryButton type="button" onClick={audio.closeAudioResults}>Back to tool</SecondaryButton>
      ) : <>
        <SecondaryButton type="button" disabled={disabled} onClick={() => void audio.chooseInputMedia()}>
          <FolderOpen aria-hidden="true" />Import media
        </SecondaryButton>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button type="button" size="icon" variant="ghost" disabled={disabled} aria-label="Import options">
              <ChevronDown aria-hidden="true" />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content sideOffset={6} align="end" className="audio-import-menu" aria-label="Import media options">
              <DropdownMenu.Item onSelect={() => void audio.chooseInputAudio()}>Browse audio</DropdownMenu.Item>
              <DropdownMenu.Item onSelect={() => void audio.chooseInputVideo()}>Extract audio from video</DropdownMenu.Item>
              <DropdownMenu.Item onSelect={() => void audio.openAudioProject()}>Open audio project</DropdownMenu.Item>
              <DropdownMenu.Item disabled={transcription.busy || transcription.blocked || transcription.isGroupingPreview || !transcription.source}
                onSelect={() => void transcription.importProject()}>Open subtitle project</DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </>} />
  );
}
