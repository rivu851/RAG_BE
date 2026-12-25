// Thin service facade over integrations/storage (kept separate so controllers never import SDK code).
export { createStorage } from '../integrations/storage/storage.client.js';
export {
  buildObjectKey,
  assertTenantKey,
  assertAllowedFile,
  tenantPrefix,
} from '../integrations/storage/objectKeys.js';
