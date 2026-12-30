import { ConversationRepository, MessageRepository } from '../repositories/conversation.repository.js';
import { loadAssistant } from './assistantContext.js';
import { reopenIfResolved } from './unanswered.service.js';
import { isValidObjectId } from '../utils/ids.js';
import { ApiError } from '../utils/ApiError.js';
import { AiContractError } from '../integrations/ai/ai.errors.js';

// limits of the AI service's history field
const HISTORY_TURNS = 10;
const HISTORY_CHARS = 4000;

const messageView = (m) => ({
  id: String(m._id),
  role: m.role,
  content: m.content,
  status: m.status,
  citations: m.citations,
  createdAt: m.createdAt,
});
const conversationView = (c) => ({
  id: String(c._id),
  title: c.title,
  userId: String(c.userId),
  updatedAt: c.updatedAt,
});

/** What the dashboard gets from an AI answer (latency, token and model details stay on the server). */
const answerView = ({ answer, status, citations, confidence }) => ({ answer, status, citations, confidence });
const visitorView = ({ answer, status, citations }) => ({
  answer,
  status,
  citations: (citations ?? []).map(({ index, title, sourceUrl }) => ({ index, title, sourceUrl })),
});

export function createChatService({ ai }) {
  async function findConversation(tenant, assistantId, id) {
    const found = isValidObjectId(id) ? await new ConversationRepository(tenant).findById(id) : null;
    if (!found || String(found.assistantId) !== String(assistantId))
      throw ApiError.notFound('Conversation not found');
    return found;
  }

  /** A visitor continues only the website conversation their own browser started. */
  async function findVisitorConversation(tenant, assistantId, id, visitorId) {
    const found = await findConversation(tenant, assistantId, id);
    if (found.channel !== 'widget' || found.visitorId !== visitorId)
      throw ApiError.notFound('Conversation not found');
    return found;
  }

  /** Members may read each other's test conversations, but only the one who started it may change it. */
  async function findOwnConversation(tenant, assistantId, id) {
    const found = await findConversation(tenant, assistantId, id);
    if (String(found.userId) !== String(tenant.userId)) throw ApiError.forbidden();
    return found;
  }

  async function prepare(tenant, assistantId, { message, conversationId, visitorId }) {
    const { assistant, aiTenant } = await loadAssistant(tenant, assistantId, { requireActive: true });
    let conversation = null;
    let history = [];
    if (conversationId) {
      conversation = visitorId
        ? await findVisitorConversation(tenant, assistant._id, conversationId, visitorId)
        : await findOwnConversation(tenant, assistant._id, conversationId);
      const recent = await new MessageRepository(tenant).find(
        { conversationId: conversation._id },
        { sort: { _id: -1 }, limit: HISTORY_TURNS },
      );
      history = recent.reverse().map((m) => ({ role: m.role, content: m.content.slice(0, HISTORY_CHARS) }));
    }
    return { assistant, aiTenant, conversation, message, visitorId, body: { question: message, history } };
  }

  /** Both turns are saved only once there is an answer, so a failed request leaves no half conversation. */
  async function save(tenant, { assistant, conversation, message, visitorId }, result) {
    const conversations = new ConversationRepository(tenant);
    const id =
      conversation?._id ??
      (
        await conversations.create({
          assistantId: assistant._id,
          ...(visitorId ? { visitorId, channel: 'widget' } : { userId: tenant.userId }),
          title: message.slice(0, 80),
        })
      )._id;
    const messages = new MessageRepository(tenant);
    await messages.create({ conversationId: id, role: 'user', content: message });
    const reply = await messages.create({
      conversationId: id,
      role: 'assistant',
      content: result.answer,
      status: result.status,
      citations: result.citations,
      knowledgeVersion: result.knowledgeVersion,
    });
    if (conversation) await conversations.updateById(id, { updatedAt: new Date() });
    if (result.status === 'insufficient_evidence') await reopenIfResolved(tenant, assistant._id, message);
    return { conversationId: String(id), messageId: String(reply._id) };
  }

  /** Asks the AI, then relays its stream; `shape` decides what of the final answer leaves the server. */
  async function streamTurn(tenant, turn, { requestId, signal }, shape) {
    const { events } = await ai
      .client()
      .stream('ragQueryStream', { tenant: turn.aiTenant, body: turn.body, requestId, signal });
    async function* relay() {
      for await (const ev of events) {
        if (ev.event !== 'final') {
          yield ev;
          continue;
        }
        if (typeof ev.data?.answer !== 'string') throw new AiContractError();
        yield { event: 'final', data: { ...shape(ev.data), ...(await save(tenant, turn, ev.data)) } };
      }
    }
    return relay();
  }

  return Object.freeze({
    async send(tenant, assistantId, input, { requestId, signal } = {}) {
      const turn = await prepare(tenant, assistantId, input);
      const { data } = await ai
        .client()
        .request('ragQuery', { tenant: turn.aiTenant, body: turn.body, requestId, signal });
      return { ...answerView(data), ...(await save(tenant, turn, data)) };
    },

    /** Resolves once the AI accepted the question; the events relay its stream and save the final answer. */
    async stream(tenant, assistantId, input, { requestId, signal } = {}) {
      const turn = await prepare(tenant, assistantId, input);
      return streamTurn(tenant, turn, { requestId, signal }, answerView);
    },

    /** The same for a website visitor, who is shown where an answer came from but not the stored text. */
    async streamForVisitor(tenant, assistantId, input, { requestId, signal } = {}) {
      const turn = await prepare(tenant, assistantId, input);
      const events = await streamTurn(tenant, turn, { requestId, signal }, visitorView);
      async function* onlyAnswer() {
        for await (const ev of events) if (ev.event === 'token' || ev.event === 'final') yield ev;
      }
      return onlyAnswer();
    },

    async list(tenant, assistantId, page) {
      const { assistant } = await loadAssistant(tenant, assistantId);
      const repo = new ConversationRepository(tenant);
      // website visitors' chats are not test chats
      const filter = { assistantId: assistant._id, channel: { $ne: 'widget' } };
      const [items, total] = await Promise.all([
        repo.find(filter, { ...page, sort: { updatedAt: -1 } }),
        repo.count(filter),
      ]);
      return { items: items.map(conversationView), total };
    },

    async messages(tenant, assistantId, id) {
      const { assistant } = await loadAssistant(tenant, assistantId);
      const conversation = await findConversation(tenant, assistant._id, id);
      const items = await new MessageRepository(tenant).find(
        { conversationId: conversation._id },
        { sort: { _id: -1 }, limit: 200 },
      );
      return { ...conversationView(conversation), messages: items.reverse().map(messageView) };
    },

    async rename(tenant, assistantId, id, { title }) {
      const { assistant } = await loadAssistant(tenant, assistantId);
      const conversation = await findOwnConversation(tenant, assistant._id, id);
      // updatedAt stays, so renaming does not move the chat up the list
      const renamed = await new ConversationRepository(tenant).updateById(
        conversation._id,
        { title },
        { timestamps: false },
      );
      if (!renamed) throw ApiError.notFound('Conversation not found');
      return conversationView(renamed);
    },

    async remove(tenant, assistantId, id) {
      const { assistant } = await loadAssistant(tenant, assistantId);
      const conversation = await findOwnConversation(tenant, assistant._id, id);
      // messages first: if this stops halfway, the chat is still listed and can be deleted again
      await new MessageRepository(tenant).deleteMany({ conversationId: conversation._id });
      await new ConversationRepository(tenant).deleteById(conversation._id);
      return { id: String(conversation._id) };
    },
  });
}
