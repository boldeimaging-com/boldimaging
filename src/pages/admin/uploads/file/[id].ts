import type { APIRoute } from 'astro';
import { isSignedIn } from '../../../../lib/admin-auth';
import { getUploadFile } from '../../../../lib/upload-log';
import { getUploadStore } from '../../../../lib/uploads';

/**
 * GET /admin/uploads/file/<id>/ — download one file a customer sent through
 * /ftp/, signed in only.
 *
 * The bucket is private. Rather than stream up to 350 MB through this server,
 * this makes a fresh presigned link at the moment of the click and redirects
 * to it, so the browser downloads straight from the bucket. The link lives one
 * hour and names the file as the customer named it. Because it is made on
 * demand, it never expires the way the emailed links do.
 */
export const prerender = false;

const LINK_SECONDS = 60 * 60;

export const GET: APIRoute = async ({ params, cookies, redirect }) => {
  if (!isSignedIn(cookies)) return redirect('/admin/?err=Please+sign+in.', 303);

  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return new Response('Not found', { status: 404 });

  const store = getUploadStore();
  if (!store) return redirect('/admin/uploads/?err=File+storage+is+not+connected.', 303);

  let file: { key: string; name: string } | null;
  try {
    file = await getUploadFile(id);
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return redirect(`/admin/uploads/?${new URLSearchParams({ err: `Could not read the database: ${why}` })}`, 303);
  }
  if (!file) return redirect('/admin/uploads/?err=That+file+is+not+in+the+record.', 303);

  const url = await store.signedGetUrl(file.key, { ttlSeconds: LINK_SECONDS, downloadName: file.name });
  return new Response(null, {
    status: 302,
    headers: { location: url, 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' },
  });
};
