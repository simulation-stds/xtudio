import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { subtitleFonts } from '@/lib/subtitles';
export type LocalSubtitleFont = {id:string;family:string;license:string;systemInstalled?:boolean;files:{file:string;weight:number;unicodeRange?:string}[]};
export type CatalogueFont = {id:string;family:string;category:string;subsets:string[]};
export function useSubtitleFonts() {
  const [fonts,setFonts]=useState<LocalSubtitleFont[]>([]);
  const [installErrors, setInstallErrors] = useState<Record<string, string>>({});
  const [importError, setImportError] = useState('');
  const [importing, setImporting] = useState(false);
  const active = useRef(false);
  const latest=useRef(fonts);latest.current=fonts;
  const [error,setError]=useState('');const [working,setWorking]=useState(false);const [revision,setRevision]=useState(0);
  const faces=useRef(new Map<string,FontFace[]>());const loading=useRef(new Map<string,Promise<void>>());
  const load=useCallback(async(font:LocalSubtitleFont)=>{
    if(faces.current.has(font.id))return;
    let pending=loading.current.get(font.id);if(!pending){pending=(async()=>{
      const loaded=await Promise.all(font.files.map(async file=>{
        const encoded=await invoke<string>('read_subtitle_font',{id:font.id,file:file.file});
        const format = file.file.endsWith('.ttf') ? 'ttf' : file.file.endsWith('.otf') ? 'otf' : 'woff2';
        const face=new FontFace(font.family,`url(data:font/${format};base64,${encoded})`,{weight:String(file.weight),...(file.unicodeRange?{unicodeRange:file.unicodeRange}:{})});
        await face.load();return face;
      }));loaded.forEach(face=>document.fonts.add(face));faces.current.set(font.id,loaded);setRevision(n=>n+1);
    })().finally(()=>loading.current.delete(font.id));loading.current.set(font.id,pending);}await pending;
  },[]);
  const refresh=useCallback(async()=>{if(!isTauri())return;try{const result=await invoke<LocalSubtitleFont[]>('list_subtitle_fonts');setFonts(result);latest.current=result;await Promise.all(result.map(load));setError('');}catch(e){setError(String(e));}},[load]);
  useEffect(()=>{void refresh();},[refresh]);
  const ensureFont=useCallback(async(family:string)=>{const font=latest.current.find(f=>f.family===family);if(font)await load(font);else if(!(subtitleFonts as readonly string[]).includes(family))throw new Error(`Install “${family}” in Settings → Fonts before exporting.`);await document.fonts.ready;},[load]);
  async function change(id: string, operation: 'install' | 'remove') {
    if (active.current) return;
    active.current = true;
    setWorking(true);
    setError('');
    let failure = '';
    try {
      if (operation === 'remove') {
        await invoke('remove_subtitle_font', { id });
        faces.current.get(id)?.forEach(face => document.fonts.delete(face));
        faces.current.delete(id);
        setRevision(n => n + 1);
      } else {
        const cached = latest.current.some(font => font.id === id);
        await invoke(cached ? 'install_subtitle_font_system' : 'install_subtitle_font', { id });
      }
    } catch (reason) {
      failure = reason instanceof Error ? reason.message : String(reason);
    } finally {
      await refresh();
      if (operation === 'install') {
        setInstallErrors(previous => ({ ...previous, [id]: failure }));
      } else if (failure) {
        setError(failure);
      }
      active.current = false;
      setWorking(false);
    }
  }
  async function importLocalFont() {
    if (active.current) return;
    active.current = true;
    setWorking(true);
    try {
      const path = await open({ multiple: false, filters: [{ name: 'Font files', extensions: ['ttf', 'otf'] }] });
      if (typeof path !== 'string') return;
      setImportError('');
      setImporting(true);
      await invoke('import_subtitle_font', { path });
    } catch (reason) {
      setImportError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      await refresh();
      active.current = false;
      setImporting(false);
      setWorking(false);
    }
  }
  return { fonts, error, working, revision, refresh, ensureFont, installErrors, importError, importing, importLocalFont,
    install: (id: string) => change(id, 'install'),
    remove: (id: string) => change(id, 'remove'),
  };
}
