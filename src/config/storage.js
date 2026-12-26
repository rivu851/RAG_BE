import { S3Client } from '@aws-sdk/client-s3';

/** S3-compatible client. A custom endpoint (MinIO, R2, …) implies path-style addressing. Credentials never leave this module. */
export function createS3Client(config) {
  const s = config.storage;
  if (!(s.bucket && s.accessKey && s.secretKey && s.region)) return null;
  return new S3Client({
    region: s.region,
    endpoint: s.endpoint || undefined,
    forcePathStyle: Boolean(s.endpoint),
    credentials: { accessKeyId: s.accessKey, secretAccessKey: s.secretKey },
    maxAttempts: 3,
    // Otherwise the SDK signs the checksum of an EMPTY body into presigned upload URLs and S3 rejects the real file.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    requestHandler: { requestTimeout: 15000, connectionTimeout: 5000 },
  });
}
