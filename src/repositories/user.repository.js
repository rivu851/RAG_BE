import { GlobalRepository } from './base.repository.js';
import { User } from '../models/User.js';

/** Users are global (a user can belong to many workspaces). Business queries arrive in Phase 2. */
export class UserRepository extends GlobalRepository {
  constructor(model = User) {
    super(model);
  }
}
