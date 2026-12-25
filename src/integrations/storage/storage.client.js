import {
  HeadBucketCommand,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { assertTenantKey, assertAllowedFile, buildObjectKey, sanitizeMetadata } from './objectKeys.js';
import { ApiError } from '../../utils/ApiError.js';

export const MAX_PRESIGN_SECONDS = 900;
const clampExpiry = (s) => Math.max(30, Math.min(Number(s) || 300, MAX_PRESIGN_SECONDS));

/**
 * Tenant-aware S3 helper. Every operation takes a trusted workspaceId and refuses keys outside its prefix.
 * Buckets must be private; this module only ever hands out short-lived presigned URLs.
 */
export function createStorage({ s3, bucket, presign = getSignedUrl, maxUploadBytes = 20_000_000 }) {
  const need = () => {
    if (!s3 || !bucket) throw ApiError.unavailable('Object storage is not configured');
    return s3;
  };
  return {
    isConfigured: () => Boolean(s3 && bucket),
    maxUploadBytes,

    async presignUpload({
      workspaceId,
      category = 'knowledge',
      filename,
      contentType,
      sizeBytes,
      metadata,
      expiresInSeconds = 300,
    }) {
      const client = need();
      const ct = assertAllowedFile({ filename, contentType });
      if (!Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > maxUploadBytes)
        throw new ApiError(422, 'VALIDATION_FAILED', 'File size is out of bounds');
      const key = buildObjectKey({ workspaceId, category, filename });
      const cmd = new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: ct,
        ContentLength: sizeBytes,
        Metadata: sanitizeMetadata({ ...metadata, workspace: String(workspaceId) }),
      });
      const url = await presign(client, cmd, {
        expiresIn: clampExpiry(expiresInSeconds),
        signableHeaders: new Set(['content-type', 'content-length']),
      });
      return {
        key,
        url,
        method: 'PUT',
        headers: { 'Content-Type': ct },
        expiresInSeconds: clampExpiry(expiresInSeconds),
      };
    },

    async presignDownload({ workspaceId, key, expiresInSeconds = 300 }) {
      const client = need();
      assertTenantKey(key, workspaceId);
      const url = await presign(client, new GetObjectCommand({ Bucket: bucket, Key: key }), {
        expiresIn: clampExpiry(expiresInSeconds),
      });
      return { key, url, expiresInSeconds: clampExpiry(expiresInSeconds) };
    },

    async head({ workspaceId, key }) {
      const client = need();
      assertTenantKey(key, workspaceId);
      const r = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      return { size: r.ContentLength, contentType: r.ContentType, metadata: r.Metadata ?? {}, etag: r.ETag };
    },

    async remove({ workspaceId, key }) {
      const client = need();
      assertTenantKey(key, workspaceId);
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },

    async health({ timeoutMs = 3000 } = {}) {
      if (!s3 || !bucket) return { status: 'not_configured' };
      try {
        await s3.send(new HeadBucketCommand({ Bucket: bucket }), {
          abortSignal: AbortSignal.timeout(timeoutMs),
        });
        return { status: 'up' };
      } catch {
        return { status: 'down' };
      }
    },
  };
}
