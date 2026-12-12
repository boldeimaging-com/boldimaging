import type { APIRoute } from 'astro';
import { isSignedIn } from '../../../../lib/admin-auth';
import { previewFor } from '../../../../lib/preview';
import { getUploadFile } from '../../../../lib/upload-log';
import { getUploadStore } from '../../../../lib/uploads';

/**
 * GET /admin/uploads/preview/<id>/ — show one uploaded file in the browser,
 * signed in only. The thumbnails and PDF first pages on /admin/uploads/.
 *
 * Images: like ./file/[id].ts it redirects to a fresh presigned link rather
 * than streaming the file through this server, but asks the bucket to serve
 * it inline and with the type its name says (lib/preview.ts), so the browser
 * draws it instead of downloading it.
 *
 * PDFs are streamed through this server instead. The page draws their first
 * page with PDF.js, which has to read the bytes from script, and the bucket
 * sends no CORS headers; served from this origin, the same response also
 * opens in the browser's own PDF viewer when the tile is clicked. PDFs are
 * capped at 60 MB for a preview (lib/preview.ts). Only images and PDFs get one.
 */
export const prerender = false;

const LINK_SECONDS = 60 * 60;

const notFound = () =>
  new Response('No preview', { status: 404, headers: { 'cache-control': 'no-store' } });

export const GET: APIRoute = async ({ params, cookies }) => {
  if (!isSignedIn(cookies)) return new Response('Please sign in.', { status: 401 });

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return notFound();

  const store = getUploadStore();
  if (!store) return notFound();

  const file = await getUploadFile(id).catch(() => null);
  if (!file) return notFound();

  const preview = previewFor(file.name, file.bytes);
  if (!preview.kind) return notFound();

  if (preview.kind === 'pdf') {
    const res = await store.get(file.key).catch(() => null);
    if (!res?.ok || !res.body) return notFound();
    const ascii = file.name.replace(/[^\x20-\x7e]|["\\]/g, '_');
    const headers: Record<string, string> = {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      'cache-control': 'private, max-age=600',
      'x-content-type-options': 'nosniff',
      'x-robots-tag': 'noindex, nofollow',
    };
    const length = res.headers.get('content-length');
    if (length) headers['content-length'] = length;
    return new Response(res.body, { status: 200, headers });
  }

  const url = await store.signedGetUrl(file.key, {
    ttlSeconds: LINK_SECONDS,
    downloadName: file.name,
    inline: true,
    contentType: preview.type,
  });
  return new Response(null, {
    status: 302,
    headers: { location: url, 'cache-control': 'private, max-age=600', 'x-robots-tag': 'noindex, nofollow' },
  });
};
