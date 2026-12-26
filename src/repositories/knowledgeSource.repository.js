import { TenantRepository } from './base.repository.js';
import { KnowledgeSource } from '../models/KnowledgeSource.js';

export class KnowledgeSourceRepository extends TenantRepository {
  constructor(tenant, model = KnowledgeSource) {
    super(model, tenant);
  }
}
