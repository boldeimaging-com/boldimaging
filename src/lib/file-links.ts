/**
 * Download links for the rep's /ftp/ email, on the site's own domain.
 *
 * The email used to carry the bucket's presigned URLs: a long query string of
 * X-Amz-* tokens on a storage host the rep has never heard of
 * (t3.storageapi.dev). That is the shape phishing filters look for, and
 * Microsoft 365 quarantined the email for it. So the email now links to
 *
 *   https://<this site>/files/<file id>/<expiry>/<signature>/
 *
 * and pages/files/[id]/[exp]/[sig].ts checks the signature and expiry, then
 * redirects to a fresh short-lived presigned URL. The rep clicks and downloads
 * exactly as before; only the BolDe domain appears in the email.
 *
 * The signature is an HMAC of the file id and expiry under FILE_LINK_SECRET, a
 * runtime variable (read per request from process.env, never
 * import.meta.env). Without it, fileLinksConfigured() is false and the email
 * falls back to the presigned URLs, so nothing breaks before it is set.
 * Changing the secret voids every link already emailed; the files stay
 * reachable through /admin/uploads/.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/** How long an emailed link works. Not capped by SigV4: the redirect is minted per click. */
export const FILE_LINK_DAYS = 30;

const secret = () => process.env.FILE_LINK_SECRET || '';

export const fileLinksConfigured = () => secret().length >= 32;

const sign = (id: number, exp: number) =>
  createHmac('sha256', secret()).update(`ftp-file:${id}:${exp}`).digest('base64url');

/** Hash both sides first so the comparison is constant time whatever the lengths. */
const same = (a: string, b: string) =>
  timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

/** An absolute link for the email. `origin` is the site the upload came in on. */
export function fileLink(origin: string, id: number, now = Date.now()): string {
  const exp = Math.floor(now / 1000) + FILE_LINK_DAYS * 24 * 60 * 60;
  return `${origin}/files/${id}/${exp}/${sign(id, exp)}/`;
}

/** 'ok', 'expired' or 'invalid' for the three path segments of a link. */
export function checkFileLink(
  idParam: string | undefined,
  expParam: string | undefined,
  sig: string | undefined,
  now = Date.now(),
): { status: 'ok'; id: number } | { status: 'expired' | 'invalid' } {
  if (!fileLinksConfigured() || !idParam || !expParam || !sig) return { status: 'invalid' };
  if (!/^\d{1,15}$/.test(idParam) || !/^\d{1,12}$/.test(expParam)) return { status: 'invalid' };
  const id = Number(idParam);
  const exp = Number(expParam);
  if (id <= 0 || !same(sig, sign(id, exp))) return { status: 'invalid' };
  if (exp * 1000 < now) return { status: 'expired' };
  return { status: 'ok', id };
}
