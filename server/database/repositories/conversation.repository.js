/**
 * Conversation Repository
 * All conversation-related database operations
 */
class ConversationRepository {
  constructor(postgres) {
    this.db = postgres;
  }

  /**
   * Create a new conversation
   */
  async create(data) {
    const {
      user1Id = null,
      user2Id = null,
      user1Pseudo,
      user2Pseudo
    } = data;

    const query = `
      INSERT INTO conversations (user1_id, user2_id, user1_pseudo, user2_pseudo)
      VALUES ($1, $2, $3, $4)
      RETURNING *
    `;

    const result = await this.db.query(query, [
      user1Id,
      user2Id,
      user1Pseudo,
      user2Pseudo
    ]);

    return result.rows[0];
  }

  /**
   * Find conversation by ID
   */
  async findById(conversationId) {
    const query = 'SELECT * FROM conversations WHERE id = $1';
    const result = await this.db.query(query, [conversationId]);
    return result.rows[0] || null;
  }

  /**
   * Get complete conversation with turns and logs
   */
  async getComplete(conversationId) {
    const conversation = await this.findById(conversationId);
    if (!conversation) return null;

    const turns = await this.getTurns(conversationId);
    const logs = await this.getLogs(conversationId);

    return {
      ...conversation,
      turns,
      logs
    };
  }

  /**
   * Update conversation
   */
  async update(conversationId, updates) {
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
      return await this.findById(conversationId);
    }

    values.push(conversationId);
    
    const query = `
      UPDATE conversations
      SET ${fields.join(', ')}, updated_at = CURRENT_TIMESTAMP
      WHERE id = $${paramCount}
      RETURNING *
    `;

    const result = await this.db.query(query, values);
    return result.rows[0] || null;
  }

  /**
   * Add a conversation turn
   */
  async addTurn(data) {
    const {
      conversationId,
      turnNumber,
      turnType,
      userIndex,
      questionId = null,
      questionText = null,
      responseText = null,
      responseTime = null,
      artData = null
    } = data;

    const query = `
      INSERT INTO conversation_turns (
        conversation_id,
        turn_number,
        turn_type,
        user_index,
        question_id,
        question_text,
        response_text,
        response_time,
        art_data
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *
    `;

    const result = await this.db.query(query, [
      conversationId,
      turnNumber,
      turnType,
      userIndex,
      questionId,
      questionText,
      responseText,
      responseTime,
      artData ? JSON.stringify(artData) : null
    ]);

    return result.rows[0];
  }

  /**
   * Get conversation turns
   */
  async getTurns(conversationId) {
    const query = `
      SELECT * FROM conversation_turns
      WHERE conversation_id = $1
      ORDER BY turn_number ASC, created_at ASC
    `;

    const result = await this.db.query(query, [conversationId]);
    return result.rows;
  }

  /**
   * Add conversation log entry (for full-text search)
   */
  async addLog(data) {
    const {
      conversationId,
      entryType,
      userIndex,
      turnNumber,
      content = null,
      data: extraData = null
    } = data;

    const query = `
      INSERT INTO conversation_logs (
        conversation_id,
        entry_type,
        user_index,
        turn_number,
        content,
        data
      )
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
    `;

    const result = await this.db.query(query, [
      conversationId,
      entryType,
      userIndex,
      turnNumber,
      content,
      extraData ? JSON.stringify(extraData) : null
    ]);

    return result.rows[0];
  }

  /**
   * Get conversation logs
   */
  async getLogs(conversationId) {
    const query = `
      SELECT * FROM conversation_logs
      WHERE conversation_id = $1
      ORDER BY turn_number ASC, created_at ASC
    `;

    const result = await this.db.query(query, [conversationId]);
    return result.rows;
  }

  /**
   * Search conversation logs (full-text search)
   */
  async searchLogs(searchTerm, options = {}) {
    const { userId = null, limit = 50 } = options;

    let query = `
      SELECT cl.*, c.user1_pseudo, c.user2_pseudo
      FROM conversation_logs cl
      JOIN conversations c ON cl.conversation_id = c.id
      WHERE cl.search_vector @@ plainto_tsquery('english', $1)
    `;

    const params = [searchTerm];
    let paramCount = 2;

    if (userId) {
      query += ` AND (c.user1_id = $${paramCount} OR c.user2_id = $${paramCount})`;
      params.push(userId);
      paramCount++;
    }

    query += ` ORDER BY cl.created_at DESC LIMIT $${paramCount}`;
    params.push(limit);

    const result = await this.db.query(query, params);
    return result.rows;
  }

  /**
   * Add conversation rating
   */
  async addRating(conversationId, userIndex, rating) {
    const ratingField = userIndex === 0 ? 'user1_rating' : 'user2_rating';
    
    const query = `
      UPDATE conversations
      SET ${ratingField} = $1, updated_at = CURRENT_TIMESTAMP
      WHERE id = $2
      RETURNING *
    `;

    const result = await this.db.query(query, [rating, conversationId]);
    return result.rows[0] || null;
  }

  /**
   * Get user's conversations
   */
  async getUserConversations(userId, options = {}) {
    const {
      limit = 20,
      offset = 0,
      status = null,
      orderBy = 'started_at',
      orderDir = 'DESC'
    } = options;

    let query = `
      SELECT * FROM conversations
      WHERE (user1_id = $1 OR user2_id = $1)
    `;

    const params = [userId];
    let paramCount = 2;

    if (status) {
      query += ` AND status = $${paramCount}`;
      params.push(status);
      paramCount++;
    }

    const validOrderBy = ['started_at', 'ended_at', 'turn_count'];
    const safeOrderBy = validOrderBy.includes(orderBy) ? orderBy : 'started_at';
    const safeOrderDir = orderDir.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    query += ` ORDER BY ${safeOrderBy} ${safeOrderDir}`;
    query += ` LIMIT $${paramCount} OFFSET $${paramCount + 1}`;
    params.push(limit, offset);

    const result = await this.db.query(query, params);
    return result.rows;
  }

  /**
   * Get conversation count for user
   */
  async getUserConversationCount(userId, status = null) {
    let query = `
      SELECT COUNT(*) as count FROM conversations
      WHERE (user1_id = $1 OR user2_id = $1)
    `;

    const params = [userId];

    if (status) {
      query += ` AND status = $2`;
      params.push(status);
    }

    const result = await this.db.query(query, params);
    return parseInt(result.rows[0].count, 10);
  }

  /**
   * Get conversation stats
   */
  async getStats(userId = null) {
    let query = `
      SELECT
        COUNT(*) as total_conversations,
        COUNT(*) FILTER (WHERE status = 'completed') as completed,
        COUNT(*) FILTER (WHERE status = 'active') as active,
        COUNT(*) FILTER (WHERE revealed = true) as revealed,
        AVG(turn_count) as avg_turn_count,
        AVG(total_messages) as avg_messages
      FROM conversations
    `;

    const params = [];

    if (userId) {
      query += ` WHERE user1_id = $1 OR user2_id = $1`;
      params.push(userId);
    }

    const result = await this.db.query(query, params);
    return result.rows[0];
  }

  /**
   * Delete conversation
   */
  async delete(conversationId) {
    // This will cascade delete turns and logs
    const query = 'DELETE FROM conversations WHERE id = $1 RETURNING *';
    const result = await this.db.query(query, [conversationId]);
    return result.rows[0] || null;
  }
}

module.exports = ConversationRepository;