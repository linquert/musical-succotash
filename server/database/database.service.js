/**
 * Integrated Database Service (PostgreSQL)
 * Unified interface for all database operations
 */
const PostgresService = require('./postgres.service');
const UserRepository = require('./repositories/user.repository');
const QuestionRepository = require('./repositories/question.repository');
const ConversationRepository = require('./repositories/conversation.repository');
const WordRepository = require('./repositories/word.repository');
const AnalyticsRepository = require('./repositories/analytics.repository');

class DatabaseService {
  constructor(config) {
    this.postgres = new PostgresService(config);
    
    // Initialize repositories
    this.users = null;
    this.questions = null;
    this.conversations = null;
    this.words = null;
    this.analytics = null;
  }

  async connect() {
    await this.postgres.connect();
    
    // Initialize repositories after connection
    this.users = new UserRepository(this.postgres);
    this.questions = new QuestionRepository(this.postgres);
    this.conversations = new ConversationRepository(this.postgres);
    this.words = new WordRepository(this.postgres);
    this.analytics = new AnalyticsRepository(this.postgres);
  }

  async close() {
    await this.postgres.close();
  }

  // Direct query access for complex operations
  async query(text, params = []) {
    return await this.postgres.query(text, params);
  }

  async transaction(callback) {
    return await this.postgres.transaction(callback);
  }

  // Health check
  async healthCheck() {
    try {
      await this.postgres.query('SELECT 1');
      return { healthy: true, database: 'postgresql' };
    } catch (error) {
      return { healthy: false, error: error.message };
    }
  }

  getStats() {
    return this.postgres.getStats();
  }

  // ===== CONVENIENCE METHODS FOR BACKWARD COMPATIBILITY =====

  // User operations
  async getUserById(userId) {
    return await this.users.findById(userId);
  }

  async getUserByEmail(email) {
    return await this.users.findByEmail(email);
  }

  async createUser(data) {
    return await this.users.create(data);
  }

  async updateUserTier(userId, tier) {
    return await this.users.update(userId, { tier });
  }

  async getUserStats(userId) {
    return await this.users.getStats(userId);
  }

  async getMatchCountToday(userId) {
    const stats = await this.users.getStats(userId);
    if (!stats) return 0;
    
    const today = new Date().toISOString().split('T')[0];
    const lastMatch = stats.lastActiveAt ? new Date(stats.lastActiveAt).toISOString().split('T')[0] : null;
    
    if (lastMatch === today) {
      return stats.totalConversations;
    }
    return 0;
  }

  async incrementMatchesToday(userId) {
    const stats = await this.users.getStats(userId);
    const newTotal = (stats?.totalConversations || 0) + 1;
    
    await this.users.updateStats(userId, {
      totalConversations: newTotal
    });
  }

  // Question operations
  async getQuestionById(questionId) {
    return await this.questions.findById(questionId);
  }

  async createQuestion(data) {
    return await this.questions.create(data);
  }

  async getRandomQuestions(options) {
    return await this.questions.getRandomQuestions(options);
  }

  async getTopQuestions(metric = 'selection_rate', limit = 50) {
    return await this.questions.getTopQuestions(metric, limit);
  }

  async incrementQuestionUsage(questionId) {
    // Handled by triggers in PostgreSQL
    await this.analytics.trackEvent({
      userId: null,
      sessionId: null,
      eventType: 'question_used',
      eventCategory: 'question',
      eventData: { questionId }
    });
  }

  // Conversation operations
  async createConversation(data) {
    return await this.conversations.create(data);
  }

  async getConversation(conversationId) {
    return await this.conversations.findById(conversationId);
  }

  async getCompleteConversation(conversationId) {
    return await this.conversations.getComplete(conversationId);
  }

  async updateConversation(conversationId, updates) {
    return await this.conversations.update(conversationId, updates);
  }

  async addConversationTurn(data) {
    return await this.conversations.addTurn(data);
  }

  async addConversationLog(data) {
    return await this.conversations.addLog(data);
  }

  async addConversationRating(conversationId, userIndex, rating) {
    return await this.conversations.addRating(conversationId, userIndex, rating);
  }

  async endConversation(conversationId, turnCount) {
    return await this.conversations.update(conversationId, {
      status: 'completed',
      turnCount: turnCount
    });
  }

  async markConversationRevealed(conversationId) {
    return await this.conversations.update(conversationId, {
      revealed: true,
      status: 'completed'
    });
  }

  // Word operations
  async getWordSuggestions(prefix) {
    return await this.words.getSuggestions(prefix);
  }

  async wordExists(word) {
    return await this.words.wordExists(word);
  }

  async buildDictionary(words) {
    return await this.words.buildDictionary(words);
  }

  async insertWord(word, rank) {
    return await this.words.insertWord(word, rank);
  }

  async insertWordSuggestions(prefix, suggestions) {
    return await this.words.insertSuggestions(prefix, suggestions);
  }

  // Analytics operations
  async trackEvent(eventData) {
    return await this.analytics.trackEvent(eventData);
  }

  async getDailyActiveUsers(days = 30) {
    return await this.analytics.getDailyActiveUsers(days);
  }

  async getAnalyticsFunnel(startDate = null, endDate = null) {
    return await this.analytics.getFunnelMetrics(startDate, endDate);
  }

  async getRetentionMetrics() {
    return await this.analytics.getRetentionMetrics();
  }
}

module.exports = DatabaseService;