import { Workspace } from '../models/Workspace.js';
import { Assistant } from '../models/Assistant.js';
import { KnowledgeBase } from '../models/KnowledgeBase.js';
import { PRODUCT_MODES } from '../constants/modes.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * The tenant headers of an AI callback are only a claim. Nothing is read or written until the workspace, assistant and
 * knowledge base are found AND belong together.
 */
async function verifyClaim({ workspaceId, assistantId, knowledgeBaseId }) {
  const [workspace, assistant, knowledgeBase] = await Promise.all([
    Workspace.findById(workspaceId).lean(),
    Assistant.findOne({ _id: assistantId, workspaceId, knowledgeBaseId }).lean(),
    KnowledgeBase.findOne({ _id: knowledgeBaseId, workspaceId }).lean(),
  ]);
  if (!workspace || !assistant || !knowledgeBase) throw ApiError.notFound('Unknown tenant resource');
  return { workspace, assistant, knowledgeBase };
}

const same = (pathId, claimId) => {
  if (pathId.toLowerCase() !== claimId.toLowerCase()) throw ApiError.notFound('Unknown tenant resource');
};

export const aiCallbackService = Object.freeze({
  /** AGENTIC_RAG needs both the workspace's entitlement and an assistant configured for it. */
  async entitlements(claim, workspaceId) {
    same(workspaceId, claim.workspaceId);
    const { workspace, assistant } = await verifyClaim(claim);
    const agentic = [workspace.serviceMode, assistant.mode].every((m) => m === PRODUCT_MODES.AGENTIC_RAG);
    return {
      serviceMode: agentic ? PRODUCT_MODES.AGENTIC_RAG : PRODUCT_MODES.RAG_ONLY,
      enabled: workspace.status === 'ACTIVE' && assistant.status === 'ACTIVE',
    };
  },

  async activeVersion(claim, knowledgeBaseId) {
    same(knowledgeBaseId, claim.knowledgeBaseId);
    const { knowledgeBase } = await verifyClaim(claim);
    return { activeVersion: knowledgeBase.activeVersion };
  },

  /** Idempotent and order-independent: the active version only moves forward. A deletion sends no version. */
  async knowledgePublished(claim, { knowledgeVersion }) {
    await verifyClaim(claim);
    if (Number.isInteger(knowledgeVersion))
      await KnowledgeBase.updateOne(
        { _id: claim.knowledgeBaseId, workspaceId: claim.workspaceId },
        { $max: { activeVersion: knowledgeVersion } },
      );
    return { ok: true };
  },
});
