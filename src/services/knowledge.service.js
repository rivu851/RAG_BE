import { KnowledgeRepository } from '../repositories/knowledge.repository.js';
import { ApiError } from '../utils/ApiError.js';

const view = (k) => ({
  id: String(k._id),
  name: k.name,
  description: k.description,
  activeVersion: k.activeVersion,
});
const found = (doc) => {
  if (!doc) throw ApiError.notFound('Knowledge base not found');
  return view(doc);
};

/** Knowledge bases only. Sources and ingestion are not built yet. */
export const knowledgeService = Object.freeze({
  async list(tenant, page) {
    const repo = new KnowledgeRepository(tenant);
    const [items, total] = await Promise.all([repo.find({}, page), repo.count()]);
    return { items: items.map(view), total };
  },
  get: async (tenant, id) => found(await new KnowledgeRepository(tenant).findById(id)),
  create: async (tenant, data) => view(await new KnowledgeRepository(tenant).create(data)),
  update: async (tenant, id, changes) => found(await new KnowledgeRepository(tenant).updateById(id, changes)),
});
