import { TenantRepository } from './base.repository.js';
import { UnansweredQuestion } from '../models/UnansweredQuestion.js';

export class UnansweredQuestionRepository extends TenantRepository {
  constructor(tenant, model = UnansweredQuestion) {
    super(model, tenant);
  }
}
