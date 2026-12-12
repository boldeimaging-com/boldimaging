/**
 * Reading the /ftp/ upload record back for /admin/uploads/.
 *
 * The rep's email is a notification with links that expire after seven days.
 * This is the other way in: every batch and every file that actually landed
 * in the bucket, readable whenever someone signs in to the admin, with a fresh
 * link made at the moment of the click (see pages/admin/uploads/file/[id].ts).
 *
 * Unlike submissions.ts, these functions throw: the admin page reports the
 * failure to the person looking, rather than hiding it.
 */
import { getPool } from './db';

export interface UploadFile {
  id: number;
  name: string;
  bytes: number;
}

export interface UploadBatch {
  id: number;
  createdAt: Date;
  fullName: string;
  email: string;
  task: string;
  rep: string;
  message: string | null;
  fileCount: number;
  totalBytes: number;
  uploadStatus: 'receiving' | 'stored' | 'failed';
  uploadError: string | null;
  deliveryStatus: 'pending' | 'sent' | 'failed' | 'unconfigured';
  deliveryError: string | null;
  files: UploadFile[];
}

export const PAGE_SIZE = 50;

export async function listUploads(page = 1): Promise<{ batches: UploadBatch[]; hasMore: boolean }> {
  const db = getPool();
  if (!db) throw new Error('DATABASE_URL is not set');
  const offset = (Math.max(1, page) - 1) * PAGE_SIZE;

  // One query: each batch with its stored files as a JSON array, so the page
  // costs one round trip however many files a batch holds.
  const res = await db.query(
    `SELECT u.id, u.created_at, u.full_name, u.email, u.task, u.rep, u.message,
            u.file_count, u.total_bytes, u.upload_status, u.upload_error,
            u.delivery_status, u.delivery_error,
            COALESCE(
              json_agg(json_build_object('id', f.id, 'name', f.original_name, 'bytes', f.bytes)
                       ORDER BY f.id) FILTER (WHERE f.id IS NOT NULL),
              '[]'
            ) AS files
       FROM ftp_uploads u
       LEFT JOIN ftp_upload_files f ON f.upload_id = u.id
      GROUP BY u.id
      ORDER BY u.created_at DESC, u.id DESC
      LIMIT $1 OFFSET $2`,
    [PAGE_SIZE + 1, offset],
  );

  const rows = res.rows.slice(0, PAGE_SIZE);
  return {
    hasMore: res.rows.length > PAGE_SIZE,
    batches: rows.map((r) => ({
      id: Number(r.id),
      createdAt: new Date(r.created_at),
      fullName: r.full_name,
      email: r.email,
      task: r.task,
      rep: r.rep,
      message: r.message,
      fileCount: Number(r.file_count),
      totalBytes: Number(r.total_bytes),
      uploadStatus: r.upload_status,
      uploadError: r.upload_error,
      deliveryStatus: r.delivery_status,
      deliveryError: r.delivery_error,
      files: (r.files as Array<{ id: string | number; name: string; bytes: string | number }>).map((f) => ({
        id: Number(f.id),
        name: f.name,
        bytes: Number(f.bytes),
      })),
    })),
  };
}

/** The bucket key, original name and size of one stored file, or null if unknown. */
export async function getUploadFile(
  id: number,
): Promise<{ key: string; name: string; bytes: number } | null> {
  const db = getPool();
  if (!db) throw new Error('DATABASE_URL is not set');
  const res = await db.query<{ object_key: string; original_name: string; bytes: string | number }>(
    `SELECT object_key, original_name, bytes FROM ftp_upload_files WHERE id = $1`,
    [id],
  );
  const row = res.rows[0];
  return row ? { key: row.object_key, name: row.original_name, bytes: Number(row.bytes) } : null;
}
