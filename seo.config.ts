/**
 * Everything site-wide that a WordPress SEO plugin used to hold in its database.
 *
 * In the repo, findable, and reviewable in a diff — which is the whole point:
 * the plugin's copy of this disappears the moment the plugin does.
 *
 * HARVESTED FROM THE LIVE SITE, 2026-09-14, while it was still up:
 *
 *   verification tokens ..... 0    (scanned every page's <head>)
 *   JSON-LD blocks .......... 0    (on all 19 addresses)
 *   analytics / tag systems . 0
 *
 * That is unusual and worth stating plainly: boldeimaging.com runs no SEO
 * plugin output at all. There is nothing to carry over and nothing to lose, so
 * every structured-data block below is GENERATED, not ported. If a token is
 * ever added to the old site before switch-off, it belongs in `verification`.
 */

export interface Verification {
  name: string;
  content: string;
}

/**
 * Fallback origin, used only when a caller has no build origin to hand.
 *
 * The real origin comes from the build: SEO.astro passes `Astro.site` (i.e.
 * SITE_URL, https://www.boldeimaging.com on the production Railway build) into
 * the helpers below, so the structured data, logo and og:image always name the
 * same host as the canonicals and the sitemap.
 *
 * Why not a literal: on 2026-12-16 and again on 2026-12-19,
 * https://boldeimaging.com/ 301'd to https://www.boldeimaging.com but every
 * deeper apex path (e.g. /media/2021/04/tribute14.jpg) returned 404. A literal
 * apex origin here made the og:image, logo and @id URLs unreachable and put
 * them on a different host from every canonical tag.
 */
const FALLBACK_ORIGIN = 'https://www.boldeimaging.com';

function originOf(site?: URL | string): string {
  if (!site) return FALLBACK_ORIGIN;
  return new URL(String(site)).origin;
}

/**
 * Absolute, because Open Graph consumers do not resolve relative URLs. It has
 * to stay absolute rather than going through `media()`: MEDIA_BASE is
 * `/media`, a path, and an og:image of "/media/..." is silently dropped by
 * every scraper.
 */
export function defaultOgImage(site?: URL | string): string {
  return `${originOf(site)}/media/2021/04/tribute14.jpg`;
}

/**
 * Organization + WebSite, as one @graph so the two nodes can reference each
 * other. Generated from src/consts.ts SITE — the same phone, address and social
 * profiles the footer renders, so they cannot drift apart.
 *
 * LocalBusiness rather than plain Organization: this is a single fabrication
 * facility with a street address and a service area, which is what the type is
 * for, and it is what earns a knowledge panel for brand searches.
 */
export function organizationJsonld(site?: URL | string) {
  const origin = originOf(site);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'LocalBusiness',
        '@id': `${origin}/#organization`,
        name: 'BolDe Imaging',
        legalName: 'Bolde Imaging Inc.',
        url: `${origin}/`,
        logo: `${origin}/media/2021/04/Bolde_logo_White.png`,
        image: defaultOgImage(site),
        description:
          'Signage manufacturer in Mississauga, Ontario. 2D and 3D signs, channel letters, ' +
          'backlit signs, full-colour LED panels, banners, awnings, construction hoarding, ' +
          'wayfinding and fascia signs, from a 40,000 square foot facility.',
        telephone: '+1-416-241-2800',
        email: 'info@boldeimaging.com',
        foundingDate: '1976',
        address: {
          '@type': 'PostalAddress',
          streetAddress: '5648 McAdam Rd',
          addressLocality: 'Mississauga',
          addressRegion: 'ON',
          postalCode: 'L4Z 1T2',
          addressCountry: 'CA',
        },
        geo: { '@type': 'GeoCoordinates', latitude: 43.6243353, longitude: -79.6636302 },
        sameAs: [
          'https://www.facebook.com/BolDeImaging',
          'https://www.instagram.com/boldeimaginggroup/',
        ],
      },
      {
        '@type': 'WebSite',
        '@id': `${origin}/#website`,
        url: `${origin}/`,
        name: 'BolDe Imaging',
        publisher: { '@id': `${origin}/#organization` },
        inLanguage: 'en-CA',
      },
    ],
  };
}

export default {
  defaultOgImage,

  /**
   * Empty because the live site has none — see the harvest note above. Left in
   * place so adding one later is a one-line change rather than a rediscovery.
   */
  verification: [] as Verification[],

  organizationJsonld,
};
