/** Compact year/month/day format shared with the approved library component. */
export function formatAudioLibraryDate(seconds: number) {
  const date = new Date(seconds * 1000);
  return `${String(date.getFullYear()).slice(-2)}/${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}`;
}
