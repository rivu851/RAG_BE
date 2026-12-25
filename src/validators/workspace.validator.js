import { z } from 'zod';
import { WORKSPACE_ROLE_VALUES } from '../constants/roles.js';

const name = z.string().trim().min(1).max(100);
const domains = z.array(z.string().trim().toLowerCase().min(1).max(253)).max(20);
const role = z.enum(WORKSPACE_ROLE_VALUES);
const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const atLeastOne = (v) => Object.keys(v).length > 0;

export const workspaceSchemas = Object.freeze({
  create: z.strictObject({ name, domains: domains.optional() }),
  update: z
    .strictObject({ name: name.optional(), domains: domains.optional() })
    .refine(atLeastOne, 'Nothing to change'),
  addMember: z.strictObject({ email, role }),
  updateMember: z.strictObject({ role }),
});
