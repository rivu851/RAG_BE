import { KnowledgeSourceRepository } from '../repositories/knowledgeSource.repository.js';
import { KnowledgeSource } from '../models/KnowledgeSource.js';
import { loadAssistant, aiTenantFor } from './assistantContext.js';
import { SOURCE_STATE as S, SOURCE_TYPE, INGESTION_JOB_STATUS as JOB } from '../constants/statuses.js';
import { ApiError } from '../utils/ApiError.js';

const FILE = SOURCE_TYPE.FILE;
const IN_FLIGHT = [S.QUEUED, S.PROCESSING];
const FROM_JOB = Object.freeze({
  [JOB.QUEUED]: S.QUEUED,
  [JOB.RUNNING]: S.PROCESSING,
  [JOB.RETRYING]: S.PROCESSING,
  [JOB.SUCCEEDED]: S.READY,
  [JOB.FAILED]: S.FAILED,
});
const short = (text) => (text ? String(text).slice(0, 500) : undefined);

const view = (s) => ({
  id: String(s._id),
  type: s.type,
  name: s.name,
  url: s.url,
  filename: s.filename,
  status: s.status,
  error: s.error,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt,
});

function specFor(s) {
  const spec = { sourceType: s.type, name: s.name };
  if (s.type === FILE)
    spec.file = { filename: s.filename, storageKey: s.storageKey, contentType: s.contentType };
  else if (s.type === SOURCE_TYPE.RAW_TEXT) spec.text = s.text;
  else {
    spec.url = s.url;
    if (s.allowedDomains?.length) spec.allowedDomains = s.allowedDomains;
    if (s.maxPages) spec.maxPages = s.maxPages;
    if (s.maxDepth !== undefined && s.maxDepth !== null) spec.maxDepth = s.maxDepth;
  }
  return spec;
}

/** The AI reports a finished job here (token only, no tenant). The job id it was given at submit is the lookup key. */
export async function recordJobStatus(jobId, status, detail) {
  const next = FROM_JOB[status];
  const found = await KnowledgeSource.findOneAndUpdate(
    { aiJobId: jobId, status: { $in: IN_FLIGHT } },
    { $set: { status: next, error: next === S.FAILED ? short(detail) : '' } },
  ).lean();
  if (!found && !(await KnowledgeSource.exists({ aiJobId: jobId }))) throw ApiError.notFound('Unknown job');
  return { ok: true };
}

export function createKnowledgeSourceService({ ai, storage, logger }) {
  async function find(tenant, assistant, id) {
    const source = await new KnowledgeSourceRepository(tenant).findById(id);
    if (!source || String(source.knowledgeBaseId) !== String(assistant.knowledgeBaseId))
      throw ApiError.notFound('Source not found');
    return source;
  }

  /** The AI's job callback is best-effort, so unfinished sources are also checked when they are read. */
  async function refresh(tenant, source, requestId) {
    if (!IN_FLIGHT.includes(source.status) || !source.aiJobId || !ai.isConfigured()) return source;
    try {
      const { data } = await ai.client().request('ingestionJobGet', {
        tenant: aiTenantFor(tenant, source.assistantId, source.knowledgeBaseId),
        params: { jobId: source.aiJobId },
        requestId,
      });
      const status = FROM_JOB[data.status];
      if (!status || status === source.status) return source;
      const updated = await new KnowledgeSourceRepository(tenant).updateOne(
        { _id: source._id, aiJobId: source.aiJobId },
        { status, error: status === S.FAILED ? short(data.error) : '' },
      );
      return updated ?? source;
    } catch {
      return source; // show the last known state; the next read tries again
    }
  }

  /** Claims the source (so two requests cannot submit it at once) and hands it to the AI service. */
  async function submit(tenant, source, from, requestId) {
    const repo = new KnowledgeSourceRepository(tenant);
    const claimed = await repo.updateOne(
      { _id: source._id, status: { $in: from } },
      { $set: { status: S.QUEUED, error: '', aiJobId: '' }, $inc: { attempts: 1 } },
    );
    if (!claimed) throw ApiError.conflict('This source is already being processed');
    try {
      const { data } = await ai.client().request('ingestionJobCreate', {
        tenant: aiTenantFor(tenant, claimed.assistantId, claimed.knowledgeBaseId),
        requestId,
        body: {
          spec: specFor(claimed),
          idempotencyKey: `src-${claimed._id}-${claimed.attempts}`,
          ...(claimed.aiSourceId ? { sourceId: claimed.aiSourceId, force: true } : {}),
        },
      });
      return await repo.updateById(claimed._id, {
        aiJobId: data.jobId,
        aiSourceId: data.sourceId,
        status: FROM_JOB[data.status] ?? S.QUEUED,
        error: data.status === JOB.FAILED ? short(data.error) : '',
      });
    } catch (err) {
      await repo.updateById(claimed._id, {
        status: S.FAILED,
        error: 'Could not submit it to the AI service',
      });
      throw err;
    }
  }

  return Object.freeze({
    async list(tenant, assistantId, page, requestId) {
      const { assistant } = await loadAssistant(tenant, assistantId);
      const repo = new KnowledgeSourceRepository(tenant);
      const filter = { knowledgeBaseId: assistant.knowledgeBaseId };
      const [items, total] = await Promise.all([
        repo.find(filter, { ...page, sort: { createdAt: -1 } }),
        repo.count(filter),
      ]);
      const fresh = await Promise.all(items.map((s) => refresh(tenant, s, requestId)));
      return { items: fresh.map(view), total };
    },

    async get(tenant, assistantId, id, requestId) {
      const { assistant } = await loadAssistant(tenant, assistantId);
      return view(await refresh(tenant, await find(tenant, assistant, id), requestId));
    },

    /** Text and web sources are submitted at once. A file first gets an upload URL and is submitted by sync(). */
    async create(tenant, assistantId, input, requestId) {
      const { assistant } = await loadAssistant(tenant, assistantId, { requireActive: true });
      ai.client(); // fail before writing anything when the AI service is not configured
      const repo = new KnowledgeSourceRepository(tenant);
      const base = { knowledgeBaseId: assistant.knowledgeBaseId, assistantId: assistant._id };
      if (input.type !== FILE) {
        const created = await repo.create({
          ...input,
          ...base,
          name: input.name ?? input.url,
          status: S.PENDING_UPLOAD,
        });
        return view(await submit(tenant, created, [S.PENDING_UPLOAD], requestId));
      }
      const { sizeBytes, ...file } = input;
      const upload = await storage.presignUpload({
        workspaceId: tenant.workspaceId,
        filename: file.filename,
        contentType: file.contentType,
        sizeBytes,
      });
      const created = await repo.create({
        ...file,
        ...base,
        name: file.name ?? file.filename,
        storageKey: upload.key,
        status: S.PENDING_UPLOAD,
      });
      const { url, method, headers, expiresInSeconds } = upload;
      return { ...view(created), upload: { url, method, headers, expiresInSeconds } };
    },

    /** Submits an uploaded file, retries a failed source or re-indexes a ready one. */
    async sync(tenant, assistantId, id, requestId) {
      const { assistant } = await loadAssistant(tenant, assistantId, { requireActive: true });
      const source = await refresh(tenant, await find(tenant, assistant, id), requestId);
      if (source.type === FILE) {
        let stored;
        try {
          stored = await storage.head({ workspaceId: tenant.workspaceId, key: source.storageKey });
        } catch (err) {
          if (err?.name !== 'NotFound') throw err;
          throw ApiError.validation('Upload the file first');
        }
        if (stored.size > storage.maxUploadBytes) throw ApiError.validation('The uploaded file is too large');
      }
      return view(await submit(tenant, source, [S.PENDING_UPLOAD, S.READY, S.FAILED], requestId));
    },

    /** Removes the indexed content first, so nothing keeps being answered from a source that looks deleted. */
    async remove(tenant, assistantId, id, requestId) {
      const { assistant } = await loadAssistant(tenant, assistantId);
      const repo = new KnowledgeSourceRepository(tenant);
      const source = await refresh(tenant, await find(tenant, assistant, id), requestId);
      const claimed = await repo.updateOne(
        { _id: source._id, status: { $nin: IN_FLIGHT } },
        { status: S.DELETING },
      );
      if (!claimed) throw ApiError.conflict('Wait until processing has finished');
      try {
        if (claimed.aiSourceId) {
          await ai.client().request('knowledgeSourceDelete', {
            tenant: aiTenantFor(tenant, claimed.assistantId, claimed.knowledgeBaseId),
            params: { sourceId: claimed.aiSourceId },
            requestId,
          });
        }
      } catch (err) {
        if (err?.upstreamStatus !== 404) {
          await repo.updateById(claimed._id, { status: source.status });
          throw err;
        }
      }
      if (claimed.storageKey) {
        try {
          await storage.remove({ workspaceId: tenant.workspaceId, key: claimed.storageKey });
        } catch (err) {
          logger?.warn(
            { event: 'orphaned_upload', errorName: err?.name, requestId },
            'Stored file not removed',
          );
        }
      }
      await repo.deleteById(claimed._id);
      return { id: String(claimed._id), deleted: true };
    },
  });
}
