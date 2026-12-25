import multer from 'multer';
import { ApiError } from '../utils/ApiError.js';
import { ERROR_CODES } from '../constants/errorCodes.js';
import { ALLOWED_CONTENT_TYPES } from '../integrations/storage/objectKeys.js';

/**
 * Upload foundation (NOT mounted in Phase 1). Memory storage with hard size/file-count limits and a content-type allow-list;
 * the real knowledge-upload flow (virus scan hook, presigned S3 upload, AI ingestion job) is Phase 2.
 * The client-declared mimetype is only a first filter; storage.assertAllowedFile also checks extension consistency.
 */
export function createUpload({ maxBytes }) {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1, fields: 20, fieldSize: 10_000, parts: 30 },
    fileFilter(_req, file, cb) {
      if (!ALLOWED_CONTENT_TYPES.includes(String(file.mimetype).toLowerCase()))
        return cb(new ApiError(422, ERROR_CODES.VALIDATION_FAILED, 'Unsupported file type'));
      return cb(null, true);
    },
  });
}
