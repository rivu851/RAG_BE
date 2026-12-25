// Creates the indexes the backend relies on (unique email, one membership per user and workspace).
// Development builds them automatically; production does not, so run this once per deployment.
import mongoose from 'mongoose';
import { getEnv } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { Workspace } from '../src/models/Workspace.js';
import { Membership } from '../src/models/Membership.js';
import { Assistant } from '../src/models/Assistant.js';
import { KnowledgeBase } from '../src/models/KnowledgeBase.js';

const { mongo } = getEnv();
await mongoose.connect(mongo.uri, { dbName: mongo.dbName });
for (const model of [User, Workspace, Membership, Assistant, KnowledgeBase]) {
  await model.createIndexes();
  console.log(`indexes ready: ${model.collection.name}`);
}
await mongoose.disconnect();
