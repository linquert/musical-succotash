/**
 * REFINED Socket Handler (PostgreSQL Version)
 * Fixes: session recovery, orphan sessions, connection handling, proper state sync
 */
const { SOCKET_EVENTS } = require('../../shared/constants');

class SocketHandler {
  constructor(io, services) {
    this.io = io;
    this.services = services;
    this.redis = services.redis;
    this.db = services.db;
    this.conversation = services.conversation;
    this.question = services.question;
    this.word = services.word;
    this.matchmaking = services.matchmaking;
    this.sessionRecovery = services.sessionRecovery;
    
    // Track active socket-to-session bindings
    this.activeBindings = new Map(); // socketId => sessionId
  }

  /**
   * Handle new connection
   */
  async handleConnection(socket) {
    console.log(`🔌 Client connected: ${socket.id}`);
    
    // Track connection analytics
    await this.db.trackEvent({
      userId: null,
      sessionId: null,
      eventType: 'socket_connect',
      eventCategory: 'connection',
      eventData: {
        socketId: socket.id,
        userAgent: socket.handshake.headers['user-agent']
      }
    });
    
    // Set up event handlers
    this.setupEventHandlers(socket);
  }

  setupEventHandlers(socket) {
    // === SESSION MANAGEMENT ===
    socket.on('create_session', (data) => this.handleCreateSession(socket, data));
    socket.on('recover_session', (data) => this.handleRecoverSession(socket, data));
    socket.on('graceful_disconnect', (data) => this.handleGracefulDisconnect(socket, data));
    socket.on('sync_state', () => this.handleSyncState(socket));
    
    // === MATCHMAKING ===
    socket.on('enter_queue', (data) => this.handleEnterQueue(socket, data));
    socket.on('leave_queue', () => this.handleLeaveQueue(socket));
    
    // === CONVERSATION ===
    socket.on(SOCKET_EVENTS.SELECT_QUESTION, (data) => this.handleSelectQuestion(socket, data));
    socket.on(SOCKET_EVENTS.REFRESH_QUESTIONS, () => this.handleRefreshQuestions(socket));
    socket.on(SOCKET_EVENTS.SUBMIT_RESPONSE, (data) => this.handleSubmitResponse(socket, data));
    socket.on(SOCKET_EVENTS.VOTE_REVEAL, (data) => this.handleVoteReveal(socket, data));
    socket.on('rate_conversation', (data) => this.handleRateConversation(socket, data));
    socket.on(SOCKET_EVENTS.EXIT_CONVERSATION, () => this.handleExitConversation(socket));
    socket.on('ping', () => socket.emit('pong'));

    // === WORD BUILDER ===
    socket.on(SOCKET_EVENTS.GET_WORD_SUGGESTIONS, (data) => this.handleGetWordSuggestions(socket, data));
    
    // === PLAYGROUND ===
    socket.on('playground_action', (data) => this.handlePlaygroundAction(socket, data));
    socket.on(SOCKET_EVENTS.TOGGLE_PLAYGROUND, (data) => this.handleTogglePlayground(socket, data));
    
    // === DISCONNECT ===
    socket.on('disconnect', (reason) => this.handleDisconnect(socket, reason));
  }

  // ===== SESSION MANAGEMENT =====

  /**
   * Create new session (anonymous or authenticated)
   */
  async handleCreateSession(socket, data = {}) {
    try {
      console.log(`📝 Creating session for socket ${socket.id}`);
      
      const pseudoName = data.pseudoName || this.generatePseudoName();
      const userId = data.userId || null;
      
      // Check if this socket already has a session bound
      const existingSessionId = this.activeBindings.get(socket.id);
      if (existingSessionId) {
        console.log(`  ⚠️ Socket ${socket.id} already bound to ${existingSessionId}`);
        const existingSession = await this.redis.getSession(existingSessionId);
        if (existingSession) {
          socket.emit('session_created', {
            sessionId: existingSessionId,
            pseudoName: existingSession.pseudoName,
            tier: existingSession.tier
          });
          return;
        }
      }
      
      // Get user tier if logged in
      let tier = 'FREE';
      let user = null;
      
      if (userId) {
        user = await this.db.getUserById(userId);
        if (user) {
          tier = user.tier;
          socket.userId = userId;
        }
      }
      
      // Create session ID
      const sessionId = userId ? `user_${userId}` : `anon_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      // Check if this user already has an active session
      if (userId) {
        const existingUserSession = await this.redis.getSession(`user_${userId}`);
        if (existingUserSession && existingUserSession.socketId && existingUserSession.socketId !== socket.id) {
          console.log(`  🔄 User ${userId} has existing session, migrating to new socket`);
          
          // Unbind old socket
          this.activeBindings.delete(existingUserSession.socketId);
          
          // Clean up old socket's active match if orphaned
          if (existingUserSession.currentMatchId) {
            await this.handleOrphanedMatch(existingUserSession.currentMatchId, existingUserSession.socketId);
          }
        }
      }
      
      // Create session in Redis
      const session = {
        sessionId,
        socketId: socket.id,
        pseudoName,
        userId,
        tier,
        connectedAt: Date.now(),
        lastActivity: Date.now(),
        disconnected: false,
        gracefulDisconnect: false
      };
      
      await this.redis.createSession(sessionId, session);
      socket.sessionId = sessionId;
      
      // Bind socket to session
      this.activeBindings.set(socket.id, sessionId);
      
      // Add to active connections
      await this.redis.addActiveConnection(socket.id, sessionId);
      
      // Track analytics
      await this.db.trackEvent({
        userId,
        sessionId,
        eventType: 'session_start',
        eventCategory: 'session',
        eventData: { pseudoName, tier }
      });
      
      // Send to client
      socket.emit('session_created', {
        sessionId,
        pseudoName,
        tier,
        userId: userId || undefined
      });
      
      console.log(`✅ Session created: ${sessionId} (${pseudoName})`);
      
    } catch (error) {
      console.error('Create session error:', error);
      socket.emit(SOCKET_EVENTS.ERROR, { message: 'Failed to create session' });
    }
  }

  /**
   * Recover existing session
   */
  async handleRecoverSession(socket, data) {
    try {
      const { sessionId, timestamp } = data;
      
      console.log(`🔄 Attempting session recovery: ${sessionId} for socket ${socket.id}`);
      
      // Check if another socket is already using this session
      const existingBinding = Array.from(this.activeBindings.entries())
        .find(([, sid]) => sid === sessionId);
      
      if (existingBinding && existingBinding[0] !== socket.id) {
        console.log(`  ⚠️ Session ${sessionId} already bound to socket ${existingBinding[0]}`);
        
        // Check if the old socket is still connected
        const oldSocket = this.io.sockets.sockets.get(existingBinding[0]);
        
        if (oldSocket && oldSocket.connected) {
          console.log(`  🔀 Migrating session to new socket`);
          // Disconnect old socket
          oldSocket.disconnect(true);
        }
        
        // Unbind old socket
        this.activeBindings.delete(existingBinding[0]);
      }
      
      // Check Redis first
      let session = await this.redis.getSession(sessionId);
      
      // If not in Redis but has userId, recreate from PostgreSQL
      if (!session && sessionId.startsWith('user_')) {
        const userId = sessionId.replace('user_', '');
        const user = await this.db.getUserById(userId);
        
        if (user) {
          session = {
            sessionId,
            socketId: socket.id,
            pseudoName: user.pseudoName,
            userId: user.id,
            tier: user.tier,
            connectedAt: Date.now(),
            lastActivity: Date.now(),
            disconnected: false,
            gracefulDisconnect: false
          };
          
          // Save to Redis
          await this.redis.createSession(sessionId, session);
          console.log(`  ✓ Recreated session from PostgreSQL user: ${userId}`);
        }
      }
      
      if (!session) {
        console.log(`  ✗ Session not found: ${sessionId}`);
        socket.emit('session_recovery_failed');
        return;
      }
      
      // Update socket binding
      socket.sessionId = sessionId;
      socket.userId = session.userId;
      
      await this.redis.updateSession(sessionId, { 
        socketId: socket.id,
        lastActivity: Date.now(),
        disconnected: false,
        gracefulDisconnect: false
      });
      
      // Bind socket to session
      this.activeBindings.set(socket.id, sessionId);
      
      // Add to active connections
      await this.redis.addActiveConnection(socket.id, sessionId);
      
      // Check for active match
      let activeMatch = null;
      
      if (session.currentMatchId) {
        activeMatch = await this.redis.getMatch(session.currentMatchId);
        
        // If match not in Redis, try to restore from PostgreSQL
        if (!activeMatch && session.userId) {
          activeMatch = await this.restoreMatchFromPostgres(session.userId, session.currentMatchId);
        }
        
        // If match found, verify it's not orphaned
        if (activeMatch) {
          const isOrphaned = await this.checkMatchOrphaned(activeMatch);
          
          if (isOrphaned) {
            console.log(`  ⚠️ Match ${activeMatch.matchId} is orphaned, ending it`);
            await this.handleOrphanedMatch(activeMatch.matchId, sessionId);
            activeMatch = null;
            session.currentMatchId = null;
            await this.redis.updateSession(sessionId, { currentMatchId: null });
          } else {
            // Update session binding in match
            const myIndex = activeMatch.users.findIndex(u => 
              u.userId === session.userId || u.sessionId === sessionId
            );
            
            if (myIndex !== -1) {
              activeMatch.users[myIndex].sessionId = sessionId;
              await this.redis.updateMatch(activeMatch.matchId, activeMatch);
              
              // Notify partner of reconnection
              const partnerIndex = (myIndex + 1) % 2;
              const partnerSessionId = activeMatch.users[partnerIndex].sessionId;
              
              if (partnerSessionId) {
                const partnerSocketId = await this.redis.getSocketId(partnerSessionId);
                if (partnerSocketId) {
                  this.io.to(partnerSocketId).emit('partner_reconnected', {
                    message: `${session.pseudoName} reconnected`
                  });
                }
              }
            }
          }
        }
      }
      
      // Emit restoration
      socket.emit('session_restored', {
        session,
        activeMatch
      });
      
      console.log(`✅ Session restored: ${sessionId}`);
      
      // Track analytics
      await this.db.trackEvent({
        userId: session.userId,
        sessionId,
        eventType: 'session_restored',
        eventCategory: 'session',
        eventData: { 
          hasActiveMatch: !!activeMatch,
          matchId: activeMatch?.matchId
        }
      });
      
    } catch (error) {
      console.error('Recover session error:', error);
      socket.emit('session_recovery_failed');
    }
  }

  /**
   * Restore match from PostgreSQL
   */
  async restoreMatchFromPostgres(userId, matchId) {
    try {
      console.log(`  🔍 Restoring match ${matchId} from PostgreSQL for user ${userId}`);
      
      // Get conversation from database
      const conversation = await this.db.getCompleteConversation(matchId);
      
      if (!conversation || conversation.status !== 'active') {
        console.log(`  ✗ Conversation not found or not active`);
        return null;
      }
      
      // Get conversation logs
      const logs = await this.db.conversations.getLogs(matchId);
      
      // Get both users
      const user1 = await this.db.getUserById(conversation.user1Id);
      const user2 = await this.db.getUserById(conversation.user2Id);
      
      // Reconstruct match state
      const activeMatch = {
        matchId: conversation.id,
        users: [
          { 
            sessionId: conversation.user1Id ? `user_${conversation.user1Id}` : null,
            userId: conversation.user1Id, 
            pseudoName: user1?.pseudoName || conversation.user1Pseudo, 
            tier: user1?.tier || 'FREE' 
          },
          { 
            sessionId: conversation.user2Id ? `user_${conversation.user2Id}` : null,
            userId: conversation.user2Id, 
            pseudoName: user2?.pseudoName || conversation.user2Pseudo, 
            tier: user2?.tier || 'FREE' 
          }
        ],
        conversationLog: logs.map(log => ({
          type: log.entryType,
          userIndex: log.userIndex,
          text: log.content,
          data: log.data,
          timestamp: new Date(log.createdAt).getTime()
        })),
        state: conversation.revealed ? 'revealed' : 'active',
        currentPhase: conversation.revealed ? 'revealed' : 'question',
        currentTurn: 0,
        turnCount: conversation.turnCount || 0,
        createdAt: new Date(conversation.startedAt).getTime(),
        lastActivity: Date.now(),
        conversationId: conversation.id,
        revealVotes: [false, false]
      };
      
      // Save to Redis
      await this.redis.createMatch(conversation.id, activeMatch);
      console.log(`  ✓ Match restored from PostgreSQL: ${conversation.id}`);
      
      return activeMatch;
      
    } catch (error) {
      console.error('Error restoring match from PostgreSQL:', error);
      return null;
    }
  }

  /**
   * Check if match is orphaned (partner disconnected)
   */
  async checkMatchOrphaned(match) {
    if (!match || !match.users) return true;
    
    // Check both users
    for (const user of match.users) {
      if (!user.sessionId) continue;
      
      const session = await this.redis.getSession(user.sessionId);
      
      // If session doesn't exist or is disconnected for too long
      if (!session) {
        return true;
      }
      
      if (session.disconnected && !session.gracefulDisconnect) {
        const timeSinceDisconnect = Date.now() - (session.disconnectedAt || session.lastActivity);
        
        // If disconnected for more than 2 minutes without graceful disconnect
        if (timeSinceDisconnect > 2 * 60 * 1000) {
          return true;
        }
      }
    }
    
    return false;
  }

  /**
   * Handle orphaned match (one user left permanently)
   */
  async handleOrphanedMatch(matchId, leavingSessionId) {
    try {
      const match = await this.redis.getMatch(matchId);
      if (!match) return;
      
      console.log(`🗑️ Handling orphaned match: ${matchId}`);
      
      // Find the other user
      const leavingIndex = match.users.findIndex(u => u.sessionId === leavingSessionId);
      const remainingIndex = (leavingIndex + 1) % 2;
      const remainingUser = match.users[remainingIndex];
      
      // Notify remaining user if they're connected
      if (remainingUser.sessionId) {
        const remainingSession = await this.redis.getSession(remainingUser.sessionId);
        
        if (remainingSession && remainingSession.socketId) {
          const socket = this.io.sockets.sockets.get(remainingSession.socketId);
          
          if (socket && socket.connected) {
            socket.emit(SOCKET_EVENTS.PARTNER_EXITED, {
              reason: 'disconnected',
              message: 'Your partner disconnected'
            });
          }
        }
        
        // Clear match from remaining user's session
        await this.redis.updateSession(remainingUser.sessionId, { currentMatchId: null });
      }
      
      // Mark conversation as abandoned in database
      if (match.conversationId) {
        await this.db.updateConversation(match.conversationId, {
          status: 'abandoned',
          endedAt: new Date()
        });
        
        // Track analytics
        await this.db.trackEvent({
          userId: match.users[leavingIndex].userId,
          sessionId: leavingSessionId,
          eventType: 'conversation_abandoned',
          eventCategory: 'conversation',
          eventData: {
            conversationId: match.conversationId,
            reason: 'partner_disconnected'
          }
        });
      }
      
      // Delete match from Redis
      await this.redis.deleteMatch(matchId);
      
      console.log(`  ✓ Orphaned match handled: ${matchId}`);
      
    } catch (error) {
      console.error('Error handling orphaned match:', error);
    }
  }

  /**
   * Handle graceful disconnect
   */
  async handleGracefulDisconnect(socket, data) {
    try {
      if (!socket.sessionId) return;
      
      console.log(`👋 Graceful disconnect: ${socket.sessionId}`);
      
      await this.sessionRecovery.markSessionDisconnected(socket.sessionId, true);
      
      // Track analytics
      const session = await this.redis.getSession(socket.sessionId);
      if (session) {
        await this.db.trackEvent({
          userId: session.userId,
          sessionId: socket.sessionId,
          eventType: 'graceful_disconnect',
          eventCategory: 'session',
          eventData: { reason: data?.reason || 'unknown' }
        });
      }
      
    } catch (error) {
      console.error('Graceful disconnect error:', error);
    }
  }

  /**
   * Handle state sync request
   */
  async handleSyncState(socket) {
    try {
      if (!socket.sessionId) {
        socket.emit(SOCKET_EVENTS.ERROR, { message: 'No active session' });
        return;
      }
      
      const session = await this.redis.getSession(socket.sessionId);
      if (!session) {
        socket.emit(SOCKET_EVENTS.ERROR, { message: 'Session not found' });
        return;
      }
      
      // Update last activity
      await this.redis.updateSession(socket.sessionId, {
        lastActivity: Date.now()
      });
      
      // Get current match if any
      let match = null;
      if (session.currentMatchId) {
        match = await this.redis.getMatch(session.currentMatchId);
        
        // If match not found, try to restore from database
        if (!match && session.userId) {
          match = await this.restoreMatchFromPostgres(session.userId, session.currentMatchId);
        }
      }
      
      socket.emit('state_synced', {
        session,
        match
      });
      
      console.log(`🔄 State synced for ${socket.sessionId}`);
      
    } catch (error) {
      console.error('Sync state error:', error);
      socket.emit(SOCKET_EVENTS.ERROR, { message: 'Failed to sync state' });
    }
  }

  // ===== MATCHMAKING =====

  async handleEnterQueue(socket, data) {
    try {
      if (!socket.sessionId) {
        socket.emit(SOCKET_EVENTS.ERROR, { message: 'No active session' });
        return;
      }
      
      const session = await this.redis.getSession(socket.sessionId);
      if (!session) {
        socket.emit(SOCKET_EVENTS.ERROR, { message: 'Session not found' });
        return;
      }
      
      // Check if user is already in a match
      if (session.currentMatchId) {
        const existingMatch = await this.redis.getMatch(session.currentMatchId);
        
        if (existingMatch) {
          socket.emit(SOCKET_EVENTS.ERROR, { message: 'Already in a match' });
          return;
        } else {
          // Clear stale match reference
          await this.redis.updateSession(socket.sessionId, { currentMatchId: null });
        }
      }
      
      // Check tier limits
      const matchCountToday = await this.db.getMatchCountToday(session.userId);
      const tierLimits = {
        FREE: 5,
        PAID: 20,
        PREMIUM: 999
      };
      
      if (matchCountToday >= tierLimits[session.tier]) {
        socket.emit(SOCKET_EVENTS.ERROR, { 
          message: `Daily match limit reached (${tierLimits[session.tier]})`,
          code: 'DAILY_LIMIT_REACHED'
        });
        return;
      }
      
      // Add to queue
      await this.redis.addToQueue(socket.sessionId);
      
      const queueSize = await this.redis.getQueueSize();
      
      socket.emit('queue_joined', {
        position: queueSize,
        estimatedWait: queueSize * 3000 // Rough estimate: 3 seconds per person
      });
      
      console.log(`📝 User joined queue: ${socket.sessionId} (${queueSize} in queue)`);
      
      // Track analytics
      await this.db.trackEvent({
        userId: session.userId,
        sessionId: socket.sessionId,
        eventType: 'queue_joined',
        eventCategory: 'matchmaking',
        eventData: { queueSize }
      });
      
    } catch (error) {
      console.error('Enter queue error:', error);
      socket.emit(SOCKET_EVENTS.ERROR, { message: 'Failed to join queue' });
    }
  }

  async handleLeaveQueue(socket) {
    try {
      if (!socket.sessionId) return;
      
      await this.redis.removeFromQueue(socket.sessionId);
      
      socket.emit('queue_left');
      
      console.log(`🚪 User left queue: ${socket.sessionId}`);
      
    } catch (error) {
      console.error('Leave queue error:', error);
    }
  }

  // ===== CONVERSATION HANDLERS (SELECT QUESTION, SUBMIT RESPONSE, etc.) =====
  // (Keep existing conversation handlers - they're mostly fine)

  async handleSelectQuestion(socket, data) {
    try {
      const { questionId } = data;
      
      const session = await this.redis.getSession(socket.sessionId);
      if (!session || !session.currentMatchId) {
        socket.emit(SOCKET_EVENTS.ERROR, { message: 'No active match' });
        return;
      }
      
      const match = await this.redis.getMatch(session.currentMatchId);
      if (!match) {
        socket.emit(SOCKET_EVENTS.ERROR, { message: 'Match not found' });
        return;
      }
      
      // Delegate to conversation service
      await this.conversation.handleQuestionSelection(match, socket.sessionId, questionId);
      
    } catch (error) {
      console.error('Select question error:', error);
      socket.emit(SOCKET_EVENTS.ERROR, { message: 'Failed to select question' });
    }
  }

  async handleSubmitResponse(socket, data) {
    try {
      const { response } = data;
      
      const session = await this.redis.getSession(socket.sessionId);
      if (!session || !session.currentMatchId) {
        socket.emit(SOCKET_EVENTS.ERROR, { message: 'No active match' });
        return;
      }
      
      const match = await this.redis.getMatch(session.currentMatchId);
      if (!match) {
        socket.emit(SOCKET_EVENTS.ERROR, { message: 'Match not found' });
        return;
      }
      
      // Delegate to conversation service
      await this.conversation.handleResponseSubmission(match, socket.sessionId, response);
      
    } catch (error) {
      console.error('Submit response error:', error);
      socket.emit(SOCKET_EVENTS.ERROR, { message: 'Failed to submit response' });
    }
  }

  async handleVoteReveal(socket, data) {
    try {
      const { vote } = data;
      
      const session = await this.redis.getSession(socket.sessionId);
      if (!session || !session.currentMatchId) {
        socket.emit(SOCKET_EVENTS.ERROR, { message: 'No active match' });
        return;
      }
      
      const match = await this.redis.getMatch(session.currentMatchId);
      if (!match) {
        socket.emit(SOCKET_EVENTS.ERROR, { message: 'Match not found' });
        return;
      }
      
      // Delegate to conversation service
      await this.conversation.handleRevealVote(match, socket.sessionId, vote);
      
    } catch (error) {
      console.error('Vote reveal error:', error);
      socket.emit(SOCKET_EVENTS.ERROR, { message: 'Failed to vote' });
    }
  }

  async handleRefreshQuestions(socket) {
    try {
      const session = await this.redis.getSession(socket.sessionId);
      if (!session || !session.currentMatchId) {
        socket.emit(SOCKET_EVENTS.ERROR, { message: 'No active match' });
        return;
      }
      
      const match = await this.redis.getMatch(session.currentMatchId);
      if (!match) {
        socket.emit(SOCKET_EVENTS.ERROR, { message: 'Match not found' });
        return;
      }
      
      // Get new questions
      const questions = await this.question.recommendQuestions({
        turnCount: match.turnCount,
        tier: session.tier,
        userId: session.userId,
        previousQuestionIds: match.usedQuestionIds || []
      });
      
      socket.emit(SOCKET_EVENTS.QUESTIONS_REFRESHED, { questions });
      
    } catch (error) {
      console.error('Refresh questions error:', error);
      socket.emit(SOCKET_EVENTS.ERROR, { message: 'Failed to refresh questions' });
    }
  }

  async handleRateConversation(socket, data) {
    try {
      const { rating } = data;
      
      const session = await this.redis.getSession(socket.sessionId);
      if (!session || !session.currentMatchId) return;
      
      const match = await this.redis.getMatch(session.currentMatchId);
      if (!match) return;
      
      const userIndex = match.users.findIndex(u => u.sessionId === socket.sessionId);
      
      // Save rating to database
      await this.db.addConversationRating(match.matchId, userIndex, rating);
      
      console.log(`⭐ Conversation rated: ${rating}/5 by user ${userIndex}`);
      
    } catch (error) {
      console.error('Rate conversation error:', error);
    }
  }

  async handleExitConversation(socket) {
    try {
      const session = await this.redis.getSession(socket.sessionId);
      if (!session || !session.currentMatchId) return;
      
      const match = await this.redis.getMatch(session.currentMatchId);
      if (!match) return;
      
      // End the conversation
      await this.conversation.endConversation(session.currentMatchId, 'exited');
      
      // Notify partner
      const userIndex = match.users.findIndex(u => u.sessionId === socket.sessionId);
      const partnerIndex = (userIndex + 1) % 2;
      const partnerSessionId = match.users[partnerIndex].sessionId;
      
      if (partnerSessionId) {
        const partnerSocketId = await this.redis.getSocketId(partnerSessionId);
        if (partnerSocketId) {
          this.io.to(partnerSocketId).emit(SOCKET_EVENTS.PARTNER_EXITED);
        }
      }
      
      // Clear match from session
      await this.redis.updateSession(socket.sessionId, { currentMatchId: null });
      
      console.log(`🚪 User exited conversation: ${session.currentMatchId}`);
      
    } catch (error) {
      console.error('Exit conversation error:', error);
    }
  }

  // ===== WORD BUILDER =====

  async handleGetWordSuggestions(socket, data) {
    try {
      const { prefix } = data;
      
      if (!prefix || prefix.length === 0) {
        socket.emit(SOCKET_EVENTS.WORD_SUGGESTIONS, {
          prefix: prefix,
          suggestions: []
        });
        return;
      }
      
      const suggestions = await this.word.getSuggestions(prefix);
      
      socket.emit(SOCKET_EVENTS.WORD_SUGGESTIONS, {
        prefix: prefix,
        suggestions: suggestions
      });
      
    } catch (error) {
      console.error('Word suggestions error:', error);
      socket.emit(SOCKET_EVENTS.WORD_SUGGESTIONS, {
        prefix: data.prefix,
        suggestions: []
      });
    }
  }

  // ===== PLAYGROUND =====

  async handlePlaygroundAction(socket, data) {
    try {
      const { type, data: payload } = data;
      
      const session = await this.redis.getSession(socket.sessionId);
      if (!session || !session.currentMatchId) return;
      
      const match = await this.redis.getMatch(session.currentMatchId);
      if (!match) return;
      
      const userIndex = match.users.findIndex(u => u.sessionId === socket.sessionId);
      const partnerIndex = (userIndex + 1) % 2;
      const partnerSessionId = match.users[partnerIndex].sessionId;
      
      // Broadcast to partner
      const partnerSocketId = await this.redis.getSocketId(partnerSessionId);
      if (partnerSocketId) {
        this.io.to(partnerSocketId).emit('playground_action', { type, data: payload });
      }
      
    } catch (error) {
      console.error('Playground action error:', error);
    }
  }

  async handleTogglePlayground(socket, data) {
    try {
      const { isOpen, gameType } = data;
      
      const session = await this.redis.getSession(socket.sessionId);
      if (!session || !session.currentMatchId) return;
      
      const match = await this.redis.getMatch(session.currentMatchId);
      if (!match) return;
      
      const userIndex = match.users.findIndex(u => u.sessionId === socket.sessionId);
      const partnerIndex = (userIndex + 1) % 2;
      const partnerSessionId = match.users[partnerIndex].sessionId;
      
      // Broadcast to partner
      const partnerSocketId = await this.redis.getSocketId(partnerSessionId);
      if (partnerSocketId) {
        this.io.to(partnerSocketId).emit(SOCKET_EVENTS.TOGGLE_PLAYGROUND, { isOpen, gameType });
      }
      
    } catch (error) {
      console.error('Toggle playground error:', error);
    }
  }

  // ===== DISCONNECT =====

  async handleDisconnect(socket, reason) {
    console.log(`🔌 Client disconnected: ${socket.id} - ${reason}`);
    
    try {
      // Remove binding
      this.activeBindings.delete(socket.id);
      
      if (socket.sessionId) {
        const session = await this.redis.getSession(socket.sessionId);
        
        if (session) {
          // Track analytics
          await this.db.trackEvent({
            userId: session.userId,
            sessionId: socket.sessionId,
            eventType: 'socket_disconnect',
            eventCategory: 'connection',
            eventData: {
              socketId: socket.id,
              reason: reason
            }
          });
          
          // Handle disconnect based on reason
          const isGraceful = session.gracefulDisconnect === true;
          
          if (!isGraceful) {
            // Ungraceful disconnect - mark session for recovery
            await this.sessionRecovery.markSessionDisconnected(socket.sessionId, false);
            
            // Notify partner if in match
            if (session.currentMatchId) {
              const match = await this.redis.getMatch(session.currentMatchId);
              
              if (match) {
                const userIndex = match.users.findIndex(u => u.sessionId === socket.sessionId);
                const partnerIndex = (userIndex + 1) % 2;
                const partnerSessionId = match.users[partnerIndex].sessionId;
                
                if (partnerSessionId) {
                  const partnerSocketId = await this.redis.getSocketId(partnerSessionId);
                  if (partnerSocketId) {
                    this.io.to(partnerSocketId).emit('partner_disconnected', {
                      message: `${session.pseudoName} disconnected`
                    });
                  }
                }
              }
            }
          }
        }
        
        // Remove from active connections
        await this.redis.removeActiveConnection(socket.id);
      }
      
    } catch (error) {
      console.error('Disconnect handler error:', error);
    }
  }

  // ===== HELPERS =====

  generatePseudoName() {
    const adjectives = ['Cool', 'Smart', 'Clever', 'Bright', 'Swift', 'Bold', 'Wise', 'Kind'];
    const nouns = ['Panda', 'Tiger', 'Eagle', 'Dolphin', 'Fox', 'Wolf', 'Bear', 'Lion'];
    const number = Math.floor(Math.random() * 100);
    
    const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
    const noun = nouns[Math.floor(Math.random() * nouns.length)];
    
    return `${adj}${noun}${number}`;
  }

  async notifyMatchUpdate(match) {
    for (let i = 0; i < match.users.length; i++) {
      const socketId = await this.redis.getSocketId(match.users[i].sessionId);
      
      if (socketId) {
        this.io.to(socketId).emit('match_update', {
          match: match,
          yourIndex: i,
          yourTurn: match.currentTurn === i
        });
      }
    }
  }

  async getSocketId(sessionId) {
    const session = await this.redis.getSession(sessionId);
    return session?.socketId || null;
  }
}

module.exports = SocketHandler;