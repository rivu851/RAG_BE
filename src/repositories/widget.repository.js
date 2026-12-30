import { TenantRepository } from './base.repository.js';
import { Widget } from '../models/Widget.js';

export class WidgetRepository extends TenantRepository {
  constructor(tenant, model = Widget) {
    super(model, tenant);
  }
}

/** The one lookup made without a tenant: a visitor only has the key, and the widget says whose it is. */
export const findByPublicKey = (publicKey) => Widget.findOne({ publicKey: String(publicKey) }).lean();
