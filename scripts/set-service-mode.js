// Operator command: grants or removes a workspace's AGENTIC_RAG entitlement (there is no billing yet).
//   npm run workspace:mode -- <workspaceId> <RAG_ONLY|AGENTIC_RAG>
import mongoose from 'mongoose';
import { getEnv } from '../src/config/env.js';
import { Workspace } from '../src/models/Workspace.js';
import { PRODUCT_MODE_VALUES } from '../src/constants/modes.js';
import { isValidObjectId } from '../src/utils/ids.js';

const [id, mode] = process.argv.slice(2);
if (!isValidObjectId(id) || !PRODUCT_MODE_VALUES.includes(mode)) {
  console.error(`usage: npm run workspace:mode -- <workspaceId> <${PRODUCT_MODE_VALUES.join('|')}>`);
  process.exit(1);
}
const { mongo } = getEnv();
await mongoose.connect(mongo.uri, { dbName: mongo.dbName });
const updated = await Workspace.findByIdAndUpdate(id, { $set: { serviceMode: mode } }, { new: true });
console.log(updated ? `${id} is now ${updated.serviceMode}` : 'No such workspace');
await mongoose.disconnect();
process.exit(updated ? 0 : 1);
