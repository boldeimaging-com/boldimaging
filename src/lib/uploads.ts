/**
 * Where /ftp/ uploads are stored: any S3-compatible bucket -- a Railway Bucket
 * by default, or Backblaze B2's S3 endpoint, which needs nothing but different
 * values below.
 *
 * Configured entirely from process.env at request time (never import.meta.env,
 * which Vite would inline into the bundle):
 *
 *   UPLOADS_ENDPOINT           e.g. https://t3.storageapi.dev   (Railway ENDPOINT)
 *   UPLOADS_BUCKET             the S3 bucket name                (Railway BUCKET)
 *   UPLOADS_ACCESS_KEY_ID                                        (Railway ACCESS_KEY_ID)
 *   UPLOADS_SECRET_ACCESS_KEY                                    (Railway SECRET_ACCESS_KEY)
 *   UPLOADS_REGION             optional, default `auto`         (Railway REGION)
 *   UPLOADS_PATH_STYLE         `true` only if the bucket's Credentials tab says
 *                              to use path-style URLs; Railway's current
 *                              buckets are virtual-hosted.
 *
 * Railway Buckets are private, so the rep's email carries presigned download
 * links rather than public URLs. SigV4 caps a presigned URL at seven days.
 */
import { AwsClient } from 'aws4fetch';

export const LINK_TTL_SECONDS = 7 * 24 * 60 * 60;

export interface UploadStore {
  put(key: string, body: ArrayBuffer, contentType: string | null): Promise<void>;
  /**
   * A presigned GET link. Defaults to the seven-day maximum the rep's email
   * uses; the admin passes a short TTL and the original filename so a click
   * always downloads under the name the customer gave it.
   */
  signedGetUrl(
    key: string,
    opts?: { ttlSeconds?: number; downloadName?: string; inline?: boolean; contentType?: string },
  ): Promise<string>;
  /** The object as the bucket returns it; check `ok` (404 when missing). */
  get(key: string): Promise<Response>;
}

/** Encode each path segment, keep the slashes. */
const encodeKey = (key: string) => key.split('/').map(encodeURIComponent).join('/');

export function getUploadStore(): UploadStore | null {
  const e = process.env;
  const endpoint = e.UPLOADS_ENDPOINT?.replace(/\/$/, '');
  const bucket = e.UPLOADS_BUCKET;
  if (!endpoint || !bucket || !e.UPLOADS_ACCESS_KEY_ID || !e.UPLOADS_SECRET_ACCESS_KEY) return null;

  const client = new AwsClient({
    accessKeyId: e.UPLOADS_ACCESS_KEY_ID,
    secretAccessKey: e.UPLOADS_SECRET_ACCESS_KEY,
    service: 's3',
    region: e.UPLOADS_REGION || 'auto',
  });

  const base = new URL(endpoint);
  const objectUrl = (key: string) =>
    e.UPLOADS_PATH_STYLE === 'true'
      ? `${base.origin}/${bucket}/${encodeKey(key)}`
      : `${base.protocol}//${bucket}.${base.host}/${encodeKey(key)}`;

  return {
    async put(key, body, contentType) {
      const res = await client.fetch(objectUrl(key), {
        method: 'PUT',
        body,
        headers: contentType ? { 'content-type': contentType } : undefined,
      });
      if (!res.ok) {
        const why = (await res.text().catch(() => '')).slice(0, 200);
        throw new Error(`bucket PUT ${res.status}: ${why}`);
      }
    },

    get(key) {
      return client.fetch(objectUrl(key));
    },

    async signedGetUrl(key, opts = {}) {
      const url = new URL(objectUrl(key));
      const ttl = Math.min(Math.max(opts.ttlSeconds ?? LINK_TTL_SECONDS, 60), LINK_TTL_SECONDS);
      url.searchParams.set('X-Amz-Expires', String(ttl));
      if (opts.downloadName) {
        // RFC 6266: an ASCII fallback plus the exact UTF-8 name.
        const ascii = opts.downloadName.replace(/[^\x20-\x7e]|["\\]/g, '_');
        url.searchParams.set(
          'response-content-disposition',
          `${opts.inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(opts.downloadName)}`,
        );
      }
      // Previews force the type, so the browser renders what the name says.
      if (opts.contentType) url.searchParams.set('response-content-type', opts.contentType);
      const signed = await client.sign(url.toString(), { method: 'GET', aws: { signQuery: true } });
      return signed.url;
    },
  };
}
