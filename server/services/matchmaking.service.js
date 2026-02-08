/**
 * REFINED Matchmaking Service (PostgreSQL Version)
 * Fixes: proper queue handling, error recovery, notification delivery
 */
const { v4: uuidv4 } = require('uuid');
const { MATCH_STATES, TURN_PHASES, LIMITS } = require('../../shared/constants');

class MatchmakingService {
  constructor(redisService, conversationService,questionService, io) {
    this.redis = redisService;
    this.conversation = conversationService;
    this.question = questionService; // <--- Store the reference
    this.io = io;
    this.matchingInterval = null;
    this.isProcessing = false; // Prevent concurrent processing
  }

  /**
   * Start the matchmaking loop
   */
  startMatchingLoop(intervalMs = 1000) {
    if (this.matchingInterval) {
      console.log('  ⚠️ Matchmaking loop already running');
      return;
    }
    
    this.matchingInterval = setInterval(async () => {
      // Skip if already processing
      if (this.isProcessing) return;
      
      this.isProcessing = true;
      try {
        await this.processQueue();
      } catch (error) {
        console.error('Matchmaking loop error:', error);
      } finally {
        this.isProcessing = false;
      }
    }, intervalMs);
    
    console.log('✅ Matchmaking loop started');
  }

  /**
   * Stop the matchmaking loop
   */
  stopMatchingLoop() {
    if (this.matchingInterval) {
      clearInterval(this.matchingInterval);
      this.matchingInterval = null;
      console.log('ℹ️  Matchmaking loop stopped');
    }
  }

  /**
   * Add user to matchmaking queue
   */
  async addToQueue(sessionId, preferences = {}) {
    try {
      const session = await this.redis.getSession(sessionId);
      if (!session) {
        throw new Error('Session not found');
      }
      
      // Check if already in queue
      const queueMembers = await this.redis.getQueueMembers();
      if (queueMembers.includes(sessionId)) {
        console.log(`  ⚠️ ${sessionId} already in queue`);
        const queueSize = await this.redis.getQueueSize();
        return {
          queuePosition: queueMembers.indexOf(sessionId) + 1,
          estimatedWaitSeconds: Math.max(5, (queueSize - 1) * 3)
        };
      }
      
      // Add to queue
      await this.redis.addToQueue(sessionId);
      
      const queueSize = await this.redis.getQueueSize();
      
      console.log(`📋 Added to queue: ${sessionId} (position: ${queueSize})`);
      
      return {
        queuePosition: queueSize,
        estimatedWaitSeconds: Math.max(5, (queueSize - 1) * 3)
      };
    } catch (error) {
      console.error('Error adding to queue:', error);
      throw error;
    }
  }

  /**
   * Remove user from queue
   */
  async removeFromQueue(sessionId) {
    try {
      await this.redis.removeFromQueue(sessionId);
      console.log(`📋 Removed from queue: ${sessionId}`);
    } catch (error) {
      console.error('Error removing from queue:', error);
    }
  }

  /**
   * Process the matchmaking queue
   */
  async processQueue() {
    try {
      const queueSize = await this.redis.getQueueSize();
      
      if (queueSize < 2) return; // Need at least 2 people
      
      // Pop two users from queue
      const sessionId1 = await this.redis.popFromQueue();
      const sessionId2 = await this.redis.popFromQueue();
      
      if (!sessionId1 || !sessionId2) {
        // Put back the one that was popped
        if (sessionId1) await this.redis.addToQueue(sessionId1);
        if (sessionId2) await this.redis.addToQueue(sessionId2);
        return;
      }
      
      // Validate sessions still exist and are connected
      const session1 = await this.redis.getSession(sessionId1);
      const session2 = await this.redis.getSession(sessionId2);
      
      if (!session1 || !session2) {
        console.log(`  ⚠️ One or both sessions expired`);
        // Put valid one back in queue
        if (session1 && !session1.disconnected) await this.redis.addToQueue(sessionId1);
        if (session2 && !session2.disconnected) await this.redis.addToQueue(sessionId2);
        return;
      }
      
      // Check if sessions are disconnected
      if (session1.disconnected || session2.disconnected) {
        console.log(`  ⚠️ One or both users disconnected`);
        if (!session1.disconnected) await this.redis.addToQueue(sessionId1);
        if (!session2.disconnected) await this.redis.addToQueue(sessionId2);
        return;
      }
      
      // Check if users are already in a match
      if (session1.currentMatchId || session2.currentMatchId) {
        console.log(`  ⚠️ One or both users already in match`);
        // Don't put them back - they shouldn't be in queue
        return;
      }
      
      // Check if users are blocked (if both are logged in)
      if (session1.userId && session2.userId) {
        const areBlocked = await this.areUsersBlocked(session1.userId, session2.userId);
        if (areBlocked) {
          console.log(`  🚫 Users ${session1.userId} and ${session2.userId} are blocked`);
          // Put both back in queue
          await this.redis.addToQueue(sessionId1);
          await this.redis.addToQueue(sessionId2);
          return;
        }
      }
      
      // Create match
      const match = await this.createMatch(session1, session2);
      
      // Start conversation
      await this.conversation.startConversation(match);
      
      // Notify both users
      await this.notifyMatchFound(match);
      
      console.log(`✅ Match completed: ${match.matchId}`);
      
    } catch (error) {
      console.error('Matchmaking process error:', error);
    }
  }

  /**
   * Create a new match between two users
   */
  async createMatch(session1, session2) {
    const matchId = uuidv4();
    
    // Randomly decide who goes first
    const firstTurn = Math.random() < 0.5 ? 0 : 1;
    
    const matchData = {
      matchId,
      users: [
        {
          sessionId: session1.sessionId,
          userId: session1.userId || null,
          pseudoName: session1.pseudoName,
          tier: session1.tier || 'FREE'
        },
        {
          sessionId: session2.sessionId,
          userId: session2.userId || null,
          pseudoName: session2.pseudoName,
          tier: session2.tier || 'FREE'
        }
      ],
      state: MATCH_STATES.ACTIVE,
      currentTurn: firstTurn,
      currentPhase: TURN_PHASES.QUESTION,
      turnCount: 0,
      conversationLog: [],
      revealVotes: [false, false],
      revealPrompted: false,
      revealed: false,
      usedQuestionIds: [],
      createdAt: Date.now(),
      lastActivity: Date.now()
    };
    
    // Save match to Redis
    await this.redis.createMatch(matchId, matchData);
    
    // Update sessions with current match
    await this.redis.updateSession(session1.sessionId, { 
      currentMatchId: matchId,
      lastActivity: Date.now()
    });
    
    await this.redis.updateSession(session2.sessionId, { 
      currentMatchId: matchId,
      lastActivity: Date.now()
    });
    
    // Track metric
    await this.redis.incrementMetric('matches_created');
    
    console.log(`✅ Match created: ${matchId} (${session1.pseudoName} vs ${session2.pseudoName})`);
    
    return matchData;
  }

  /**
   * Notify both users that match was found
   */
  async notifyMatchFound(match) {
    for (let i = 0; i < match.users.length; i++) {
      const user = match.users[i];
      const partnerIndex = (i + 1) % 2;
      const partner = match.users[partnerIndex];
      
      try {
        const socketId = await this.getSocketIdForSession(user.sessionId);
        
        if (!socketId) {
          console.error(`  ✗ No socket found for ${user.sessionId}`);
          continue;
        }
        
        // Send match found event
        this.io.to(socketId).emit('match_found', {
          matchId: match.matchId,
          yourIndex: i,
          partnerPseudo: partner.pseudoName,
          yourTurn: match.currentTurn === i,
          match: match // Send full match data
        });
        
                // 2. Send initial turn state immediately
        if (match.currentPhase === 'question') {
          if (match.currentTurn === i) {
            // It is this user's turn to ask -> Send Questions
            try {
              const questions = await this.question.recommendQuestions({
                turnCount: match.turnCount,
                tier: user.tier,
                userId: user.userId,
                previousQuestionIds: match.usedQuestionIds || []
              });
              
              this.io.to(socketId).emit('your_turn_question', {
                questions,
                refreshesLeft: 3
              });
              console.log(`  📤 Sent initial questions to ${user.pseudoName}`);
            } catch (err) {
              console.error('Error getting questions:', err);
              this.io.to(socketId).emit('wait_for_question'); // Fallback
            }
          } else {
            // It is the partner's turn -> Show Waiting Screen
            this.io.to(socketId).emit('wait_for_question');
          }
        }

        console.log(`  📤 Notified ${user.pseudoName} of match`);
      } catch (error) {
        console.error(`Error notifying user ${user.sessionId}:`, error);
      }
    }
  }

  /**
   * Get socket ID for session
   */
  async getSocketIdForSession(sessionId) {
    try {
      const session = await this.redis.getSession(sessionId);
      return session?.socketId || null;
    } catch (error) {
      console.error('Error getting socket ID:', error);
      return null;
    }
  }

  /**
   * Check if users are blocked
   */
  async areUsersBlocked(userId1, userId2) {
    // This would check the user_blocks table
    // For now, placeholder
    return false;
  }

  /**
   * Get remaining matches for user today
   */
  async getMatchesRemaining(userId, tier) {
    const tierLimits = {
      FREE: 5,
      PAID: 20,
      PREMIUM: 999
    };
    
    const dailyLimit = tierLimits[tier] || 5;
    
    if (dailyLimit === 999) return 999; // Unlimited
    
    // This is a simplified version - in production would check actual DB
    return dailyLimit;
  }

  /**
   * Get queue statistics
   */
  async getQueueStats() {
    try {
      const size = await this.redis.getQueueSize();
      const matchesCreated = await this.redis.getMetric('matches_created');
      
      return {
        currentQueueSize: size,
        matchesCreatedToday: matchesCreated,
        isProcessing: this.isProcessing
      };
    } catch (error) {
      console.error('Error getting queue stats:', error);
      return {
        currentQueueSize: 0,
        matchesCreatedToday: 0,
        isProcessing: false
      };
    }
  }

  /**
   * Clean up stale queue entries
   */
  async cleanupStaleQueueEntries() {
    try {
      const queueMembers = await this.redis.getQueueMembers();
      
      let cleaned = 0;
      
      for (const sessionId of queueMembers) {
        const session = await this.redis.getSession(sessionId);
        
        // Remove if session doesn't exist or is disconnected
        if (!session || session.disconnected) {
          await this.redis.removeFromQueue(sessionId);
          cleaned++;
        }
      }
      
      if (cleaned > 0) {
        console.log(`🧹 Cleaned ${cleaned} stale queue entries`);
      }
      
      return cleaned;
    } catch (error) {
      console.error('Error cleaning queue:', error);
      return 0;
    }
  }
}

module.exports = MatchmakingService;