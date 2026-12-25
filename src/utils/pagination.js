import { z } from 'zod';

export const PAGINATION_DEFAULTS = Object.freeze({ page: 1, limit: 20, maxLimit: 100 });
const schema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(PAGINATION_DEFAULTS.page),
  limit: z.coerce.number().int().min(1).max(PAGINATION_DEFAULTS.maxLimit).default(PAGINATION_DEFAULTS.limit),
});

export function parsePagination(query = {}) {
  const { page, limit } = schema.parse({ page: query.page, limit: query.limit });
  return { page, limit, skip: (page - 1) * limit };
}
export function paginationMeta({ page, limit }, total) {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}
