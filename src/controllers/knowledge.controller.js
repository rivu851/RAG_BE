import { createCrudController } from './crud.controller.js';
import { knowledgeService } from '../services/knowledge.service.js';

export const knowledgeController = createCrudController(knowledgeService);
