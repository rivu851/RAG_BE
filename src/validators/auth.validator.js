import { z } from 'zod';

const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
// bcrypt only reads the first 72 bytes, so longer passwords are refused rather than silently cut
const password = z
  .string()
  .min(10)
  .refine((v) => Buffer.byteLength(v) <= 72, 'Password is too long');

export const authSchemas = Object.freeze({
  register: z.strictObject({ name: z.string().trim().min(1).max(100), email, password }),
  login: z.strictObject({ email, password: z.string().min(1).max(200) }),
});
