import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { appVersion } from "@/lib/app-options";

const project = "https://github.com/simulation-stds/xtudio";
const credits: { name: string; role: string; project: string; licensing?: string }[] = [
  { name: "FFmpeg", role: "Decodes media and encodes exports.", project: "https://ffmpeg.org", licensing: "https://ffmpeg.org/legal.html" },
  { name: "Real-ESRGAN", role: "Upscales video frames.", project: "https://github.com/xinntao/Real-ESRGAN", licensing: "https://github.com/xinntao/Real-ESRGAN/blob/master/LICENSE" },
  { name: "BANDIT", role: "Separates dialogue, music and effects.", project: "https://github.com/openmirlab/bandit-infer" },
  { name: "DeepFilterNet", role: "Reduces noise in speech.", project: "https://github.com/Rikorose/DeepFilterNet" },
  { name: "VOSR", role: "Upscales still images.", project: "https://huggingface.co/CSWRY/VOSR" },
  { name: "FaceFusion", role: "Swaps and enhances faces in video.", project: "https://github.com/facefusion/facefusion" },
  { name: "Wan 2.1", role: "Generates video from a text prompt.", project: "https://github.com/Wan-Video/Wan2.1" },
  { name: "Wan 2.2", role: "Generates video from text or an image reference.", project: "https://github.com/Wan-Video/Wan2.2" },
  { name: "Speaker diarization · pyannote", role: "Identifies speakers in a transcript.", project: "https://huggingface.co/pyannote/speaker-diarization-community-1" },
];

export function AboutSettings() {
  const [linkError, setLinkError] = useState("");
  function resource(url: string, label: string, owner?: string) {
    return <Button asChild variant="outline"><a href={url} target="_blank" rel="noreferrer"
      aria-label={owner ? owner + " " + label.toLowerCase() : label}
      onClick={event => {
        if (!isTauri()) return;
        event.preventDefault();
        setLinkError("");
        void openUrl(url).catch(() => setLinkError("Couldn’t open " + url));
      }}>
      {owner && <ExternalLink aria-hidden="true" />}{label}
    </a></Button>;
  }
  return <section className="settings-about" aria-labelledby="about-xtudio">
    <header><h2 id="about-xtudio">About Xtudio</h2><p>Desktop media tools for Video, Image and Audio.</p></header>
    <code>Version {appVersion}</code>
    <div className="about-links">{resource(project, "Project")}{resource(project + "/graphs/contributors", "Contributors")}</div>
    {linkError && <p role="alert">{linkError}</p>}
    <h3>Third-party credits</h3>
    <ul>{credits.map(credit => <li key={credit.name}>
      <div><span>{credit.name}</span><p>{credit.role}</p></div>
      <div className="about-links">{resource(credit.project, "Project", credit.name)}
        {credit.licensing && resource(credit.licensing, "Licensing", credit.name)}</div>
    </li>)}</ul>
  </section>;
}
