import { ApiError } from '../utils/ApiError.js';

/**
 * AI -> backend callbacks (RAG_AI@e7af2663 docs/BACKEND_INTEGRATION.md §4). Authentication has already happened (internalAuth), but
 * NOTHING here authorizes the tenant headers yet. Every handler answers 501: there is deliberately no fake entitlement/approval/
 * success response, because the AI service treats these as authoritative (entitlements and approvals fail CLOSED on its side).
 * Phase 2 implements each handler with resource-level verification (workspace/assistant/KB exist, belong together and are active).
 */
const notImplemented = (key) => (req, _res, next) =>
  next(ApiError.notImplemented(`Internal callback "${key}" is not implemented yet`));

export const internalController = Object.freeze({
  entitlements: notImplemented('entitlements'),
  activeVersion: notImplemented('activeVersion'),
  approvalCreate: notImplemented('approvalCreate'),
  approvalGet: notImplemented('approvalGet'),
  approvalRevoke: notImplemented('approvalRevoke'),
  escalation: notImplemented('escalation'),
  runStatus: notImplemented('runStatus'),
  knowledgeGap: notImplemented('knowledgeGap'),
  knowledgePublished: notImplemented('knowledgePublished'),
  jobStatus: notImplemented('jobStatus'),
});
