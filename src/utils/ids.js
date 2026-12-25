import mongoose from 'mongoose';
import { ApiError } from './ApiError.js';
import { ERROR_CODES } from '../constants/errorCodes.js';

const HEX24 = /^[a-fA-F0-9]{24}$/;

/** Single place where ids are validated. Accepts only 24-hex strings (not the 12-byte-string quirk of ObjectId.isValid). */
export const isValidObjectId = (v) =>
  (typeof v === 'string' && HEX24.test(v)) || v instanceof mongoose.Types.ObjectId;

export function toObjectId(value, label = 'id') {
  if (!isValidObjectId(value)) throw new ApiError(400, ERROR_CODES.INVALID_ID, `Invalid ${label}`);
  return new mongoose.Types.ObjectId(String(value));
}
export const idToString = (v) => String(toObjectId(v));
