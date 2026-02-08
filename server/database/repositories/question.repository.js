/**
 * Question Repository
 * All question-related database operations
 */
class QuestionRepository {
  constructor(postgres) {
    this.db = postgres;
  }

  /**
   * Create a new question
   */
  async create(data) {
    const {
      text,
      category,
      isPremium = false,
      createdBy = null,
      parentId = null,
      tags = []
    } = data;

    const query = `
      INSERT INTO questions (text, category, is_premium, created_by, parent_id, tags)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
    `;

    const result = await this.db.query(query, [
      text,
      category,
      isPremium,
      createdBy,
      parentId,
      tags
    ]);

    return result.rows[0];
  }

  /**
   * Find question by ID
   */
  async findById(questionId) {
    const query = `
      SELECT q.*, qs.selection_count, qs.response_rate, qs.avg_rating
      FROM questions q
      LEFT JOIN question_stats qs ON q.id = qs.question_id
      WHERE q.id = $1
    `;
    const result = await this.db.query(query, [questionId]);
    return result.rows[0] || null;
  }

  /**
   * Get random questions
   */
  async getRandomQuestions(options = {}) {
    const {
      count = 3,
      category = null,
      excludeIds = [],
      isPremium = false,
      userId = null
    } = options;

    let query = `
      SELECT q.*, qs.selection_count, qs.response_rate
      FROM questions q
      LEFT JOIN question_stats qs ON q.id = qs.question_id
      WHERE 1=1
    `;
    
    const params = [];
    let paramCount = 1;

    if (category) {
      query += ` AND q.category = $${paramCount}`;
      params.push(category);
      paramCount++;
    }

    if (!isPremium) {
      query += ` AND q.is_premium = 'FREE`;
    }

    if (excludeIds.length > 0) {
      query += ` AND q.id NOT IN (${excludeIds.map((_, i) => `$${paramCount + i}`).join(', ')})`;
      params.push(...excludeIds);
      paramCount += excludeIds.length;
    }

    query += ` ORDER BY RANDOM() LIMIT $${paramCount}`;
    params.push(count);

    const result = await this.db.query(query, params);
    return result.rows;
  }

  /**
   * Get top questions by metric
   */
  async getTopQuestions(metric = 'selection_rate', limit = 50) {
    const validMetrics = ['selection_count', 'selection_rate', 'response_rate', 'reveal_rate', 'avg_rating'];
    
    if (!validMetrics.includes(metric)) {
      metric = 'selection_rate';
    }

    const query = `
      SELECT q.*, qs.*
      FROM questions q
      JOIN question_stats qs ON q.id = qs.question_id
      WHERE q.is_premium = false
      ORDER BY qs.${metric} DESC NULLS LAST
      LIMIT $1
    `;

    const result = await this.db.query(query, [limit]);
    return result.rows;
  }

  /**
   * Get questions by category
   */
  async getByCategory(category, limit = 100) {
    const query = `
      SELECT q.*, qs.selection_count, qs.response_rate
      FROM questions q
      LEFT JOIN question_stats qs ON q.id = qs.question_id
      WHERE q.category = $1 AND q.is_premium = false
      ORDER BY qs.selection_count DESC NULLS LAST
      LIMIT $2
    `;

    const result = await this.db.query(query, [category, limit]);
    return result.rows;
  }

  /**
   * Track question selection
   */
  async trackQuestionSelection(data) {
    const {
      questionId,
      userId,
      conversationId,
      turnNumber,
      poolQuestions = [],
      selectionRank = 1,
      timeToSelect = null
    } = data;

    const query = `
      INSERT INTO question_engagement (
        question_id,
        user_id,
        conversation_id,
        turn_number,
        pool_questions,
        selection_rank,
        time_to_select
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
    `;

    const result = await this.db.query(query, [
      questionId,
      userId,
      conversationId,
      turnNumber,
      poolQuestions,
      selectionRank,
      timeToSelect
    ]);

    return result.rows[0];
  }

  /**
   * Track response to question
   */
  async trackResponse(questionId, conversationId, data) {
    const {
      responseLength = 0,
      responseTime = null,
      ledToReveal = false
    } = data;

    const query = `
      UPDATE question_engagement
      SET 
        response_length = $1,
        response_time = $2,
        led_to_reveal = $3
      WHERE question_id = $4 AND conversation_id = $5
      RETURNING *
    `;

    const result = await this.db.query(query, [
      responseLength,
      responseTime,
      ledToReveal,
      questionId,
      conversationId
    ]);

    return result.rows[0] || null;
  }

  /**
   * Update conversation rating for question
   */
  async updateConversationRating(conversationId, rating) {
    const query = `
      UPDATE question_engagement
      SET conversation_rating = $1
      WHERE conversation_id = $2
    `;

    await this.db.query(query, [rating, conversationId]);
  }

  /**
   * Get question stats
   */
  async getStats(questionId) {
    const query = `
      SELECT * FROM question_stats WHERE question_id = $1
    `;
    const result = await this.db.query(query, [questionId]);
    return result.rows[0] || null;
  }

  /**
   * Search questions
   */
  async search(searchTerm, limit = 50) {
    const query = `
      SELECT q.*, qs.selection_count
      FROM questions q
      LEFT JOIN question_stats qs ON q.id = qs.question_id
      WHERE q.text ILIKE $1
      ORDER BY qs.selection_count DESC NULLS LAST
      LIMIT $2
    `;

    const result = await this.db.query(query, [`%${searchTerm}%`, limit]);
    return result.rows;
  }

  /**
   * Get total question count
   */
  async count(filters = {}) {
    let query = 'SELECT COUNT(*) as count FROM questions WHERE 1=1';
    const params = [];
    let paramCount = 1;

    if (filters.category) {
      query += ` AND category = $${paramCount}`;
      params.push(filters.category);
      paramCount++;
    }

    if (filters.isPremium !== undefined) {
      query += ` AND is_premium = $${paramCount}`;
      params.push(filters.isPremium);
    }

    const result = await this.db.query(query, params);
    return parseInt(result.rows[0].count, 10);
  }

  /**
   * Update question
   */
  async update(questionId, updates) {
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
      return await this.findById(questionId);
    }

    values.push(questionId);
    
    const query = `
      UPDATE questions
      SET ${fields.join(', ')}, updated_at = CURRENT_TIMESTAMP
      WHERE id = $${paramCount}
      RETURNING *
    `;

    const result = await this.db.query(query, values);
    return result.rows[0] || null;
  }

  /**
   * Delete question
   */
  async delete(questionId) {
    const query = 'DELETE FROM questions WHERE id = $1 RETURNING *';
    const result = await this.db.query(query, [questionId]);
    return result.rows[0] || null;
  }
}

module.exports = QuestionRepository;