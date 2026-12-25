import { GlobalRepository } from './base.repository.js';
import { User } from '../models/User.js';

const MAX_SESSIONS = 10;

/** Users are global (a user can belong to many workspaces). */
export class UserRepository extends GlobalRepository {
  constructor(model = User) {
    super(model);
  }
  findByEmail(email) {
    return this.findOne({ email });
  }
  addRefreshToken(userId, entry) {
    return this.model
      .findOneAndUpdate(
        this.idFilter(userId),
        { $push: { refreshTokens: { $each: [entry], $slice: -MAX_SESSIONS } } },
        { new: true },
      )
      .lean();
  }
  /** Atomic: of two callers presenting the same token only one gets the user back. */
  consumeRefreshToken(userId, hash) {
    return this.model
      .findOneAndUpdate(
        { ...this.idFilter(userId), status: 'ACTIVE', 'refreshTokens.hash': hash },
        { $pull: { refreshTokens: { hash } } },
        { new: true },
      )
      .lean();
  }
  revokeAllRefreshTokens(userId) {
    return this.updateById(userId, { $set: { refreshTokens: [] } });
  }
}
