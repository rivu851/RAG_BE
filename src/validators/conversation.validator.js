import { z } from 'zod';
import { objectIdSchema } from './common.js';

export const conversationSchemas = Object.freeze({
  // 2000 is the AI service's question limit
  send: z.strictObject({
    message: z.string().trim().min(1).max(2000),
    conversationId: objectIdSchema.optional(),
  }),
  rename: z.strictObject({ title: z.string().trim().min(1).max(80) }),
});
