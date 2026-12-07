import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
export type SavedVoice = { id:string; name:string; kind:"cloned"|"created"; path:string; transcript:string; language:string; duration:number; createdAt:number };
export type LibraryAudio = { path:string; projectPath:string; take:number; variations:number; label:string; prompt:string; duration:number; createdAt:number };
export function useAudioLibrary(sound:boolean,visible:boolean) {
  const [voices,setVoices]=useState<SavedVoice[]>([]);
  const [audio,setAudio]=useState<LibraryAudio[]>([]);
  const [error,setError]=useState(""); const [loading,setLoading]=useState(false);const request=useRef(0);const category=useRef(sound);category.current=sound;
  const refreshVoices=useCallback(async()=>{setVoices(await invoke<SavedVoice[]>("list_saved_audio_voices"));},[]);
  const refresh=useCallback(async()=>{if(category.current!==sound)return;const id=++request.current;setLoading(true);setError("");try{
    const items=await invoke<LibraryAudio[]>("list_generated_audio",{category:sound?"sound-effects":"voice"});
    if(id===request.current && category.current===sound)setAudio(items);
  }catch(e){if(id===request.current)setError(String(e));}finally{if(id===request.current)setLoading(false);}},[sound]);
  useEffect(()=>{setAudio([]);if(visible)void refresh();return()=>{++request.current;};},[refresh,visible]);
  useEffect(()=>{if(visible)void refreshVoices().catch(e=>setError(String(e)));},[refreshVoices,visible]);
  return {voices,audio,error,loading,refresh,refreshVoices};
}
