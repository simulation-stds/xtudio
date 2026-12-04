import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Search, Trash2, Upload } from 'lucide-react';
import type { Transcription } from '@/hooks/use-transcription';
import type { CatalogueFont } from '@/hooks/use-subtitle-fonts';
import { useFontPreviews } from '@/hooks/use-font-previews';
import { SecondaryButton } from '@/components/app-controls';
import { Button } from '@/components/ui/button';
import { SidebarAlert } from '@/components/sidebar-alert';
import { Input } from '@/components/ui/input';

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
        <strong>{font.family}</strong><p>{sample}</p><small>{categoryLabel(font.category)}</small>
      </div>
      <SecondaryButton type="button" disabled={disabled || installing} aria-label={`${label} ${font.family}`} onClick={onInstall}>{label}</SecondaryButton>
    </div>
    {failure && <SidebarAlert severity="failure" title={`Couldn’t install ${font.family}`}><p>{failure}</p></SidebarAlert>}
  </div>;
}

export function SubtitleFontSettings({ tools: t }: { tools: Transcription }) {
  const f = t.fontLibrary;
  const [catalog, setCatalog] = useState<CatalogueFont[]>([]), [query, setQuery] = useState(''), [category, setCategory] = useState('all');
  const [error, setError] = useState(''), [loading, setLoading] = useState(false);
  const [installing, setInstalling] = useState(''), [limit, setLimit] = useState(40);
  const { previews, observe } = useFontPreviews();
  const more = useRef<HTMLDivElement>(null);
  const browse = useCallback(async (refresh = false) => {
    setLoading(true); setError('');
    try { setCatalog(await invoke('fontsource_catalog', { refresh })); }
    catch (e) { setError(String(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void browse(); }, [browse]);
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
      if (!font.systemInstalled && !catalog.some(entry => entry.id === font.id)) {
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
  }, [limit, filtered.length]);
  async function install(id: string) { setInstalling(id); try { await f.install(id); } finally { setInstalling(''); } }
  const sample = t.project?.cues.find(c => c.text.trim())?.text || 'Make every word stand out';
  const installed = f.fonts.filter(font => font.systemInstalled);
  return <section className="subtitle-font-settings" aria-label="Fonts">
    <h2>Fonts</h2>
    <p>Fonts installed here are available in all apps on this computer.</p>
    <fieldset className="subtitle-font-fields" disabled={f.working || t.busy}>
      <section aria-labelledby="installed-fonts-heading">
        <div className="settings-catalog-heading">
          <h3 id="installed-fonts-heading">Installed fonts</h3>
          <SecondaryButton type="button" onClick={() => void f.importLocalFont()}>
            <Upload aria-hidden="true" />{f.importing ? 'Installing…' : 'Import font…'}
          </SecondaryButton>
        </div>
        {f.importError && <SidebarAlert severity="failure" title="Couldn’t import font"><p>{f.importError}</p></SidebarAlert>}
        {!installed.length && <p>No fonts installed through Xtudio yet.</p>}
        {installed.map(font => <div className="subtitle-font-result" key={font.id}>
          <div className="subtitle-font-sample" style={{ fontFamily: `"${font.family}", var(--app-font, sans-serif)` }}>
            <strong>{font.family}</strong><p>{sample}</p>
            <small title={font.license}>{categoryLabel(catalog.find(entry => entry.id === font.id)?.category || '') || font.license}</small>
          </div>
          <SecondaryButton className="danger-action" aria-label={`Remove ${font.family}`} onClick={() => void f.remove(font.id)}><Trash2 />Remove</SecondaryButton>
        </div>)}
      </section>
      <div className="settings-catalog-heading"><h3>Fontsource library</h3>
        <SecondaryButton disabled={loading} onClick={() => void browse(true)}>{loading ? 'Loading…' : 'Refresh catalogue'}</SecondaryButton>
      </div>
      {error && <SidebarAlert severity="failure" title="Couldn’t load the Fontsource catalogue"><p>Your installed fonts are still available. Refresh the catalogue to try again.</p></SidebarAlert>}
      <label className="settings-font-search"><Search aria-hidden="true" /><Input aria-label="Search Fontsource" placeholder="Search Fontsource…" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <div className="settings-font-tags" role="group" aria-label="Font category">
        {['all', ...categories].map(tag => (
          <Button type="button" key={tag} variant={category === tag ? 'default' : 'outline'} aria-pressed={category === tag}
            onClick={() => setCategory(tag)}>{categoryLabel(tag)}</Button>
        ))}
      </div>
      {!loading && !error && !filtered.length && <p>No fonts match this search and category.</p>}
      {filtered.slice(0, limit).map(font => <FontResult key={font.id} font={font} sample={sample} previews={previews} observe={observe}
        installing={installing === font.id} disabled={f.working || t.busy}
        failure={f.installErrors[font.id] || (f.fonts.some(local => local.id === font.id && !local.systemInstalled) ? 'Retry to make this font available in all apps.' : undefined)}
        onInstall={() => void install(font.id)} />)}
      {limit < filtered.length && <div ref={more} className="subtitle-font-more"><SecondaryButton onClick={() => setLimit(n => n + 40)}>Show more fonts</SecondaryButton></div>}
    </fieldset>
    {f.error && <SidebarAlert severity="failure" title="Font library"><p>{f.error}</p></SidebarAlert>}
  </section>;
}
