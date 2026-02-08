/**
 * User Repository
 * All user-related database operations
 */
class UserRepository {
  constructor(postgres) {
    this.db = postgres;
  }

  /**
   * Create a new user
   */
  async create(data) {
    const {
      id = null,
      googleId = null,
      email = null,
      pseudoName,
      username = null,
      tier = 'FREE',
      collegeVerified = false
    } = data;

    const query = `
      INSERT INTO users (id, google_id, email, pseudo_name, username, tier, college_verified)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
    `;

    const result = await this.db.query(query, [
      id,
      googleId,
      email,
      pseudoName,
      username,
      tier,
      collegeVerified
    ]);

    return result.rows[0];
  }

  /**
   * Find user by ID
   */
  async findById(userId) {
    const query = 'SELECT * FROM users WHERE id = $1';
    const result = await this.db.query(query, [userId]);
    return result.rows[0] || null;
  }

  /**
   * Find user by email
   */
  async findByEmail(email) {
    const query = 'SELECT * FROM users WHERE email = $1';
    const result = await this.db.query(query, [email]);
    return result.rows[0] || null;
  }

  /**
   * Find user by Google ID
   */
  async findByGoogleId(googleId) {
    const query = 'SELECT * FROM users WHERE google_id = $1';
    const result = await this.db.query(query, [googleId]);
    return result.rows[0] || null;
  }

  /**
   * Update user
   */
  async update(userId, updates) {
    const fields = [];
    const values = [];
    let paramCount = 1;

    for (const [key, value] of Object.entries(updates)) {
      // Convert camelCase to snake_case
      const dbKey = key.replace(/([A-Z])/g, '_$1').toLowerCase();
      fields.push(`${dbKey} = $${paramCount}`);
      values.push(value);
      paramCount++;
    }

    if (fields.length === 0) {
      return await this.findById(userId);
    }

    values.push(userId);
    
    const query = `
      UPDATE users
      SET ${fields.join(', ')}, updated_at = CURRENT_TIMESTAMP
      WHERE id = $${paramCount}
      RETURNING *
    `;

    const result = await this.db.query(query, values);
    return result.rows[0] || null;
  }

  /**
   * Delete user
   */
  async delete(userId) {
    const query = 'DELETE FROM users WHERE id = $1 RETURNING *';
    const result = await this.db.query(query, [userId]);
    return result.rows[0] || null;
  }

  /**
   * Get user stats
   */
  async getStats(userId) {
    const query = `
      SELECT * FROM user_stats WHERE user_id = $1
    `;
    const result = await this.db.query(query, [userId]);
    return result.rows[0] || null;
  }

  /**
   * Update user stats
   */
  async updateStats(userId, updates) {
    const fields = [];
    const values = [];
    let paramCount = 1;

    for (const [key, value] of Object.entries(updates)) {
      const dbKey = key.replace(/([A-Z])/g, '_$1').toLowerCase();
      fields.push(`${dbKey} = $${paramCount}`);
      values.push(value);
      paramCount++;
    }

    if (fields.length === 0) {
      return await this.getStats(userId);
    }

    values.push(userId);
    
    const query = `
      INSERT INTO user_stats (user_id, ${Object.keys(updates).map(k => k.replace(/([A-Z])/g, '_$1').toLowerCase()).join(', ')})
      VALUES ($${paramCount}, ${values.slice(0, -1).map((_, i) => `$${i + 1}`).join(', ')})
      ON CONFLICT (user_id) DO UPDATE SET
        ${fields.join(', ')},
        updated_at = CURRENT_TIMESTAMP
      RETURNING *
    `;

    const result = await this.db.query(query, values);
    return result.rows[0];
  }

  /**
   * Increment stat counter
   */
  async incrementStat(userId, statName) {
    const dbStatName = statName.replace(/([A-Z])/g, '_$1').toLowerCase();
    
    const query = `
      INSERT INTO user_stats (user_id, ${dbStatName})
      VALUES ($1, 1)
      ON CONFLICT (user_id) DO UPDATE SET
        ${dbStatName} = user_stats.${dbStatName} + 1,
        updated_at = CURRENT_TIMESTAMP
      RETURNING *
    `;

    const result = await this.db.query(query, [userId]);
    return result.rows[0];
  }

  /**
   * Get user leaderboard
   */
  async getLeaderboard(metric = 'total_conversations', limit = 100) {
    const dbMetric = metric.replace(/([A-Z])/g, '_$1').toLowerCase();
    
    const query = `
      SELECT u.id, u.pseudo_name, u.tier, s.${dbMetric}
      FROM users u
      JOIN user_stats s ON u.id = s.user_id
      WHERE s.${dbMetric} > 0
      ORDER BY s.${dbMetric} DESC
      LIMIT $1
    `;

    const result = await this.db.query(query, [limit]);
    return result.rows;
  }

  /**
   * Search users
   */
  async search(searchTerm, limit = 20) {
    const query = `
      SELECT id, pseudo_name, username, tier
      FROM users
      WHERE 
        pseudo_name ILIKE $1 OR
        username ILIKE $1 OR
        email ILIKE $1
      LIMIT $2
    `;

    const result = await this.db.query(query, [`%${searchTerm}%`, limit]);
    return result.rows;
  }

  /**
   * Get total user count
   */
  async count() {
    const query = 'SELECT COUNT(*) as count FROM users';
    const result = await this.db.query(query);
    return parseInt(result.rows[0].count, 10);
  }
}

module.exports = UserRepository;