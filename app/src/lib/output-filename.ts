// Formats are selected by tools, never by editing the filename field.
const outputSuffix = /(?:\.subtitles\.json|\.(?:mp4|mov|mkv|avi|webm|m4v|png|jpe?g|webp|avif|gif|apng|bmp|tiff?|wav|mp3|flac|m4a|aac|ogg|opus|srt|vtt|ass|txt|json|css))$/i;

export function outputNameStem(name: string) {
  return name.replace(outputSuffix, "");
}

export function outputFileName(name: string, extension: string) {
  const stem = outputNameStem(name);
  return stem.trim() ? `${stem}${extension}` : "";
}

export function savedOutputExtension(name: string) {
  return name.match(outputSuffix)?.[0].toLowerCase();
}
