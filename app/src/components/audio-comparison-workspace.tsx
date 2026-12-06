import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormRow, SwitchRow } from "@/components/app-controls";
import { WorkspaceInspector } from "@/components/workspace-inspector";
import { InspectorPopover } from "@/components/inspector-popover";
import { AudioPlaybackSpeed } from "@/components/audio-playback-preferences";
import { AudioStemTracks } from "@/components/previews/audio-stem-tracks";
import { LogPanel } from "@/components/log-panel";
import { SidebarAlert } from "@/components/sidebar-alert";
import { fileName } from "@/lib/media-utils";
import type { AudioComparison, ComparisonSlot } from "@/hooks/use-audio-comparison";
import type { Transcription } from "@/hooks/use-transcription";

export function AudioComparisonWorkspace({ comparison: c, onBack, log, transcription }: { comparison: AudioComparison; onBack: () => void; log: string[]; transcription: Transcription }) {
  const playbackSettings = <><AudioPlaybackSpeed value={c.speed} onChange={c.setSpeed} /><SwitchRow checked={c.loopPlayback} onCheckedChange={c.setLoopPlayback}>Loop playback</SwitchRow></>;
  return <section className="workspace audio-workspace audio-generation-workspace audio-comparison-workspace">
    <WorkspaceInspector title="Compare audio" description="Compare WAVs or generated projects with independently enabled tracks and shared playback." hideFileName fileName="" fileExtension=".json" onFileNameChange={() => {}}
      status={c.error ? <SidebarAlert severity="failure" title="Comparison could not be loaded" detail={c.error} /> : undefined}
      actions={<><Button variant="outline" disabled={c.busy} onClick={() => void c.openProject()}>Open project…</Button><Button disabled={c.busy || !c.sources.a || !c.sources.b} onClick={() => void c.saveProject()}>Save project…</Button></>}>
      {([['a','Source A'],['b','Source B'],['reference','Reference (optional)']] as [ComparisonSlot,string][]).map(([slot,label]) => <FormRow label={label} key={slot}>
        <div className="audio-comparison-file"><Button variant="outline" disabled={c.busy} onClick={() => void c.choose(slot)} title={c.sources[slot]?.path}><span>{c.sources[slot] ? fileName(c.sources[slot]!.path) : 'Choose audio…'}</span></Button>
          {slot === 'reference' && c.sources.reference && <Button variant="ghost" size="icon" disabled={c.busy} aria-label="Remove reference" onClick={c.clearReference}><X aria-hidden="true" /></Button>}</div>
      </FormRow>)}
      <InspectorPopover label="Playback settings">{playbackSettings}</InspectorPopover>
      <p className="audio-comparison-note">Turn tracks on or off, then use the shared playback controls.</p>
    </WorkspaceInspector>
    <div className="media-workspace-main">
      <div className="audio-generation-source"><div><strong>{c.projectPath ? fileName(c.projectPath) : 'Audio comparison'}</strong><small>{c.outputs.map(o => o.label).join(' · ') || 'Choose sources A and B'}</small></div><Button variant="outline" onClick={onBack}>Back to tool</Button></div>
      {c.outputs.length ? <AudioStemTracks key={c.revision} outputs={c.outputs} independent insetWaveforms hideTransportSettings initialEnabled={c.enabled} onEnabledChange={c.setEnabled}
        speed={c.speed} onSpeedChange={c.setSpeed} loopPlayback={c.loopPlayback} renderSettings={() => playbackSettings} />
        : <div className="empty-state"><strong>Choose audio to compare</strong><p>Open WAVs or generated projects as sources A and B.</p></div>}
    </div>
    <LogPanel transcription={transcription} lines={log} />
  </section>;
}
