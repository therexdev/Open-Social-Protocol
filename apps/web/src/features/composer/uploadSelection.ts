// File handles stay in memory, never in the URL, browser history or local storage.
let selection: { id: string; files: File[] } | undefined;
export function stageUploads(files: File[]): string {
  const id = crypto.randomUUID();
  selection = { id, files };
  return id;
}
export function getStagedUploads(id: string | null): File[] | undefined {
  return selection?.id === id ? selection.files : undefined;
}
export function clearStagedUploads(id: string | null) {
  if (selection?.id === id) selection = undefined;
}

/** Android file providers sometimes omit MIME types; preparation still validates bytes. */
export function uploadKind(file: File): "image" | "voice" | "video" {
  const mime = file.type.toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "voice";
  if (/\.(jpe?g|png|webp|avif|heic|heif)$/i.test(file.name)) return "image";
  if (/\.(mp4|webm)$/i.test(file.name)) return "video";
  if (/\.(mp3|m4a|ogg|wav)$/i.test(file.name)) return "voice";
  throw Error("Choose an image, video, or audio file.");
}
