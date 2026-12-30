import { randomBytes } from 'node:crypto';
import { WidgetRepository, findByPublicKey } from '../repositories/widget.repository.js';
import { loadAssistant } from './assistantContext.js';
import { Workspace } from '../models/Workspace.js';
import { createTenantContext } from '../utils/tenantContext.js';
import { ApiError } from '../utils/ApiError.js';

const PUBLIC_KEY = /^[A-Za-z0-9_-]{22}$/;

const view = (w) => ({
  publicKey: w.publicKey ?? null,
  enabled: w.enabled,
  domains: w.domains,
  title: w.title,
  greeting: w.greeting,
  color: w.color,
  contact: w.contact,
});

const defaults = (assistant) => ({
  enabled: false,
  domains: [],
  title: assistant.name.slice(0, 40),
  greeting: 'Hello! What would you like to know?',
  color: 'green',
  contact: '',
});

/** A published widget with its assistant, or nothing at all: a visitor learns no reason. */
export async function openWidget(key) {
  const gone = () => ApiError.notFound('This chat is not available');
  const widget = PUBLIC_KEY.test(key) ? await findByPublicKey(key) : null;
  if (!widget?.enabled) throw gone();
  const workspace = await Workspace.findById(widget.workspaceId).lean();
  if (workspace?.status !== 'ACTIVE') throw gone();
  const tenant = createTenantContext({ workspaceId: widget.workspaceId });
  const { assistant } = await loadAssistant(tenant, String(widget.assistantId));
  if (assistant.status !== 'ACTIVE') throw gone();
  return { widget, tenant, assistantId: String(assistant._id) };
}

export const widgetService = Object.freeze({
  /** What to show before anything has been saved: the defaults, without a key. */
  async get(tenant, assistantId) {
    const { assistant } = await loadAssistant(tenant, assistantId);
    const found = await new WidgetRepository(tenant).findOne({ assistantId: assistant._id });
    return view(found ?? defaults(assistant));
  },

  async save(tenant, assistantId, input) {
    const { assistant } = await loadAssistant(tenant, assistantId);
    const repo = new WidgetRepository(tenant);
    const found = await repo.findOne({ assistantId: assistant._id });
    const saved = found
      ? await repo.updateById(found._id, input)
      : await repo.create({
          ...input,
          assistantId: assistant._id,
          publicKey: randomBytes(16).toString('base64url'),
        });
    return view(saved);
  },

  async publicConfig(key) {
    const { widget } = await openWidget(key);
    const { title, greeting, color, contact, domains } = view(widget);
    return { title, greeting, color, contact, domains };
  },
});
