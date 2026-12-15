import { useEffect } from "react";
import { PrimaryButton, SecondaryButton, SwitchRow } from "@/components/app-controls";
import { CatalogRow } from "./catalog-tool-row";
import type { useAudioTranslation } from "@/hooks/use-audio-translation";

export function DubbingSetup({ dub, open, onPreferences, onCore }: {
  dub: ReturnType<typeof useAudioTranslation>;
  open: boolean;
  onPreferences: () => void;
  onCore: () => void;
}) {
  const { checkSetup, setupPlan, setupError, setupStep } = dub;
  useEffect(() => { if (open) void checkSetup(); }, [open, checkSetup]);
  const pending = setupPlan?.steps ?? [];
  const requirements = setupPlan?.requirements ?? [];
  const ready = Boolean(setupPlan && !pending.length && !requirements.length);
  const estimatedMb = pending.reduce((total, step) => total + step.estimateMb, 0);
  const estimate = estimatedMb >= 1000 ? `about ${(estimatedMb / 1000).toFixed(1)} GB` : `about ${estimatedMb} MB`;
  const blocked = Boolean(setupStep) || dub.work.running;
  return <CatalogRow title="Translate audio" description="Set up the tools for transcription, translation and dubbing"
    installed={ready} status={setupStep ? "Setting up…" : setupError ? "Check setup" : ready ? "Ready" : setupPlan ? "Setup required" : "On demand"}
    action="Check setup" onAction={() => void checkSetup()} disabled={blocked}
    secondaryActions={setupPlan?.credentialRequired ? <SecondaryButton disabled={blocked} onClick={onPreferences}>Open Preferences</SecondaryButton> :
      requirements.some(reason => reason.includes("FFmpeg")) ? <SecondaryButton disabled={blocked} onClick={onCore}>Open Core catalog</SecondaryButton> : undefined}
    primaryActions={pending.length > 0 && <PrimaryButton disabled={blocked || Boolean(requirements.length) || Boolean(setupPlan?.credentialRequired)}
      onClick={() => void dub.installSetup()}>Install required tools</PrimaryButton>}>
    <div className="catalog-runtime-options dubbing-setup-options">
      <SwitchRow checked={dub.detectSpeakers} onCheckedChange={dub.setDetectSpeakers} disabled={blocked}
        help="Identify speakers automatically. Turn this off to process with one voice and assign speakers during review.">Detect speakers</SwitchRow>
      {!setupPlan && !setupError && <p role="status">Checking this computer…</p>}
      {requirements.map(message => <p role="alert" key={message}>{message}</p>)}
      {setupError && <p role="alert">{setupError}</p>}
      {ready && <p>All required tools are ready. Return to Translate audio and click Process.</p>}
      {pending.length > 0 && <>
        <p>{estimatedMb ? `Estimated download on an empty cache is ${estimate}. Existing downloads are reused.` : "Setup will verify the cached files."}</p>
        <ul className="dubbing-setup-list">{pending.map(step => <li key={step.label}>{step.label}</li>)}</ul>
      </>}
      {setupPlan?.credentialRequired && <p>Automatic speaker detection needs a Hugging Face read token and access to the speaker model. Add the token in Preferences, or turn off Detect speakers and assign speakers during review.</p>}
      {setupStep && <p role="status">{setupStep}</p>}
    </div>
  </CatalogRow>;
}
