import { z } from 'zod';
import { aiCallbackService } from '../services/aiCallback.service.js';
import { recordJobStatus } from '../services/knowledgeSource.service.js';
import { INGESTION_JOB_STATUS } from '../constants/statuses.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * AI -> backend callbacks (RAG_AI docs/BACKEND_INTEGRATION.md §4). Authentication has already happened (internalAuth).
 * Implemented handlers verify the tenant claim against the database and answer with PLAIN JSON (the AI reads the fields
 * at the top level, not inside the public API envelope). The rest answer 501: there is deliberately no fake approval or
 * success response, because the AI treats these as authoritative.
 */
const notImplemented = (key) => (req, _res, next) =>
  next(ApiError.notImplemented(`Internal callback "${key}" is not implemented yet`));

const publishedEvent = z.object({
  event: z.string(),
  sourceId: z.string().nullish(),
  knowledgeVersion: z.number().int().min(0).nullish(),
});

const jobReport = z.object({
  status: z.enum(Object.values(INGESTION_JOB_STATUS)),
  detail: z.string().nullish(),
});

const gapReport = z.object({
  gapId: z.string().regex(/^[a-fA-F0-9]{24}$/),
  question: z.string().trim().min(1).max(500),
  occurrences: z.number().int().min(1),
});

const reply = (fn) => asyncHandler(async (req, res) => res.json(await fn(req)));

export const internalController = Object.freeze({
  entitlements: reply((req) =>
    aiCallbackService.entitlements(req.internalTenantClaim, req.params.workspaceId),
  ),
  activeVersion: reply((req) => aiCallbackService.activeVersion(req.internalTenantClaim, req.params.kbId)),
  knowledgePublished: reply((req) =>
    aiCallbackService.knowledgePublished(req.internalTenantClaim, publishedEvent.parse(req.body ?? {})),
  ),
  approvalCreate: notImplemented('approvalCreate'),
  approvalGet: notImplemented('approvalGet'),
  approvalRevoke: notImplemented('approvalRevoke'),
  escalation: notImplemented('escalation'),
  runStatus: notImplemented('runStatus'),
  knowledgeGap: reply((req) =>
    aiCallbackService.knowledgeGap(req.internalTenantClaim, gapReport.parse(req.body ?? {})),
  ),
  jobStatus: reply((req) => {
    const { status, detail } = jobReport.parse(req.body ?? {});
    return recordJobStatus(req.params.jobId, status, detail);
  }),
});
