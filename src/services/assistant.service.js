import { AssistantRepository } from '../repositories/assistant.repository.js';
import { KnowledgeRepository } from '../repositories/knowledge.repository.js';
import { Workspace } from '../models/Workspace.js';
import { PRODUCT_MODES } from '../constants/modes.js';
import { ERROR_CODES } from '../constants/errorCodes.js';
import { toObjectId } from '../utils/ids.js';
import { ApiError } from '../utils/ApiError.js';

const view = (a) => ({
  id: String(a._id),
  name: a.name,
  mode: a.mode,
  status: a.status,
  knowledgeBaseId: String(a.knowledgeBaseId),
});

async function assertModeAllowed(tenant, mode) {
  if (mode !== PRODUCT_MODES.AGENTIC_RAG) return;
  const workspace = await Workspace.findById(tenant.workspaceId).lean();
  if (workspace?.serviceMode !== PRODUCT_MODES.AGENTIC_RAG)
    throw ApiError.forbidden(
      'This workspace is not entitled to AGENTIC_RAG',
      ERROR_CODES.AI_ENTITLEMENT_REQUIRED,
    );
}

export const assistantService = Object.freeze({
  async list(tenant, page) {
    const repo = new AssistantRepository(tenant);
    const [items, total] = await Promise.all([repo.find({}, page), repo.count()]);
    return { items: items.map(view), total };
  },

  async get(tenant, id) {
    const found = await new AssistantRepository(tenant).findById(id);
    if (!found) throw ApiError.notFound('Assistant not found');
    return view(found);
  },

  /**
   * Assistants of one workspace may share a knowledge base (the AI scopes knowledge by workspace + knowledge base).
   * Without a knowledgeBaseId a new, empty one is created.
   */
  async create(tenant, { name, mode, knowledgeBaseId }) {
    await assertModeAllowed(tenant, mode);
    const assistants = new AssistantRepository(tenant);
    const bases = new KnowledgeRepository(tenant);
    let kbId;
    if (knowledgeBaseId) {
      kbId = toObjectId(knowledgeBaseId, 'knowledgeBaseId');
      if (!(await bases.findById(kbId))) throw ApiError.notFound('Knowledge base not found');
    } else {
      kbId = (await bases.create({ name }))._id;
    }
    try {
      return view(await assistants.create({ name, mode, knowledgeBaseId: kbId }));
    } catch (err) {
      if (!knowledgeBaseId) await bases.deleteById(kbId);
      throw err;
    }
  },

  async update(tenant, id, changes) {
    await assertModeAllowed(tenant, changes.mode);
    const updated = await new AssistantRepository(tenant).updateById(id, changes);
    if (!updated) throw ApiError.notFound('Assistant not found');
    return view(updated);
  },
});
