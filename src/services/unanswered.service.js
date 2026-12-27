import { UnansweredQuestionRepository } from '../repositories/unansweredQuestion.repository.js';
import { loadAssistant } from './assistantContext.js';
import { QUESTION_STATUS } from '../constants/statuses.js';
import { questionKey } from '../utils/questionKey.js';
import { isValidObjectId } from '../utils/ids.js';
import { ApiError } from '../utils/ApiError.js';

const view = (q) => ({
  id: String(q._id),
  question: q.question,
  occurrences: q.occurrences,
  status: q.status,
  lastSeenAt: q.lastSeenAt,
});

/** A question marked as answered that still cannot be answered goes back on the list. */
export async function reopenIfResolved(tenant, assistantId, question) {
  const repo = new UnansweredQuestionRepository(tenant);
  const hit = await repo.findOne({
    assistantId,
    questionKey: questionKey(question),
    status: QUESTION_STATUS.RESOLVED,
  });
  if (hit) await repo.updateById(hit._id, { status: QUESTION_STATUS.OPEN, lastSeenAt: new Date() });
}

export const unansweredService = Object.freeze({
  async list(tenant, assistantId, { status, ...page }) {
    const { assistant } = await loadAssistant(tenant, assistantId);
    const repo = new UnansweredQuestionRepository(tenant);
    const filter = { assistantId: assistant._id, status };
    const [items, total] = await Promise.all([
      repo.find(filter, { ...page, sort: { lastSeenAt: -1, _id: -1 } }),
      repo.count(filter),
    ]);
    return { items: items.map(view), total };
  },

  async setStatus(tenant, assistantId, id, status) {
    const { assistant } = await loadAssistant(tenant, assistantId);
    const updated = isValidObjectId(id)
      ? await new UnansweredQuestionRepository(tenant).updateOne(
          { _id: id, assistantId: assistant._id },
          { status },
        )
      : null;
    if (!updated) throw ApiError.notFound('Question not found');
    return view(updated);
  },
});
