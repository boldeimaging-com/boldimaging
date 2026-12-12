/**
 * Where the /gallery/ page gets its content.
 *
 * Postgres is the source of truth; `src/data/gallery.ts` is the seed it was
 * loaded from and the fallback when the database cannot be reached. The rows
 * are fetched by `bin/fetch-gallery.mjs` BEFORE the Astro build (see the
 * `build` script) into `src/data/gallery.db.json`, and this module simply
 * prefers that file when it exists.
 *
 * The page therefore stays prerendered like every other page: editing the
 * database changes the site on the next build, not on every request.
 *
 * **No credentials appear in this file, deliberately.** The only way a page
 * could read a connection string at build time is `import.meta.env`, and Vite
 * inlines those values into the emitted server bundle. The prebuild script
 * reads it in plain Node instead, and nothing secret reaches the bundle.
 *
 * import.meta.glob is used rather than a plain import because the JSON is
 * generated and often absent: a bare `import` of a missing file fails the
 * build, while glob resolves to an empty object.
 */
import { GALLERY_FILTERS, GALLERY_ITEMS, type GalleryItem } from '../data/gallery';

const generated = import.meta.glob<{ filters: string[]; items: GalleryItem[] }>(
  '../data/gallery.db.json',
  { eager: true, import: 'default' },
);

export interface Gallery {
  filters: string[];
  items: GalleryItem[];
  source: 'database' | 'module';
}

/**
 * Titles that are not a description of the photo: the camera's EXIF caption
 * ("GE DIGITAL CAMERA", "GEDSC DIGITAL CAMERA") or a raw camera file name
 * ("IMG_8950", "IMG00282-20120828-1525", "photo -3"). WordPress copied them
 * into the attachment title on upload, and the gallery uses the title as the
 * image alt text, the link's accessible name and the lightbox caption.
 */
const PLACEHOLDER_TITLE = /^(?:.*\bDIGITAL CAMERA|(?:IMG|DSC|DSCN|DCIM|PXL)[\s_-]*\d[\w\s-]*|photo[\s_-]*\d*)$/i;

/**
 * A readable title for an item whose stored title is a placeholder: the
 * image's own file name when that is descriptive (Green-Park-Large-Banner.jpg
 * -> "Green Park Large Banner"), otherwise the gallery filter it is filed
 * under ("Pylon signage project"). Real titles pass through untouched, and the
 * stored rows are not changed.
 */
export function galleryTitle(item: GalleryItem, filters: string[]): string {
  const title = item.title.trim();
  if (title && !PLACEHOLDER_TITLE.test(title)) return title;
  const base = (item.full.split('/').pop() ?? '')
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (base && !PLACEHOLDER_TITLE.test(base)) {
    return base.charAt(0).toUpperCase() + base.slice(1);
  }
  const filter = filters[item.tag];
  return filter ? `${filter} signage project` : 'Signage project';
}

function withTitles(filters: string[], items: GalleryItem[]): GalleryItem[] {
  return items.map((item) => ({ ...item, title: galleryTitle(item, filters) }));
}

export function loadGallery(): Gallery {
  const fromDb = Object.values(generated)[0];
  if (fromDb?.filters?.length && fromDb?.items?.length) {
    return {
      filters: fromDb.filters,
      items: withTitles(fromDb.filters, fromDb.items),
      source: 'database',
    };
  }
  return {
    filters: GALLERY_FILTERS,
    items: withTitles(GALLERY_FILTERS, GALLERY_ITEMS),
    source: 'module',
  };
}
