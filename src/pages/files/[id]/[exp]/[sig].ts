import type { APIRoute } from 'astro';
import { checkFileLink } from '../../../../lib/file-links';
import { getUploadFile } from '../../../../lib/upload-log';
import { getUploadStore } from '../../../../lib/uploads';

/**
 * GET /files/<id>/<exp>/<sig>/ — the download link in the rep's /ftp/ email.
 *
 * Checks the link's signature and expiry (lib/file-links.ts), then redirects
 * to a presigned URL made at the moment of the click, so the browser downloads
 * straight from the private bucket under the name the customer gave the file.
 * Same mechanism as /admin/uploads/file/<id>/, without the sign-in: the signed
 * link is the permission.
 */
export const prerender = false;

const REDIRECT_SECONDS = 15 * 60;

const page = (status: number, text: string) =>
  new Response(text, {
    status,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
    },
  });

export const GET: APIRoute = async ({ params }) => {
  const link = checkFileLink(params.id, params.exp, params.sig);
  if (link.status !== 'ok') {
    return link.status === 'expired'
      ? page(
          410,
          'This download link has expired. Please ask BolDe Imaging for a new one: info@boldeimaging.com or (416) 241 2800.\n',
        )
      : page(404, 'Not found.\n');
  }

  const store = getUploadStore();
  if (!store) return page(503, 'File storage is not connected. Please try again later.\n');

  let file: { key: string; name: string } | null;
  try {
    file = await getUploadFile(link.id);
  } catch {
    return page(503, 'The file record could not be read. Please try again in a minute.\n');
  }
  if (!file) return page(404, 'That file is no longer available.\n');

  const url = await store.signedGetUrl(file.key, { ttlSeconds: REDIRECT_SECONDS, downloadName: file.name });
  return new Response(null, {
    status: 302,
    headers: { location: url, 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' },
  });
};
