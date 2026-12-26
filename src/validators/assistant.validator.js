import { z } from 'zod';
import { PRODUCT_MODE_VALUES } from '../constants/modes.js';
import { objectIdSchema } from './common.js';

const name = z.string().trim().min(1).max(100);
const mode = z.enum(PRODUCT_MODE_VALUES);

export const assistantSchemas = Object.freeze({
  create: z.strictObject({ name, mode, knowledgeBaseId: objectIdSchema.optional() }),
  update: z
    .strictObject({
      name: name.optional(),
      mode: mode.optional(),
      status: z.enum(['ACTIVE', 'DISABLED']).optional(),
    })
    .refine((v) => Object.keys(v).length > 0, 'Nothing to change'),
});
