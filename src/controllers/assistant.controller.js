import { createCrudController } from './crud.controller.js';
import { assistantService } from '../services/assistant.service.js';

export const assistantController = createCrudController(assistantService);
