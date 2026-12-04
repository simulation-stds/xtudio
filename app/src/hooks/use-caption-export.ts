import type { JobTracker } from "@/hooks/use-running-jobs";
import { fileName } from "@/lib/media-utils";
import type { VideoEffects } from "@/lib/video-effects";
import { useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { captionIntervals } from '@/lib/caption-words';
import { drawCaption } from '@/lib/caption-renderer';
import { resolvedSubtitleStyle, type TranscriptProject } from '@/lib/subtitles';
export function useCaptionExport(jobs: JobTracker) {
  const [running,setRunning]=useState(false);const [progress,setProgress]=useState(0);const [message,setMessage]=useState('');
  const active=useRef(false),cancelled=useRef(false),session=useRef<string | undefined>(undefined), jobRef=useRef<string | null>(null);
  useEffect(()=>{if(!isTauri())return;const off=listen<{jobId?:string;progress:number;message:string}>('caption-export-progress',({payload})=>{if(active.current && payload.jobId===jobRef.current){const progress=.35+payload.progress*.65;setProgress(progress);setMessage(payload.message);jobs.update(payload.jobId,progress*100,payload.message);}});return()=>{void off.then(f=>f()).catch(()=>{});};},[jobs]);
  async function cancel(){cancelled.current=true;if(session.current)await invoke('cancel_caption_export',{id:session.current});}
  async function run(project:TranscriptProject,frame:{width:number;height:number},duration:number,path:string,ensureFont:(font:string)=>Promise<void>,sidecar?:{extension:string;text:string}, options?:{effects:VideoEffects;start:number;end:number;tool:"effects"|"captions"}){
    if (active.current) throw new Error("A caption export is already running.");
    const id = jobs.begin({
      category: "video", action: options?.tool ?? "captions", source: project.source,
      label: options?.tool === "effects" ? "Export video effects" : "Export captioned video",
      sourceLabel: fileName(project.source),
    }, async () => { await cancel(); return true; });
    if (!id) throw new Error("A caption export is already running.");
    jobRef.current = id;
    active.current=true;cancelled.current=false;setRunning(true);setProgress(0);setMessage('Preparing captions');
    try{
      const style=resolvedSubtitleStyle(project.subtitleStyle);if(project.cues.length)await ensureFont(style.font);if(cancelled.current)throw new Error('Caption export cancelled.');
      const sessionId=await invoke<string>('begin_caption_export',{options:{source:project.source,path,width:frame.width,height:frame.height,duration:options ? options.end-options.start : duration,sidecar,effects:options?.effects,start:options?.start??0},tool:options?.tool??'captions',jobId:id});session.current=sessionId;
      const canvas=document.createElement('canvas');canvas.width=frame.width;canvas.height=frame.height;
      const intervals=captionIntervals(project,duration,style.backgroundMode==='active-word').map(range=>({start:Math.max(range.start,options?.start??0),end:Math.min(range.end,options?.end??duration)})).filter(range=>range.end>range.start);
      for(let i=0;i<intervals.length;i++){
        if(cancelled.current)throw new Error('Caption export cancelled.');
        const range=intervals[i],time=(range.start+range.end)/2,cue=project.cues.find(c=>time>=c.start&&time<c.end);
        drawCaption(canvas,cue,time,style,project.language);
        const png=canvas.toDataURL('image/png').split(',')[1];if(!png)throw new Error('Could not draw caption frame.');
        await invoke('append_caption_frame',{id:sessionId,png,duration:range.end-range.start});
        const progress = .35*(i+1)/intervals.length;
        const message = `Preparing captions · ${i+1} / ${intervals.length}`;
        setProgress(progress);setMessage(message);jobs.update(id, progress*100, message);
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      if(cancelled.current)throw new Error('Caption export cancelled.');setMessage('Encoding MP4');const savedPath=await invoke<string>('finish_caption_export',{id:sessionId});session.current=undefined;setProgress(1);setMessage('MP4 saved');return savedPath;
    }finally{if(session.current){await invoke('cancel_caption_export',{id:session.current}).catch(()=>{});session.current=undefined;}jobRef.current=null;jobs.finish(id);active.current=false;setRunning(false);}
  }
  return {running,progress,message,run,cancel,isRunning:()=>active.current};
}
