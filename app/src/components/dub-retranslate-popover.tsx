import { invoke } from "@tauri-apps/api/core";
import { X } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { FormRow, PrimaryButton, SecondaryButton, SelectControl } from "@/components/app-controls";
import { Button } from "@/components/ui/button";
import { dubLanguageName, unexpectedScriptMatches, type DubCue, type TranslationProvider, type useAudioTranslation } from "@/hooks/use-audio-translation";

type Dubbing = ReturnType<typeof useAudioTranslation>;

export function DubRetranslatePopover({ dub, cues, anchor, close, onSettings }: {
  dub: Dubbing;
  cues: DubCue[];
  anchor: HTMLElement;
  close: () => void;
  onSettings: (model: string) => void;
}) {
  const virtualAnchor = useRef(anchor);
  const [provider, setProvider] = useState<TranslationProvider>("local");
  const [available, setAvailable] = useState<{ local: boolean; deepseek: boolean }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [suggestion, setSuggestion] = useState<Awaited<ReturnType<Dubbing["retryCues"]>>>();
  const index = dub.cues.indexOf(cues[0]);
  const title = cues.length > 1 ? "Retranslate speaker turn" : "Retranslate line";
  const blocked = pending || dub.work.running || dub.needsTranslation;

  useEffect(() => {
    let closed = false;
    void Promise.allSettled([
      invoke<{ installed: boolean }>("audio_generation_status", { model: "translation_qwen_4b" }),
      invoke<{ configured: boolean }>("deepseek_key_status"),
    ]).then(([local, online]) => {
      if (!closed) setAvailable({
        local: local.status === "fulfilled" && local.value.installed,
        deepseek: online.status === "fulfilled" && online.value.configured,
      });
    });
    return () => { closed = true; };
  }, []);

  function clearSuggestion() {
    setSuggestion(undefined);
    setError("");
  }

  async function retry() {
    clearSuggestion();
    setPending(true);
    try { setSuggestion(await dub.retryCues(cues, provider)); }
    catch (reason) { setError(String(reason).split("\n")[0]); }
    finally { setPending(false); }
  }

  if (index < 0) return null;
  const target = dubLanguageName(dub.translatedLanguage);
  const context = dub.cues.slice(Math.max(0, index - 1), index + cues.length + 1);
  return <Popover.Root open onOpenChange={open => { if (!open && !pending) close(); }}>
    <Popover.Anchor virtualRef={virtualAnchor} />
    <Popover.Portal>
      <Popover.Content className="inspector-popover dub-flag-popover dub-retranslate-popover"
        side="right" sideOffset={8} collisionPadding={16} aria-label={title}
        onCloseAutoFocus={event => {
          event.preventDefault();
          const returnFocus = anchor.matches("button") ? anchor : anchor.closest<HTMLElement>(".dub-transcript-conversation");
          returnFocus?.focus({ preventScroll: true });
        }}>
        <header className="inspector-popover-heading">
          <h3>{title}</h3>
          <Popover.Close asChild>
            <Button type="button" size="icon" variant="ghost" disabled={pending} aria-label="Close retranslation">
              <X aria-hidden="true" />
            </Button>
          </Popover.Close>
        </header>
        <div className="inspector-popover-fields">
          <div className="dub-retry-text"><small>English</small>
            <p lang="en">{cues.map(cue => cue.source).join(" ")}</p></div>
          <div className="dub-retry-text"><small>Current {target}</small>
            <p lang={dub.translatedLanguage}>{cues.map(cue => cue.translation).join(" ")}</p></div>
          <FormRow label="Provider">
            <SelectControl value={provider} disabled={blocked || !available} options={[
              { value: "local", label: "Local · Qwen 4B" },
              { value: "deepseek", label: "Online · DeepSeek", disabled: !available?.deepseek },
            ]} onChange={value => { setProvider(value as TranslationProvider); clearSuggestion(); }} />
          </FormRow>
          {available && !available.deepseek && <small>Add a DeepSeek API key in Settings → Preferences to retry online.</small>}
          {provider === "deepseek" && <details>
            <summary>Text sent to DeepSeek</summary>
            <ul>{context.map(line => <li key={line.id}>{line.source}</li>)}</ul>
            <small>The proposed translation is also sent for pronunciation checks. Audio stays on this device.</small>
          </details>}
          {available && !available.local && provider === "local" && <>
            <small>Install Qwen 4B under Settings → Tool catalog → Audio.</small>
            <SecondaryButton type="button" onClick={() => { close(); onSettings("Qwen 4B · Local translation"); }}>Open model settings</SecondaryButton>
          </>}
          {error && <small role="alert">{error}</small>}
          {suggestion && <div className="dub-retry-text" aria-live="polite">
            <small>Proposed {target}</small><p lang={dub.translatedLanguage}>{suggestion.translations.join(" ")}</p>
            {suggestion.translations.some((text, i) => unexpectedScriptMatches(cues[i].source, text).length > 0) &&
              <small className="dub-language-warning">Possible language mismatch</small>}
          </div>}
          {suggestion ? <PrimaryButton type="button" disabled={blocked} onClick={() => {
            if (dub.applyCueRetry(cues, suggestion)) close();
            else setError("The passage changed. Request a new translation.");
          }}>Apply translation</PrimaryButton> :
            <PrimaryButton type="button" disabled={blocked || !available?.[provider]} onClick={() => void retry()}>
              {pending ? "Retranslating…" : provider === "local" ? "Translate locally" : "Send to DeepSeek"}
            </PrimaryButton>}
        </div>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
