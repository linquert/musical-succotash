/**
 * Question Service
 * Handles question recommendation and selection logic
 */
const { QUESTION_CATEGORIES, LIMITS } = require('../../shared/constants');

class QuestionService {
  constructor(dbService) {
    this.db = dbService;
  }

  /**
   * Recommend questions for a turn
   */
  async recommendQuestions(options = {}) {
    const {
      turnCount = 0,
      tier = 'FREE',
      userId = null,
      previousQuestionIds = [],
      category = null
    } = options;

    // Determine category based on turn count if not specified
    let selectedCategory = category;
    
    if (!selectedCategory) {
      if (turnCount === 0) {
        selectedCategory = QUESTION_CATEGORIES.ICEBREAKER;
      } else if (turnCount < 3) {
        selectedCategory = Math.random() < 0.5 ? 
          QUESTION_CATEGORIES.FUN : 
          QUESTION_CATEGORIES.PERSONAL;
      } else if (turnCount < 6) {
        selectedCategory = Math.random() < 0.3 ?
          QUESTION_CATEGORIES.DEEP :
          QUESTION_CATEGORIES.PERSONAL;
      } else {
        // Later turns: mix of all categories
        const categories = Object.values(QUESTION_CATEGORIES);
        selectedCategory = categories[Math.floor(Math.random() * categories.length)];
      }
    }

    // Get random questions from the category
    const questions = await this.db.getRandomQuestions({
      count: LIMITS.QUESTIONS_PER_TURN,
      category: selectedCategory,
      excludeIds: previousQuestionIds,
      isPremium: tier !== 'FREE'
    });

    return questions;
  }

  /**
   * Get question by ID with stats
   */
  async getQuestion(questionId) {
    return await this.db.getQuestionById(questionId);
  }

  /**
   * Get top performing questions
   */
  async getTopQuestions(metric = 'selection_rate', limit = 50) {
    return await this.db.getTopQuestions(metric, limit);
  }

  /**
   * Get questions by category
   */
  async getQuestionsByCategory(category, limit = 100) {
    return await this.db.questions.getByCategory(category, limit);
  }

  /**
   * Create a custom question (Premium/College users)
   */
  async createCustomQuestion(userId, text, category) {
    // Validate user tier
    const user = await this.db.getUserById(userId);
    if (!user || (user.tier !== 'PREMIUM' && user.tier !== 'COLLEGE')) {
      throw new Error('Custom questions require Premium or College tier');
    }

    // Validate question
    if (!text || text.trim().length === 0) {
      throw new Error('Question text cannot be empty');
    }

    if (text.length > LIMITS.MAX_QUESTION_LENGTH) {
      throw new Error(`Question too long (max ${LIMITS.MAX_QUESTION_LENGTH} characters)`);
    }

    // Check if question already exists
    const existing = await this.db.questions.search(text.trim(), 1);
    if (existing.length > 0 && existing[0].text.toLowerCase() === text.trim().toLowerCase()) {
      throw new Error('This question already exists');
    }

    // Create the question
    const question = await this.db.createQuestion({
      text: text.trim(),
      category: category || QUESTION_CATEGORIES.PERSONAL,
      isPremium: false, // Custom questions available to all once created
      createdBy: userId
    });

    // Track analytics
    await this.db.trackEvent({
      userId,
      sessionId: null,
      eventType: 'question_created',
      eventCategory: 'content',
      eventData: {
        questionId: question.id,
        category: question.category
      }
    });

    return question;
  }

  /**
   * Get user's custom questions
   */
  async getUserQuestions(userId, limit = 50) {
    const query = `
      SELECT q.*, qs.selection_count, qs.response_rate
      FROM questions q
      LEFT JOIN question_stats qs ON q.id = qs.question_id
      WHERE q.created_by = $1
      ORDER BY q.created_at DESC
      LIMIT $2
    `;

    const result = await this.db.query(query, [userId, limit]);
    return result.rows;
  }

  /**
   * Search questions
   */
  async searchQuestions(searchTerm, limit = 50) {
    return await this.db.questions.search(searchTerm, limit);
  }

  /**
   * Get question statistics
   */
  async getQuestionStats(questionId) {
    return await this.db.questions.getStats(questionId);
  }

  /**
   * Get category statistics
   */
  async getCategoryStats() {
    const query = `
      SELECT
        q.category,
        COUNT(*) as question_count,
        AVG(qs.selection_count) as avg_selections,
        AVG(qs.response_rate) as avg_response_rate,
        AVG(qs.reveal_rate) as avg_reveal_rate
      FROM questions q
      LEFT JOIN question_stats qs ON q.id = qs.question_id
      GROUP BY q.category
      ORDER BY question_count DESC
    `;

    const result = await this.db.query(query);
    return result.rows;
  }

  /**
   * Validate question text
   */
  validateQuestionText(text) {
    if (!text || text.trim().length === 0) {
      return { valid: false, error: 'Question cannot be empty' };
    }

    if (text.length > LIMITS.MAX_QUESTION_LENGTH) {
      return { 
        valid: false, 
        error: `Question too long (max ${LIMITS.MAX_QUESTION_LENGTH} characters)` 
      };
    }

    // Check for question mark
    if (!text.trim().endsWith('?')) {
      return {
        valid: false,
        error: 'Question should end with a question mark'
      };
    }

    // Check for minimum length
    if (text.trim().length < 10) {
      return {
        valid: false,
        error: 'Question too short (minimum 10 characters)'
      };
    }

    return { valid: true };
  }
}

module.exports = QuestionService;