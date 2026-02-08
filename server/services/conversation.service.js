/**
 * Conversation Service (PostgreSQL Version)
 * Manages conversation flow with full PostgreSQL + Redis integration
 */
const { LIMITS, MATCH_STATES } = require('../../shared/constants');

class ConversationService {
  constructor(redisService, dbService, questionService) {
    this.redis = redisService;
    this.db = dbService;
    this.questionService = questionService;
  }

  /**
   * Start a new conversation
   */
  async startConversation(match) {
    // Create conversation in PostgreSQL
    const conversation = await this.db.createConversation({
      user1Id: match.users[0].userId || null,
      user2Id: match.users[1].userId || null,
      user1Pseudo: match.users[0].pseudoName,
      user2Pseudo: match.users[1].pseudoName
    });
    
    // Update match with conversation ID
    match.conversationId = conversation.id;
    match.currentPhase = 'question';
    match.currentTurn = 0;
    match.turnCount = 0;
    match.conversationLog = [];
    match.state = MATCH_STATES.ACTIVE;
    
    // Save match to Redis
    await this.redis.updateMatch(match.matchId, match);
    
    // Track analytics
    for (const user of match.users) {
      if (user.userId) {
        await this.db.trackEvent({
          userId: user.userId,
          sessionId: user.sessionId,
          eventType: 'conversation_started',
          eventCategory: 'conversation',
          eventData: {
            conversationId: conversation.id,
            matchId: match.matchId
          }
        });
      }
    }
    
    console.log(`✅ Conversation started: ${conversation.id}`);
    
    return conversation;
  }

  /**
   * Complete question turn
   */
  async completeQuestionTurn(matchId, userIndex, questionId) {
    const match = await this.redis.getMatch(matchId);
    
    if (!match) {
      throw new Error('Match not found');
    }
    
    if (match.currentPhase !== 'question') {
      throw new Error('Not in question phase');
    }
    
    if (match.currentTurn !== userIndex) {
      throw new Error('Not your turn');
    }
    
    // Get question details
    const question = await this.db.getQuestionById(questionId);
    
    if (!question) {
      throw new Error('Question not found');
    }
    
    // Save turn to PostgreSQL
    await this.db.addConversationTurn({
      conversationId: match.conversationId,
      turnNumber: match.turnCount,
      turnType: 'question',
      userIndex: userIndex,
      questionId: questionId,
      questionText: question.text
    });
    
    // Add to conversation log in PostgreSQL
    await this.db.addConversationLog({
      conversationId: match.conversationId,
      entryType: 'question',
      userIndex: userIndex,
      turnNumber: match.turnCount,
      content: question.text
    });
    
    // Track question selection
    const userId = match.users[userIndex].userId;
    if (userId) {
      await this.db.questions.trackQuestionSelection({
        questionId: questionId,
        userId: userId,
        conversationId: match.conversationId,
        turnNumber: match.turnCount,
        poolQuestions: match.questionPool || [],
        selectionRank: match.questionPool ? 
          match.questionPool.findIndex(q => q.id === questionId) + 1 : 1,
        timeToSelect: null
      });
    }
    
    // Update match state in Redis
    match.currentQuestion = {
      id: questionId,
      text: question.text,
      askedBy: userIndex
    };
    
    match.conversationLog.push({
      type: 'question',
      userIndex: userIndex,
      text: question.text,
      timestamp: Date.now()
    });
    
    match.currentPhase = 'response';
    match.currentTurn = 1 - userIndex; // Switch to other user
    match.lastActivity = Date.now();
    
    await this.redis.updateMatch(matchId, match);
    
    return match;
  }

  /**
   * Complete response turn
   */
  async completeResponseTurn(matchId, userIndex, responseText) {
    const match = await this.redis.getMatch(matchId);
    
    if (!match) {
      throw new Error('Match not found');
    }
    
    if (match.currentPhase !== 'response') {
      throw new Error('Not in response phase');
    }
    
    if (match.currentTurn !== userIndex) {
      throw new Error('Not your turn');
    }
    
    // Validate response
    if (!responseText || responseText.trim().length === 0) {
      throw new Error('Response cannot be empty');
    }
    
    if (responseText.length > LIMITS.MAX_RESPONSE_LENGTH) {
      throw new Error('Response too long');
    }
    
    const cleanText = responseText.trim();
    
    // Save turn to PostgreSQL
    await this.db.addConversationTurn({
      conversationId: match.conversationId,
      turnNumber: match.turnCount,
      turnType: 'response',
      userIndex: userIndex,
      questionId: match.currentQuestion?.id,
      questionText: match.currentQuestion?.text,
      responseText: cleanText,
      responseTime: null
    });
    
    // Add to conversation log in PostgreSQL
    await this.db.addConversationLog({
      conversationId: match.conversationId,
      entryType: 'response',
      userIndex: userIndex,
      turnNumber: match.turnCount,
      content: cleanText
    });
    
    // Track response metrics
    if (match.currentQuestion?.id && match.users[userIndex].userId) {
      await this.db.questions.trackResponse(
        match.currentQuestion.id,
        match.conversationId,
        {
          responseLength: cleanText.length,
          responseTime: null,
          ledToReveal: false
        }
      );
    }
    
    // Update match state in Redis
    match.conversationLog.push({
      type: 'response',
      userIndex: userIndex,
      text: cleanText,
      timestamp: Date.now()
    });
    
    match.turnCount++;
    match.currentPhase = 'question';
    match.currentTurn = userIndex; // Switch back for next question
    match.lastActivity = Date.now();
    
    delete match.currentQuestion;
    
    // Check if reveal should be prompted
    if (match.turnCount >= LIMITS.MIN_TURNS_FOR_REVEAL && 
        match.turnCount <= LIMITS.MAX_TURNS_FOR_REVEAL &&
        !match.revealPrompted) {
      
      const shouldPrompt = Math.random() < 0.5; // 50% chance after MIN_TURNS
      
      if (shouldPrompt) {
        match.revealPrompted = true;
        match.revealVotes = [false, false];
        match.currentPhase = 'reveal_prompt';
      }
    }
    
    await this.redis.updateMatch(matchId, match);
    
    return match;
  }

  /**
   * Handle art submission from playground
   */
  async handleArtSubmission(matchId, userIndex, artData) {
    const match = await this.redis.getMatch(matchId);
    
    if (!match) {
      throw new Error('Match not found');
    }
    
    // Save art to PostgreSQL
    await this.db.addConversationTurn({
      conversationId: match.conversationId,
      turnNumber: match.turnCount,
      turnType: 'art',
      userIndex: userIndex,
      artData: artData
    });
    
    // Add to conversation log
    await this.db.addConversationLog({
      conversationId: match.conversationId,
      entryType: 'art',
      userIndex: userIndex,
      turnNumber: match.turnCount,
      data: artData
    });
    
    // Update Redis
    match.conversationLog.push({
      type: 'art',
      userIndex: userIndex,
      artData: artData,
      timestamp: Date.now()
    });
    
    await this.redis.updateMatch(matchId, match);
    
    return match;
  }

  /**
   * Prompt for reveal
   */
  async promptReveal(matchId) {
    const match = await this.redis.getMatch(matchId);
    
    if (!match) {
      throw new Error('Match not found');
    }
    
    if (match.turnCount < LIMITS.MIN_TURNS_FOR_REVEAL) {
      throw new Error('Not enough turns for reveal');
    }
    
    match.revealPrompted = true;
    match.revealVotes = [false, false];
    match.currentPhase = 'reveal_prompt';
    
    await this.redis.updateMatch(matchId, match);
    
    return match;
  }

  /**
   * Vote for reveal
   */
  async voteReveal(matchId, userIndex, vote) {
    const match = await this.redis.getMatch(matchId);
    
    if (!match) {
      throw new Error('Match not found');
    }
    
    if (!match.revealPrompted) {
      throw new Error('Reveal not prompted yet');
    }
    
    match.revealVotes[userIndex] = vote;
    
    // Check if both voted yes
    if (match.revealVotes[0] && match.revealVotes[1]) {
      match.revealed = true;
      match.currentPhase = 'revealed';
      match.state = MATCH_STATES.REVEALED;
      
      // Update PostgreSQL
      await this.db.updateConversation(match.conversationId, {
        revealed: true
      });
      
      // Track analytics
      for (const user of match.users) {
        if (user.userId) {
          await this.db.trackEvent({
            userId: user.userId,
            sessionId: user.sessionId,
            eventType: 'revealed',
            eventCategory: 'conversation',
            eventData: { 
              conversationId: match.conversationId,
              turnCount: match.turnCount
            }
          });
        }
      }
      
      // Update question metrics (led to reveal)
      if (match.conversationLog.length > 0) {
        const lastQuestion = match.conversationLog
          .filter(log => log.type === 'question')
          .pop();
        
        if (lastQuestion) {
          await this.db.query(`
            UPDATE question_engagement
            SET led_to_reveal = TRUE
            WHERE question_id = $1 AND conversation_id = $2
          `, [lastQuestion.questionId, match.conversationId]);
        }
      }
    }
    
    await this.redis.updateMatch(matchId, match);
    
    return match;
  }

  /**
   * End conversation
   */
  async endConversation(matchId, status = 'completed') {
    const match = await this.redis.getMatch(matchId);
    
    if (!match) {
      return;
    }
    
    // Update PostgreSQL
    if (match.conversationId) {
      await this.db.updateConversation(match.conversationId, {
        status: status,
        revealed: match.revealed || false,
        turnCount: match.turnCount,
        totalMessages: match.conversationLog.length
      });
      
      // Track analytics
      for (const user of match.users) {
        if (user.userId) {
          await this.db.trackEvent({
            userId: user.userId,
            sessionId: user.sessionId,
            eventType: 'conversation_ended',
            eventCategory: 'conversation',
            eventData: {
              conversationId: match.conversationId,
              status: status,
              turnCount: match.turnCount,
              revealed: match.revealed || false
            }
          });
        }
      }
    }
    
    // Clear match from user sessions
    for (const user of match.users) {
      await this.redis.updateSession(user.sessionId, { currentMatchId: null });
    }
    
    // Clean up Redis
    await this.redis.deleteMatch(matchId);
    
    console.log(`✅ Conversation ended: ${matchId} (${status})`);
  }

  /**
   * Rate conversation
   */
  async rateConversation(conversationId, userIndex, rating) {
    // Validate rating
    if (rating < 1 || rating > 5) {
      throw new Error('Rating must be between 1 and 5');
    }
    
    // Save to PostgreSQL
    await this.db.addConversationRating(conversationId, userIndex, rating);
    
    // Update question ratings for this conversation
    await this.db.questions.updateConversationRating(conversationId, rating);
    
    // Track analytics
    const conversation = await this.db.getConversation(conversationId);
    const userId = userIndex === 0 ? conversation.user1Id : conversation.user2Id;
    
    if (userId) {
      await this.db.trackEvent({
        userId: userId,
        sessionId: null,
        eventType: 'conversation_rated',
        eventCategory: 'feedback',
        eventData: {
          conversationId: conversationId,
          rating: rating
        }
      });
    }
  }

  /**
   * Get conversation history for user
   */
  async getUserConversations(userId, options = {}) {
    return await this.db.conversations.getUserConversations(userId, options);
  }

  /**
   * Get complete conversation with logs
   */
  async getCompleteConversation(conversationId) {
    return await this.db.getCompleteConversation(conversationId);
  }

  /**
   * Search conversations
   */
  async searchConversations(searchTerm, userId = null) {
    return await this.db.conversations.searchLogs(searchTerm, { userId });
  }
}

module.exports = ConversationService;