/**
 * REFINED Session Recovery Service
 * Fixes: proper cleanup, orphan detection, graceful timeouts
 */
const { TIMEOUTS } = require('../../shared/constants');

class SessionRecoveryService {
  constructor(redisService, dbService) {
    this.redis = redisService;
    this.db = dbService;
    this.cleanupJob = null;
  }

  /**
   * Start the cleanup job
   */
  startCleanupJob() {
    // Run cleanup every 2 minutes (more frequent for better UX)
    this.cleanupJob = setInterval(async () => {
      await this.cleanupExpiredSessions();
    }, 2 * 60 * 1000); // 2 minutes

    console.log('  ✓ Session cleanup job started (2min interval)');
  }

  /**
   * Stop the cleanup job
   */
  stopCleanupJob() {
    if (this.cleanupJob) {
      clearInterval(this.cleanupJob);
      this.cleanupJob = null;
      console.log('  ✓ Session cleanup job stopped');
    }
  }

  /**
   * Mark session as disconnected
   */
  async markSessionDisconnected(sessionId, graceful = false) {
    try {
      const session = await this.redis.getSession(sessionId);
      if (!session) {
        console.log(`  ⚠️ Session ${sessionId} not found for disconnect marking`);
        return;
      }

      await this.redis.updateSession(sessionId, {
        disconnected: true,
        disconnectedAt: Date.now(),
        gracefulDisconnect: graceful
      });

      console.log(`  📝 Session ${sessionId} marked as ${graceful ? 'gracefully' : 'ungracefully'} disconnected`);

      // If in a match and ungraceful disconnect, notify partner
      if (session.currentMatchId && !graceful) {
        const match = await this.redis.getMatch(session.currentMatchId);
        
        if (match) {
          const userIndex = match.users.findIndex(u => u.sessionId === sessionId);
          
          if (userIndex !== -1) {
            const partnerIndex = (userIndex + 1) % 2;
            const partnerSessionId = match.users[partnerIndex].sessionId;
            
            console.log(`  ⚠️ User ${sessionId} disconnected from match ${session.currentMatchId}`);
            
            // Partner will be notified via socket handler
            // Just log here for monitoring
          }
        }
      }
    } catch (error) {
      console.error('Error marking session disconnected:', error);
    }
  }

  /**
   * Cleanup expired sessions
   */
  async cleanupExpiredSessions() {
    try {
      console.log('🧹 Running session cleanup...');

      // Get all session keys
      const sessionKeys = await this.redis.keys('session:*');
      
      if (sessionKeys.length === 0) {
        console.log('  ℹ️ No sessions to clean up');
        return;
      }

      let expiredCount = 0;
      let savedCount = 0;
      let orphanedMatches = 0;

      const now = Date.now();
      
      // Timeouts
      const UNGRACEFUL_TIMEOUT = 3 * 60 * 1000; // 3 minutes for ungraceful disconnects
      const GRACEFUL_TIMEOUT = 24 * 60 * 60 * 1000; // 24 hours for graceful disconnects
      const ACTIVE_TIMEOUT = 30 * 60 * 1000; // 30 minutes of inactivity for active sessions

      for (const key of sessionKeys) {
        try {
          const sessionId = key.replace('session:', '');
          const session = await this.redis.getSession(sessionId);

          if (!session) continue;

          const lastActivity = session.lastActivity || session.connectedAt || now;
          const timeSinceActivity = now - lastActivity;

          // CASE 1: Ungraceful disconnect - short timeout
          if (session.disconnected && !session.gracefulDisconnect) {
            const disconnectedAt = session.disconnectedAt || lastActivity;
            const timeSinceDisconnect = now - disconnectedAt;

            if (timeSinceDisconnect > UNGRACEFUL_TIMEOUT) {
              // Session expired due to ungraceful disconnect
              if (session.currentMatchId) {
                await this.handleExpiredMatch(session.currentMatchId, sessionId);
                orphanedMatches++;
              }

              // Save user data if logged in
              if (session.userId) {
                await this.saveSessionToDatabase(session);
                savedCount++;
              }

              // Delete session
              await this.redis.deleteSession(sessionId);
              expiredCount++;
              
              console.log(`  🗑️ Expired ungraceful session: ${sessionId}`);
            }
          }
          
          // CASE 2: Graceful disconnect - long timeout
          else if (session.disconnected && session.gracefulDisconnect) {
            const disconnectedAt = session.disconnectedAt || lastActivity;
            const timeSinceDisconnect = now - disconnectedAt;

            if (timeSinceDisconnect > GRACEFUL_TIMEOUT) {
              // Save session to database if user is logged in
              if (session.userId) {
                await this.saveSessionToDatabase(session);
                savedCount++;
              }

              // Delete from Redis
              await this.redis.deleteSession(sessionId);
              expiredCount++;
              
              console.log(`  🗑️ Expired graceful session: ${sessionId}`);
            }
          }
          
          // CASE 3: Active session but no activity for too long
          else if (!session.disconnected && timeSinceActivity > ACTIVE_TIMEOUT) {
            console.log(`  ⚠️ Active session ${sessionId} inactive for ${Math.round(timeSinceActivity / 60000)}min`);
            
            // Mark as disconnected (ungraceful)
            await this.markSessionDisconnected(sessionId, false);
          }
          
        } catch (sessionError) {
          console.error(`Error processing session ${key}:`, sessionError);
        }
      }

      if (expiredCount > 0 || savedCount > 0 || orphanedMatches > 0) {
        console.log(`  ✓ Cleanup complete: ${expiredCount} expired, ${savedCount} saved, ${orphanedMatches} orphaned matches`);
      } else {
        console.log('  ✓ No cleanup needed');
      }
      
    } catch (error) {
      console.error('Session cleanup error:', error);
    }
  }

  /**
   * Handle expired match (one or both users disconnected)
   */
  async handleExpiredMatch(matchId, disconnectedSessionId) {
    try {
      const match = await this.redis.getMatch(matchId);
      if (!match) {
        console.log(`  ℹ️ Match ${matchId} already deleted`);
        return;
      }

      console.log(`  🗑️ Handling expired match: ${matchId}`);

      // Find the disconnected user and partner
      const disconnectedIndex = match.users.findIndex(u => u.sessionId === disconnectedSessionId);
      
      if (disconnectedIndex === -1) {
        console.log(`  ⚠️ Disconnected user not found in match ${matchId}`);
        return;
      }

      const partnerIndex = (disconnectedIndex + 1) % 2;
      const partner = match.users[partnerIndex];

      // Check if partner is still connected
      let partnerStillConnected = false;
      
      if (partner.sessionId) {
        const partnerSession = await this.redis.getSession(partner.sessionId);
        
        if (partnerSession && !partnerSession.disconnected) {
          partnerStillConnected = true;
          
          // Partner is still connected - notify them
          console.log(`  📢 Notifying partner ${partner.sessionId} about expired match`);
          
          // The socket handler will handle the notification
          // We just need to mark the match as ended
        }
        
        // Clear match from partner's session
        await this.redis.updateSession(partner.sessionId, { currentMatchId: null });
      }

      // Clear match from disconnected user's session
      await this.redis.updateSession(disconnectedSessionId, { currentMatchId: null });

      // Save conversation as abandoned in database
      if (match.conversationId) {
        await this.db.updateConversation(match.conversationId, {
          status: 'abandoned',
          endedAt: new Date()
        });

        // Track analytics
        await this.db.trackEvent({
          userId: match.users[disconnectedIndex].userId,
          sessionId: disconnectedSessionId,
          eventType: 'conversation_abandoned',
          eventCategory: 'conversation',
          eventData: {
            conversationId: match.conversationId,
            reason: 'timeout',
            partnerStillConnected
          }
        });
      }

      // Delete match from Redis
      await this.redis.deleteMatch(matchId);
      
      console.log(`  ✓ Match ${matchId} ended and cleaned up`);
      
    } catch (error) {
      console.error('Error handling expired match:', error);
    }
  }

  /**
   * Save session state to database for recovery
   */
  async saveSessionToDatabase(session) {
    if (!session.userId) return;

    try {
      // Update user's last active time
      await this.db.users.update(session.userId, {
        lastActiveAt: new Date(session.lastActivity || Date.now())
      });

      console.log(`  💾 Saved session state for user ${session.userId}`);
      
    } catch (error) {
      console.error('Error saving session to database:', error);
    }
  }

  /**
   * Recover session from database
   */
  async recoverSessionFromDatabase(userId) {
    try {
      const user = await this.db.getUserById(userId);
      if (!user) return null;

      // Check for active conversations
      const activeConversations = await this.db.conversations.getUserConversations(userId, {
        status: 'active',
        limit: 1
      });

      return {
        userId: user.id,
        pseudoName: user.pseudoName,
        tier: user.tier,
        hasActiveConversation: activeConversations.length > 0,
        activeConversation: activeConversations[0] || null
      };
      
    } catch (error) {
      console.error('Error recovering session from database:', error);
      return null;
    }
  }

  /**
   * Clean up orphaned matches (both users disconnected)
   */
  async cleanupOrphanedMatches() {
    try {
      console.log('🧹 Checking for orphaned matches...');

      const matchKeys = await this.redis.keys('match:*');
      
      if (matchKeys.length === 0) return;

      let orphanedCount = 0;
      const now = Date.now();
      const MATCH_ORPHAN_TIMEOUT = 5 * 60 * 1000; // 5 minutes

      for (const key of matchKeys) {
        try {
          const matchId = key.replace('match:', '');
          const match = await this.redis.getMatch(matchId);

          if (!match) continue;

          // Check if both users are disconnected or inactive
          let allUsersDisconnected = true;
          let oldestDisconnect = now;

          for (const user of match.users) {
            if (!user.sessionId) continue;

            const session = await this.redis.getSession(user.sessionId);

            if (session && !session.disconnected) {
              allUsersDisconnected = false;
              break;
            }

            if (session && session.disconnectedAt) {
              oldestDisconnect = Math.min(oldestDisconnect, session.disconnectedAt);
            }
          }

          // If all users disconnected and enough time has passed
          if (allUsersDisconnected) {
            const timeSinceOldestDisconnect = now - oldestDisconnect;

            if (timeSinceOldestDisconnect > MATCH_ORPHAN_TIMEOUT) {
              console.log(`  🗑️ Orphaned match found: ${matchId}`);
              
              // Mark as abandoned
              if (match.conversationId) {
                await this.db.updateConversation(match.conversationId, {
                  status: 'abandoned',
                  endedAt: new Date()
                });
              }

              // Delete match
              await this.redis.deleteMatch(matchId);
              orphanedCount++;
            }
          }
          
        } catch (matchError) {
          console.error(`Error processing match ${key}:`, matchError);
        }
      }

      if (orphanedCount > 0) {
        console.log(`  ✓ Cleaned up ${orphanedCount} orphaned matches`);
      }
      
    } catch (error) {
      console.error('Error cleaning orphaned matches:', error);
    }
  }

  /**
   * Get recovery statistics
   */
  async getRecoveryStats() {
    try {
      const sessionKeys = await this.redis.keys('session:*');
      
      let total = 0;
      let disconnected = 0;
      let graceful = 0;
      let inMatch = 0;
      let active = 0;

      for (const key of sessionKeys) {
        const sessionId = key.replace('session:', '');
        const session = await this.redis.getSession(sessionId);
        
        if (!session) continue;

        total++;
        if (session.disconnected) disconnected++;
        if (session.gracefulDisconnect) graceful++;
        if (session.currentMatchId) inMatch++;
        if (!session.disconnected) active++;
      }

      return {
        totalSessions: total,
        activeSessions: active,
        disconnectedSessions: disconnected,
        gracefulDisconnects: graceful,
        sessionsInMatch: inMatch
      };
    } catch (error) {
      console.error('Error getting recovery stats:', error);
      return {
        totalSessions: 0,
        activeSessions: 0,
        disconnectedSessions: 0,
        gracefulDisconnects: 0,
        sessionsInMatch: 0
      };
    }
  }

  /**
   * Force clean a specific session
   */
  async forceCleanSession(sessionId) {
    try {
      const session = await this.redis.getSession(sessionId);
      
      if (!session) {
        console.log(`  ℹ️ Session ${sessionId} not found`);
        return false;
      }

      // Handle active match
      if (session.currentMatchId) {
        await this.handleExpiredMatch(session.currentMatchId, sessionId);
      }

      // Save to database if user
      if (session.userId) {
        await this.saveSessionToDatabase(session);
      }

      // Delete session
      await this.redis.deleteSession(sessionId);
      
      console.log(`  ✓ Force cleaned session: ${sessionId}`);
      return true;
      
    } catch (error) {
      console.error('Error force cleaning session:', error);
      return false;
    }
  }
}

module.exports = SessionRecoveryService;