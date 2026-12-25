// Writes the backend OpenAPI document (implemented endpoints only) to docs/openapi.json. No infrastructure required.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '../src/config/env.js';
import { buildOpenApiSpec } from '../src/config/swagger.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const spec = buildOpenApiSpec(loadEnv({ NODE_ENV: 'development' }));
const out = path.join(root, 'docs', 'openapi.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(spec, null, 2) + '\n');
console.log(`wrote ${out} (${Object.keys(spec.paths).length} paths)`);
