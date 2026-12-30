// Creates the indexes the backend relies on (unique email, one membership per user and workspace).
// Development builds them automatically; production does not, so run this once per deployment.
import mongoose from 'mongoose';
import { getEnv } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { Workspace } from '../src/models/Workspace.js';
import { Membership } from '../src/models/Membership.js';
import { Assistant } from '../src/models/Assistant.js';
import { KnowledgeBase } from '../src/models/KnowledgeBase.js';
import { KnowledgeSource } from '../src/models/KnowledgeSource.js';
import { Conversation } from '../src/models/Conversation.js';
import { Message } from '../src/models/Message.js';
import { UnansweredQuestion } from '../src/models/UnansweredQuestion.js';
import { Widget } from '../src/models/Widget.js';

const { mongo } = getEnv();
await mongoose.connect(mongo.uri, { dbName: mongo.dbName });
const models = [
  User,
  Workspace,
  Membership,
  Assistant,
  KnowledgeBase,
  KnowledgeSource,
  Conversation,
  Message,
  UnansweredQuestion,
  Widget,
];
for (const model of models) {
  await model.createIndexes();
  console.log(`indexes ready: ${model.collection.name}`);
}
await mongoose.disconnect();
