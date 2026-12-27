import { z } from 'zod';
import { QUESTION_STATUS } from '../constants/statuses.js';
import { paginationQuerySchema } from './common.js';

const status = z.enum(Object.values(QUESTION_STATUS));

export const unansweredSchemas = Object.freeze({
  list: paginationQuerySchema.extend({ status: status.default(QUESTION_STATUS.OPEN) }),
  update: z.strictObject({ status }),
});
