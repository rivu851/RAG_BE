import { z } from 'zod';
import { WIDGET_COLORS } from '../models/Widget.js';
import { objectIdSchema } from './common.js';

const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
const LOCAL = new Set(['localhost', '127.0.0.1']);

/** "example.com" or a page address becomes its origin. The result goes into a security header, so it is strict. */
const domain = z
  .string()
  .trim()
  .max(200)
  .transform((raw, ctx) => {
    try {
      const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
      const secure = url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL.has(url.hostname));
      if (secure && HOST.test(url.hostname)) return url.origin;
    } catch {
      // reported below
    }
    ctx.addIssue({ code: 'custom', message: `Not a website address: ${raw}` });
    return z.NEVER;
  });

const contact = z
  .string()
  .trim()
  .max(200)
  .refine(
    (v) => v === '' || z.email().safeParse(v).success || /^https:\/\/[^\s]+$/.test(v),
    'Enter an email address or an https:// link',
  );

export const widgetSchemas = Object.freeze({
  save: z.strictObject({
    enabled: z.boolean(),
    domains: z
      .array(domain)
      .max(10)
      .transform((list) => [...new Set(list)]),
    title: z.string().trim().min(1).max(40),
    greeting: z.string().trim().min(1).max(200),
    color: z.enum(WIDGET_COLORS),
    contact,
  }),
  // a visitor's browser makes its own id; knowing it is what lets a conversation continue
  ask: z.strictObject({
    message: z.string().trim().min(1).max(2000),
    conversationId: objectIdSchema.optional(),
    visitorId: z.uuid(),
  }),
});
