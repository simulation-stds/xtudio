import { FormRow, SelectControl, SwitchRow } from "@/components/app-controls";
import type { useAudioTools } from "@/hooks/use-audio-tools";

export function AudioPlaybackSpeed({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <FormRow label="Playback speed" help="Changes how fast you listen in the preview. Saved audio keeps its original speed.">
      <SelectControl value={String(value)} onChange={(next) => onChange(Number(next))}
        options={[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => ({ value: String(rate), label: `${rate}×` }))} />
    </FormRow>
  );
}

export function AudioPlaybackPreferences({ audio }: { audio: ReturnType<typeof useAudioTools> }) {
  return (
    <>
      <AudioPlaybackSpeed value={audio.playbackSpeed} onChange={audio.setPlaybackSpeed} />
      <SwitchRow
        checked={audio.playSelectionOnly}
        onCheckedChange={audio.setPlaySelectionOnly}
        help="Start playback within the selection and stop at the trim end."
      >
        Play selection only
      </SwitchRow>
      <SwitchRow
        checked={audio.loopPlayback}
        onCheckedChange={audio.setLoopPlayback}
        help="When enabled, playback restarts automatically when the preview reaches the end of the selected range or full file."
      >
        Loop playback
      </SwitchRow>
    </>
  );
}
