/** Stable local attachment ids survive ordering and caption changes. No URLs or
 * private keys are embedded in the authored text. */
export const MEDIA_PLACEMENT = /\[\[osp-media:([a-f0-9]{32}(?:[a-f0-9]{32})?)\]\]/g;
export const mediaMarker = (id: string) => `[[osp-media:${id}]]`;
export function splitMediaText(text: string): Array<{ text: string } | { mediaId: string }> {
  const parts: Array<{ text: string } | { mediaId: string }> = []; let offset = 0;
  for (const match of text.matchAll(MEDIA_PLACEMENT)) {
    if (match.index! > offset) parts.push({text:text.slice(offset,match.index)});
    parts.push({mediaId:match[1]!}); offset = match.index! + match[0].length;
  }
  if (offset < text.length) parts.push({text:text.slice(offset)});
  return parts;
}
export const withoutMediaMarkers = (text: string) => text.replace(MEDIA_PLACEMENT, "");
