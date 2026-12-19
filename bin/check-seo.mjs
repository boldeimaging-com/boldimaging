#!/usr/bin/env node
/**
 * Fails the build on missing or unparseable metadata.
 *
 * Runs after every build, forever — not once at migration. A five-second lint
 * that catches a missing title beats a seven-minute Lighthouse run nobody
 * waits for.
 *
 * This duplicates some of what the Zod schema in src/components/SEO.astro
 * already guarantees, on purpose: the schema checks what a page PASSES, this
 * checks what actually reached the HTML. A component edit that drops a tag
 * would sail past the schema and be caught here.
 *
 * `JSON.parse` on every JSON-LD block is the important half. Checking that a
 * <script type="application/ld+json"> tag merely exists is the check that
 * passed for years on brandingcentres.com while Google silently discarded the
 * contents over a line break inside a string.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// dist/client, not dist: the Node adapter splits the build into client
// (pages and assets) and server (the on-demand handler).
const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'client');

const walk = (d) =>
  readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? walk(p) : n.endsWith('.html') ? [p] : [];
  });

const need = {
  title: /<title[^>]*>([^<]{10,})<\/title>/i,
  description: /<meta[^>]+name=["']description["'][^>]+content=["']([^"']{50,})/i,
  ogImage: /<meta[^>]+property=["']og:image["'][^>]+content=["']https?:\/\/[^"']+/i,
  ogDescription: /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']{50,})/i,
  twitterCard: /<meta[^>]+name=["']twitter:card["']/i,
};

// Whatever origin the canonicals use, every sitemap <loc> must use the same
// one. A site that canonicalises to addresses its own sitemap does not list is
// the classic way to waste a migration, and it is invisible without a check.
function canonicalOrigin(html) {
  const m = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["'](https?:\/\/[^/"']+)/i);
  return m ? m[1] : null;
}
const origins = new Set();
// Preview builds (any origin but production) must be noindex with no canonical.
let previewPages = 0, productionPages = 0;
const PROD = /^https:\/\/(www\.)?boldeimaging\.com$/;

const fails = [];
let pages = 0,
  ld = 0,
  alt = 0,
  decorative = 0,
  noalt = 0;

for (const f of walk(dist)) {
  const html = readFileSync(f, 'utf8');
  pages++;
  const rel = relative(dist, f);

  for (const [k, re] of Object.entries(need)) {
    if (!re.test(html)) fails.push([rel, `missing ${k}`]);
  }

  const origin = canonicalOrigin(html);
  const hasNoindex = /<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i.test(html);
  if (rel === '404.html') {
    // Served at every missing address, in both modes: it must be noindex and
    // must not name a canonical (a canonical of /404/ is not the requested URL).
    if (!hasNoindex) fails.push([rel, '404 page is not noindex']);
    if (origin) fails.push([rel, `404 page emits a canonical (${origin})`]);
    if (/property=["']og:url["']/i.test(html)) fails.push([rel, '404 page emits og:url']);
  } else if (origin) {
    origins.add(origin);
    productionPages++;
    if (!PROD.test(origin)) fails.push([rel, `canonical ${origin} is not the production origin`]);
    if (hasNoindex) fails.push([rel, 'production page carries noindex']);
    // og:image and the JSON-LD's own URLs must be on the canonical host. A
    // second hard-coded origin put them on the apex, which 404s every
    // /media/... path while production canonicalises to www.
    const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["'](https?:\/\/[^/"']+)/i);
    if (og && og[1] !== origin) fails.push([rel, `og:image origin ${og[1]} differs from canonical origin ${origin}`]);
    for (const m of html.matchAll(/"(?:@id|url|logo)":"(https?:\/\/[^/"]+)/g)) {
      if (/boldeimaging\.com$/.test(m[1]) && m[1] !== origin) {
        fails.push([rel, `JSON-LD URL origin ${m[1]} differs from canonical origin ${origin}`]);
        break;
      }
    }
  } else {
    previewPages++;
    if (!hasNoindex) fails.push([rel, 'no canonical (preview) but no noindex meta']);
    if (/property=["']og:url["']/i.test(html)) fails.push([rel, 'preview page emits og:url']);
  }

  // A description over 160 is not invalid, but it is invisible past the cut,
  // so it is worth failing on rather than reporting.
  const desc = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)/i);
  if (desc && desc[1].length > 160) {
    fails.push([rel, `description is ${desc[1].length} chars; Google truncates at 160`]);
  }

  const blocks = [...html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)];
  if (!blocks.length) fails.push([rel, 'no JSON-LD']);
  for (const b of blocks) {
    ld++;
    try {
      JSON.parse(b[1]);
    } catch (e) {
      fails.push([rel, `JSON-LD does not parse — ${e.message}`]);
    }
  }

  // One H1, and it opens the outline: a subheading above it (the home page's
  // "Since 1976" eyebrow was an <h2>) makes the page start mid-outline.
  const h1s = (html.match(/<h1\b/gi) || []).length;
  if (h1s !== 1) fails.push([rel, `${h1s} <h1> elements; expected exactly 1`]);
  const firstHeading = html.match(/<h([1-6])\b/i);
  if (firstHeading && firstHeading[1] !== '1') {
    fails.push([rel, `first heading is <h${firstHeading[1]}>, before the <h1>`]);
  }
  // A <main> inside another <main> is invalid and gives two main landmarks.
  const mains = (html.match(/<main\b/gi) || []).length;
  if (mains !== 1) fails.push([rel, `${mains} <main> elements; expected exactly 1`]);

  for (const img of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = img[0];
    // Three cases, and they are not the same thing. `alt="text"` is described;
    // `alt=""` OR a valueless `alt` is a deliberately decorative image, which
    // Astro emits for the marquee's duplicated logos; no alt attribute at all
    // is the actual defect. Matching only /\salt\s*=/ misses the valueless
    // form and reports 41 correct images as faults.
    const altText = tag.match(/\salt\s*=\s*["']([^"']+)["']/i);
    // Camera EXIF captions ("GE DIGITAL CAMERA") and raw camera file names
    // ("IMG_8950") are present but describe nothing; src/lib/gallery-source.ts
    // replaces them, and this catches any that reach the HTML another way.
    if (altText && /^(?:.*\bDIGITAL CAMERA|(?:IMG|DSC|DSCN|DCIM|PXL)[\s_-]*\d[\w\s-]*|photo[\s_-]*\d*)$/i.test(altText[1].trim())) {
      fails.push([rel, `placeholder alt text "${altText[1]}"`]);
    }
    if (altText) alt++;
    else if (/\salt\s*=\s*["']["']/i.test(tag) || /\salt(?=[\s/>])/i.test(tag)) decorative++;
    else noalt++;
  }
}

// Cross-check the sitemaps against the canonical origin.
import { existsSync } from 'node:fs';
const sitemapLocs = [];
// sitemap-portfolio.xml and sitemap-images.xml are rendered on demand (the
// Our Work entries are edited at /admin/work/), so they are not in the build
// and cannot be checked here; they use the same urlset() and origin.
for (const f of ['sitemap.xml', 'sitemap-pages.xml', 'sitemap-categories.xml']) {
  const path = join(dist, f);
  if (!existsSync(path)) { fails.push([f, 'sitemap missing from the build']); continue; }
  for (const m of readFileSync(path, 'utf8').matchAll(/<loc>(https?:\/\/[^/<]+)/g)) {
    sitemapLocs.push(m[1]);
  }
}
const sitemapOrigins = new Set(sitemapLocs);
if (previewPages && productionPages) fails.push(['build', 'mixed preview and production pages']);
// robots.txt must advertise the sitemap only on production.
const robotsPath = join(dist, 'robots.txt');
if (!existsSync(robotsPath)) fails.push(['robots.txt', 'missing from the build']);
else {
  const robots = readFileSync(robotsPath, 'utf8');
  const line = robots.match(/^Sitemap:\s*(\S+)/im);
  if (/^Disallow:\s*\//im.test(robots)) fails.push(['robots.txt', 'blocks crawling']);
  if (productionPages && !line) fails.push(['robots.txt', 'production build must advertise the sitemap']);
  if (previewPages && line) fails.push(['robots.txt', 'preview build must not advertise a sitemap']);
  if (line && !line[1].startsWith([...sitemapOrigins][0] ?? '')) fails.push(['robots.txt', 'sitemap origin differs from sitemap <loc>']);
}
for (const o of productionPages ? sitemapOrigins : []) {
  if (!origins.has(o)) {
    fails.push(['sitemaps', `declare ${o} but pages canonicalise to ${[...origins].join(', ')}`]);
  }
}

// Two lists decide indexing, and they must be the same list: site-mode.ts
// decides the HTML noindex at build time from SITE_URL, server.mjs decides the
// X-Robots-Tag header per request from the Host. If they drifted, a page could
// be indexable in its HTML while the server tells Google to drop it (or the
// reverse). Checked here because nothing else would notice until a live
// indexing regression, weeks later.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const hostSet = (file) => {
  const m = readFileSync(join(root, file), 'utf8').match(/PRODUCTION_HOSTS\s*=\s*new Set\(\[([^\]]*)\]\)/);
  return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort().join(',') : null;
};
const serverHosts = hostSet('server.mjs');
const buildHosts = hostSet('src/lib/site-mode.ts');
if (!serverHosts) fails.push(['server.mjs', 'no PRODUCTION_HOSTS set found']);
else if (serverHosts !== buildHosts) {
  fails.push(['server.mjs', `PRODUCTION_HOSTS (${serverHosts}) differs from site-mode.ts (${buildHosts})`]);
}
if (!/X-Robots-Tag['"],\s*['"]noindex/.test(readFileSync(join(root, 'server.mjs'), 'utf8'))) {
  fails.push(['server.mjs', 'does not set X-Robots-Tag: noindex for non-production hosts']);
}

const p = (l, n) => console.log(`  ${l.padEnd(34, '.')} ${n}`);
console.log('\nSEO LINT\n');
p('origin', [...origins].join(', ') || '(none)');
p('sitemap <loc> origins', [...sitemapOrigins].join(', ') || '(none)');
p('pages', pages);
p('mode', productionPages ? 'production (indexable)' : 'preview (noindex)');
p('JSON-LD blocks', ld);
p('images with alt text', alt);
p('images marked decorative', decorative);
p('images with no alt attribute', noalt);
p('failures', fails.length);

if (fails.length) {
  console.log('\nFAILURES:');
  for (const [f, why] of fails) console.log(`  ${f}\n    ${why}`);
  console.log('\nSEO LINT FAILED.\n');
  process.exit(1);
}
console.log('\nSEO LINT PASSED.\n');
