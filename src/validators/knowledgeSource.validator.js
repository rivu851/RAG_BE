import { z } from 'zod';
import { SOURCE_TYPE } from '../constants/statuses.js';

const name = z.string().trim().min(1).max(300).optional();
const url = z
  .string()
  .trim()
  .max(2048)
  .pipe(z.url({ protocol: /^https?$/ }));
const allowedDomains = z.array(z.string().trim().min(1).max(253)).max(20).optional();
const web = { name, url, allowedDomains };

/** Field names follow the AI service's ingestion spec. */
export const knowledgeSourceSchemas = Object.freeze({
  create: z.discriminatedUnion('type', [
    z.strictObject({
      type: z.literal(SOURCE_TYPE.RAW_TEXT),
      name: z.string().trim().min(1).max(300),
      text: z.string().trim().min(1).max(500_000),
    }),
    z.strictObject({ type: z.literal(SOURCE_TYPE.WEBSITE_URL), ...web }),
    z.strictObject({
      type: z.literal(SOURCE_TYPE.WEBSITE_CRAWL),
      ...web,
      maxPages: z.number().int().min(1).max(5000).optional(),
      maxDepth: z.number().int().min(0).max(10).optional(),
    }),
    z.strictObject({
      type: z.literal(SOURCE_TYPE.SITEMAP),
      ...web,
      maxPages: z.number().int().min(1).max(5000).optional(),
    }),
    z.strictObject({
      type: z.literal(SOURCE_TYPE.FILE),
      name,
      filename: z.string().trim().min(1).max(255),
      contentType: z.string().trim().min(1).max(200),
      sizeBytes: z.number().int().positive(),
    }),
  ]),
});
