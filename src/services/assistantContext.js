import { AssistantRepository } from '../repositories/assistant.repository.js';
import { createTenantContext } from '../utils/tenantContext.js';
import { isValidObjectId } from '../utils/ids.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * The assistant named in the path, looked up inside the caller's workspace, plus the three-id tenant context the AI
 * service requires. Ids for the AI only ever come from here.
 */
export async function loadAssistant(tenant, assistantId, { requireActive = false } = {}) {
  const assistant = isValidObjectId(assistantId)
    ? await new AssistantRepository(tenant).findById(assistantId)
    : null;
  if (!assistant) throw ApiError.notFound('Assistant not found');
  if (requireActive && assistant.status !== 'ACTIVE') throw ApiError.conflict('This assistant is disabled');
  return { assistant, aiTenant: aiTenantFor(tenant, assistant._id, assistant.knowledgeBaseId) };
}

export const aiTenantFor = (tenant, assistantId, knowledgeBaseId) =>
  createTenantContext({
    workspaceId: tenant.workspaceId,
    userId: tenant.userId,
    role: tenant.role,
    assistantId,
    knowledgeBaseId,
  });
