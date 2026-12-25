import { z } from 'zod';

const name = z.string().trim().min(1).max(100);
const description = z.string().trim().max(1000);

export const knowledgeSchemas = Object.freeze({
  create: z.strictObject({ name, description: description.optional() }),
  update: z
    .strictObject({ name: name.optional(), description: description.optional() })
    .refine((v) => Object.keys(v).length > 0, 'Nothing to change'),
});
