import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Search, Trash2 } from 'lucide-react';
import type { Transcription } from '@/hooks/use-transcription';
import type { CatalogueFont } from '@/hooks/use-subtitle-fonts';
import { useFontPreviews } from '@/hooks/use-font-previews';
import { SecondaryButton } from '@/components/app-controls';
import { Button } from '@/components/ui/button';
import { SidebarAlert } from '@/components/sidebar-alert';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

const fontCategories = ['sans-serif', 'serif', 'monospace', 'display', 'handwriting'];

function categoryLabel(category: string) {
  return category.replace(/-/g, ' ').replace(/^\w/, initial => initial.toUpperCase());
}

function FontResult({ font, sample, previews, observe, installing, failure, disabled, onInstall }: {
  font: CatalogueFont; sample: string; previews: ReturnType<typeof useFontPreviews>['previews'];
  observe: ReturnType<typeof useFontPreviews>['observe']; installing: boolean; failure?: string; disabled: boolean; onInstall: () => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!row.current) return;
    const observer = new IntersectionObserver(entries => observe(font.id, entries[0].isIntersecting), {
      root: row.current.closest('[data-radix-scroll-area-viewport]'), rootMargin: '160px 0px',
    });
    observer.observe(row.current);
    return () => { observer.disconnect(); observe(font.id, false); };
  }, [font.id, observe]);
  const preview = previews[font.id];
  const label = installing ? 'Installing…' : failure ? 'Retry' : 'Install';
  return <div ref={row} data-font-id={font.id}>
    <div className="subtitle-font-result">
      <div className="subtitle-font-sample" style={{ fontFamily: preview?.alias ? `"${preview.alias}"` : undefined }}>
        <div className="subtitle-font-heading">
          <strong>{font.family}</strong>
          {font.category && <small>{categoryLabel(font.category)}</small>}
        </div>
        <p>{sample}</p>
      </div>
      <SecondaryButton type="button" disabled={disabled || installing} aria-label={`${label} ${font.family}`} onClick={onInstall}>{label}</SecondaryButton>
    </div>
    {failure && <SidebarAlert severity="failure" title={`Couldn’t install ${font.family}`}><p>{failure}</p></SidebarAlert>}
  </div>;
}

export function SubtitleFontSettings({ tools: t }: { tools: Transcription }) {
  const f = t.fontLibrary;
  const [tab, setTab] = useState('installed');
  const [catalog, setCatalog] = useState<CatalogueFont[]>([]), [query, setQuery] = useState(''), [category, setCategory] = useState('all');
  const [error, setError] = useState(''), [loading, setLoading] = useState(false);
  const [installing, setInstalling] = useState(''), [limit, setLimit] = useState(40);
  const { previews, observe } = useFontPreviews();
  const more = useRef<HTMLDivElement>(null);
  const requestedCatalogue = useRef(false);
  const browse = useCallback(async (refresh = false) => {
    setLoading(true); setError('');
    try { setCatalog(await invoke('fontsource_catalog', { refresh })); }
    catch (e) { setError(String(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    if (tab === 'explore' && !requestedCatalogue.current) {
      requestedCatalogue.current = true;
      void browse();
    }
  }, [tab, browse]);
  useEffect(() => setLimit(40), [query, category]);
  const categories = useMemo(() => {
    const extra = catalog.map(font => font.category).filter(tag => tag && !fontCategories.includes(tag));
    return [...fontCategories, ...new Set(extra.sort())];
  }, [catalog]);
  const filtered = useMemo(() => {
    const managedIds = new Set(f.fonts.filter(font => font.systemInstalled).map(font => font.id));
    const search = query.trim().toLowerCase();
    const available = [...catalog];
    for (const font of f.fonts) {
      if (!font.systemInstalled && !font.id.startsWith('local-') && !catalog.some(entry => entry.id === font.id)) {
        available.push({ id: font.id, family: font.family, category: '', subsets: [] });
      }
    }
    return available.filter(font => !managedIds.has(font.id) && font.family.toLowerCase().includes(search)
      && (category === 'all' || font.category === category));
  }, [catalog, f.fonts, query, category]);
  useEffect(() => {
    if (!more.current || limit >= filtered.length) return;
    const observer = new IntersectionObserver(entries => { if (entries[0].isIntersecting) setLimit(n => n + 40); }, { root: more.current.closest('[data-radix-scroll-area-viewport]'), rootMargin: '200px 0px' });
    observer.observe(more.current); return () => observer.disconnect();
  }, [tab, limit, filtered.length]);
  async function install(id: string) { setInstalling(id); try { await f.install(id); } finally { setInstalling(''); } }
  const sample = t.project?.cues.find(c => c.text.trim())?.text || 'Make every word stand out';
  const installed = f.fonts.filter(font => font.systemInstalled);
  return <section className="subtitle-font-settings" aria-label="Fonts">
    <h2>Fonts</h2>
    <p>Fonts installed here are available in all apps on this computer.</p>
    <Tabs className="settings-font-tabs" value={tab} onValueChange={setTab}>
      <TabsList variant="line" className="settings-catalog-tabs" aria-label="Font library">
        <TabsTrigger value="installed">Installed</TabsTrigger>
        <TabsTrigger value="explore">Explore</TabsTrigger>
      </TabsList>
      <TabsContent value="installed">
        <fieldset className="subtitle-font-fields" disabled={f.working || t.busy}>
          {!installed.length && <p>No fonts installed through Xtudio yet.</p>}
          {installed.map(font => <div className="subtitle-font-result" key={font.id}>
            <div className="subtitle-font-sample" style={{ fontFamily: `"${font.family}", var(--app-font, sans-serif)` }}>
              <strong>{font.family}</strong><p>{sample}</p>
              <small title={font.license}>{font.license}</small>
            </div>
            <SecondaryButton type="button" className="danger-action" aria-label={`Remove ${font.family}`} onClick={() => void f.remove(font.id)}><Trash2 />Remove</SecondaryButton>
          </div>)}
        </fieldset>
      </TabsContent>
      <TabsContent value="explore">
        <fieldset className="subtitle-font-fields" disabled={f.working || t.busy}>
          <div className="settings-font-toolbar">
            <label className="settings-font-search"><Search aria-hidden="true" /><Input aria-label="Search Fontsource" placeholder="Search Fontsource…" value={query} onChange={e => setQuery(e.target.value)} /></label>
            <SecondaryButton type="button" disabled={loading} onClick={() => void browse(true)}>{loading ? 'Loading…' : 'Refresh catalogue'}</SecondaryButton>
          </div>
          {error && <SidebarAlert severity="failure" title="Couldn’t load the Fontsource catalogue"><p>Your installed fonts are still available. Refresh the catalogue to try again.</p></SidebarAlert>}
          <div className="settings-font-tags" role="group" aria-label="Font category">
            {['all', ...categories].map(tag => (
              <Button type="button" key={tag} variant={category === tag ? 'default' : 'outline'} aria-pressed={category === tag}
                onClick={() => setCategory(tag)}>{categoryLabel(tag)}</Button>
            ))}
          </div>
          {requestedCatalogue.current && !loading && !error && !filtered.length && <p>No fonts match this search and category.</p>}
          {filtered.slice(0, limit).map(font => <FontResult key={font.id} font={font} sample={sample} previews={previews} observe={observe}
            installing={installing === font.id} disabled={f.working || t.busy}
            failure={f.installErrors[font.id] || (f.fonts.some(local => local.id === font.id && !local.systemInstalled) ? 'Retry to make this font available in all apps.' : undefined)}
            onInstall={() => void install(font.id)} />)}
          {limit < filtered.length && <div ref={more} className="subtitle-font-more"><SecondaryButton type="button" onClick={() => setLimit(n => n + 40)}>Show more fonts</SecondaryButton></div>}
        </fieldset>
      </TabsContent>
    </Tabs>
    {f.error && <SidebarAlert severity="failure" title="Font library"><p>{f.error}</p></SidebarAlert>}
  </section>;
}
