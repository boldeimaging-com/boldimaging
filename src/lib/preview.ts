/**
 * Which uploaded files /admin/uploads/ can show a preview of, and how.
 *
 * Only what a browser renders natively and safely: raster images, shown as a
 * thumbnail, and PDFs, shown as their first page. SVG is left out on purpose
 * (it can carry script), and so are the production formats browsers cannot
 * draw at all (AI, EPS, PSD, TIFF): those get a file-type badge instead.
 *
 * The type is taken from the file name, not from what the customer's browser
 * claimed on upload, and the preview route forces that type on the response,
 * so a file named .jpg is always served as an image and never as anything
 * the browser might run.
 */
export type PreviewKind = 'image' | 'pdf';

const TYPES: Record<string, { kind: PreviewKind; type: string }> = {
  jpg: { kind: 'image', type: 'image/jpeg' },
  jpeg: { kind: 'image', type: 'image/jpeg' },
  png: { kind: 'image', type: 'image/png' },
  gif: { kind: 'image', type: 'image/gif' },
  webp: { kind: 'image', type: 'image/webp' },
  pdf: { kind: 'pdf', type: 'application/pdf' },
};

/** Past these sizes the page would pull too much just to draw a thumbnail. */
const MAX_BYTES: Record<PreviewKind, number> = {
  image: 25 * 1024 * 1024,
  pdf: 60 * 1024 * 1024,
};

export const extension = (name: string) => {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name);
  return m ? m[1].toLowerCase() : '';
};

/** The preview for a file, or null when there is none (with the reason for large files). */
export function previewFor(
  name: string,
  bytes: number,
): { kind: PreviewKind; type: string } | { kind: null; tooLarge: boolean } {
  const t = TYPES[extension(name)];
  if (!t) return { kind: null, tooLarge: false };
  if (bytes > MAX_BYTES[t.kind]) return { kind: null, tooLarge: true };
  return t;
}
