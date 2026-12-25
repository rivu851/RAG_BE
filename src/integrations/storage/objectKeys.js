import crypto from 'node:crypto';
import path from 'node:path';
import { ApiError } from '../../utils/ApiError.js';
import { ERROR_CODES } from '../../constants/errorCodes.js';
import { idToString } from '../../utils/ids.js';

/**
 * All object keys are tenant-prefixed:  tenants/<workspaceId>/<category>/<yyyy>/<uuid>-<safe-filename>
 * A key is only accepted if it was built here or passes assertTenantKey() for the caller's trusted workspace.
 */
export const KEY_ROOT = 'tenants';
export const CATEGORIES = Object.freeze(['knowledge', 'widget-assets', 'exports']);
const SAFE_SEGMENT = /^[A-Za-z0-9._-]{1,120}$/;
const MAX_KEY_LENGTH = 512;

const unsafe = (m) => new ApiError(400, ERROR_CODES.UNSAFE_OBJECT_KEY, m);

export function sanitizeFilename(name) {
  const base = path.posix.basename(String(name ?? '').replace(/\\/g, '/')); // drops any directory part
  const cleaned = base
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/^\.+/, '')
    .replace(/_+/g, '_')
    .slice(-100);
  return cleaned || 'file';
}

export function buildObjectKey({
  workspaceId,
  category,
  filename,
  now = new Date(),
  id = crypto.randomUUID(),
}) {
  if (!CATEGORIES.includes(category)) throw unsafe('Unknown storage category');
  const ws = idToString(workspaceId);
  return `${KEY_ROOT}/${ws}/${category}/${now.getUTCFullYear()}/${id}-${sanitizeFilename(filename)}`;
}

/** Throws unless `key` is a well-formed key inside the given workspace's prefix. Returns the key. */
export function assertTenantKey(key, workspaceId) {
  if (typeof key !== 'string' || key.length === 0 || key.length > MAX_KEY_LENGTH)
    throw unsafe('Invalid object key');
  if (
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u001f\u007f\\]/.test(key) ||
    key.startsWith('/') ||
    key.includes('//') ||
    /%2e|%2f|%5c/i.test(key)
  )
    throw unsafe('Invalid object key');
  const parts = key.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..' || !SAFE_SEGMENT.test(p)))
    throw unsafe('Invalid object key');
  if (parts.length < 5 || parts[0] !== KEY_ROOT) throw unsafe('Invalid object key');
  if (parts[1] !== idToString(workspaceId)) throw unsafe('Object key does not belong to this workspace');
  if (!CATEGORIES.includes(parts[2])) throw unsafe('Invalid object key');
  return key;
}

export const tenantPrefix = (workspaceId) => `${KEY_ROOT}/${idToString(workspaceId)}/`;

// Only what the AI service can parse (pdf, docx, txt, md).
const ALLOWED_TYPES = Object.freeze({
  'application/pdf': ['.pdf'],
  'text/plain': ['.txt'],
  'text/markdown': ['.md', '.markdown'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
});
export const ALLOWED_CONTENT_TYPES = Object.freeze(Object.keys(ALLOWED_TYPES));

/** Content type must be allow-listed AND consistent with the file extension. */
export function assertAllowedFile({ filename, contentType }) {
  const ct = String(contentType ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  const exts = ALLOWED_TYPES[ct];
  if (!exts) throw new ApiError(422, ERROR_CODES.VALIDATION_FAILED, 'Unsupported file type');
  const ext = path.posix.extname(sanitizeFilename(filename)).toLowerCase();
  if (!exts.includes(ext))
    throw new ApiError(422, ERROR_CODES.VALIDATION_FAILED, 'File extension does not match its content type');
  return ct;
}

/** S3 user metadata: lowercase ascii keys, short printable ascii values, bounded count. */
export function sanitizeMetadata(meta = {}) {
  const out = {};
  for (const [k, v] of Object.entries(meta).slice(0, 10)) {
    const key = String(k)
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '')
      .slice(0, 40);

    const val = String(v)
      .replace(/[^\x20-\x7e]/g, '')
      .slice(0, 200);
    if (key && val) out[key] = val;
  }
  return out;
}
