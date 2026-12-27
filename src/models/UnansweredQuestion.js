import mongoose from 'mongoose';
import { QUESTION_STATUS } from '../constants/statuses.js';

// Tenant-owned: access it only through TenantRepository (the AI callback writes it after verifying the tenant claim).
// Backend-owned collection: see docs/DATABASE_OWNERSHIP.md.
const { ObjectId } = mongoose.Schema.Types;
const schema = new mongoose.Schema(
  {
    workspaceId: { type: ObjectId, required: true },
    assistantId: { type: ObjectId, required: true },
    knowledgeBaseId: { type: ObjectId, required: true },
    // the AI service's id for this question; it groups rewordings under one gap
    gapId: { type: String, required: true },
    question: { type: String, required: true },
    // normalised wording, to notice a resolved question being asked again between the AI's reports
    questionKey: { type: String, required: true },
    // as of the AI's last report: it reports the 1st, 10th, 50th and 250th time only
    occurrences: { type: Number, required: true },
    status: { type: String, enum: Object.values(QUESTION_STATUS), default: QUESTION_STATUS.OPEN },
    lastSeenAt: { type: Date, required: true },
  },
  { timestamps: true, strict: true, collection: 'unanswered_questions' },
);
schema.index({ workspaceId: 1, assistantId: 1, gapId: 1 }, { unique: true });
schema.index({ workspaceId: 1, assistantId: 1, status: 1, lastSeenAt: -1 });

export const UnansweredQuestion =
  mongoose.models.UnansweredQuestion ?? mongoose.model('UnansweredQuestion', schema);
export const UNANSWEREDQUESTION_COLLECTION = 'unanswered_questions';
