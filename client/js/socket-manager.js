/**
 * REFINED Socket Manager
 * Fixes: proper session creation, recovery timeout, connection handling, state sync
 */

class SocketManager {
  constructor(app) {
    this.app = app;
    this.socket = null;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 10;
    this.reconnectDelay = 1000;
    this.heartbeatInterval = null;
    this.connectionQuality = 'good';
    
    // State backup with complete snapshot
    this.lastKnownState = {
      session: null,
      match: null,
      conversationLog: [],
      currentPhase: null,
      currentTurn: null,
      revealState: {
        available: false,
        votes: [false, false],
        revealed: false
      },
      isMyTurn: false
    };
    
    // Pending actions queue
    this.pendingActions = [];
    
    // Metrics
    this.lastPing = null;
    this.lastPong = null;
    
    // Recovery state
    this.isRecovering = false;
    this.recoveryTimeout = null;
    
    // Session creation state
    this.sessionCreationPending = false;
  }

  initialize() {
    this.connect();
    this.setupVisibilityHandling();
  }

  connect() {
    console.log('🔌 Connecting to server...');
    
    this.socket = io({
      reconnection: true,
      reconnectionAttempts: this.maxReconnectAttempts,
      reconnectionDelay: this.reconnectDelay,
      reconnectionDelayMax: 10000,
      timeout: 20000,
      transports: ['websocket', 'polling']
    });

    this.setupEventHandlers();
  }

  setupEventHandlers() {
    // === CONNECTION EVENTS ===
    this.socket.on('connect', () => this.handleConnect());
    this.socket.on('disconnect', (reason) => this.handleDisconnect(reason));
    this.socket.on('reconnect', (attemptNumber) => this.handleReconnect(attemptNumber));
    this.socket.on('reconnect_attempt', (attemptNumber) => this.handleReconnectAttempt(attemptNumber));
    this.socket.on('reconnect_failed', () => this.handleReconnectFailed());
    this.socket.on('error', (error) => this.handleError(error));

    // === HEARTBEAT ===
    this.socket.on('pong', () => this.handlePong());
    
    // === SESSION & RECOVERY ===
    this.socket.on('session_created', (data) => this.handleSessionCreated(data));
    this.socket.on('session_restored', (data) => this.handleSessionRestored(data));
    this.socket.on('session_recovery_failed', () => this.handleRecoveryFailed());
    this.socket.on('state_synced', (data) => this.handleStateSynced(data));
    
    // === PARTNER STATUS ===
    this.socket.on('partner_reconnected', (data) => this.handlePartnerReconnected(data));
    this.socket.on('partner_disconnected', (data) => this.handlePartnerDisconnected(data));
  }

  // ===== CONNECTION HANDLERS =====

  handleConnect() {
    console.log('✅ Connected to server');
    this.reconnectAttempts = 0;
    this.connectionQuality = 'good';
    
    this.app.showConnectionStatus('connected');
    
    // Start heartbeat
    this.startHeartbeat();
    
    // Attempt session recovery or creation
    this.attemptSessionRecovery();
  }

  handleDisconnect(reason) {
    console.log('❌ Disconnected:', reason);
    this.connectionQuality = 'offline';
    
    this.app.showConnectionStatus('disconnected', { reason });
    
    this.stopHeartbeat();
    
    // Save current state before disconnect
    this.saveCurrentState();
    
    // Reset session creation flag
    this.sessionCreationPending = false;
    
    // If server disconnect, attempt manual reconnect
    if (reason === 'io server disconnect') {
      setTimeout(() => {
        if (!this.socket.connected) {
          this.socket.connect();
        }
      }, 1000);
    }
  }

  handleReconnect(attemptNumber) {
    console.log(`🔄 Reconnected after ${attemptNumber} attempts`);
    this.connectionQuality = 'good';
    this.app.showConnectionStatus('reconnected');
    
    // Restart heartbeat
    this.startHeartbeat();
    
    // Process any pending actions
    this.processPendingActions();
  }

  handleReconnectAttempt(attemptNumber) {
    console.log(`🔄 Reconnection attempt ${attemptNumber}/${this.maxReconnectAttempts}`);
    this.reconnectAttempts = attemptNumber;
    this.connectionQuality = 'poor';
    
    this.app.showConnectionStatus('reconnecting', {
      attempt: attemptNumber,
      max: this.maxReconnectAttempts
    });
  }

  handleReconnectFailed() {
    console.log('💀 Reconnection failed');
    this.connectionQuality = 'offline';
    this.app.showConnectionStatus('failed');
  }

  handleError(error) {
    console.error('Socket error:', error);
    this.app.showError('Connection error: ' + (error.message || 'Unknown error'));
  }

  handlePong() {
    this.lastPong = Date.now();
    
    if (this.lastPing) {
      const latency = this.lastPong - this.lastPing;
      this.updateConnectionQuality(latency);
    }
  }

  updateConnectionQuality(latency) {
    let quality;
    
    if (latency < 100) {
      quality = 'excellent';
    } else if (latency < 300) {
      quality = 'good';
    } else if (latency < 1000) {
      quality = 'poor';
    } else {
      quality = 'bad';
    }
    
    this.connectionQuality = quality;
    this.app.updateLatencyIndicator(latency, quality);
  }

  // ===== HEARTBEAT =====

  startHeartbeat() {
    // Stop existing heartbeat first
    this.stopHeartbeat();
    
    this.heartbeatInterval = setInterval(() => {
      if (this.socket && this.socket.connected) {
        this.lastPing = Date.now();
        this.socket.emit('ping');
      }
    }, 5000);
  }

  stopHeartbeat() {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  // ===== SESSION RECOVERY =====

  attemptSessionRecovery() {
    const savedSession = this.getSavedSession();
    
    if (savedSession && savedSession.sessionId) {
      console.log('🔄 Attempting session recovery...');
      this.isRecovering = true;
      
      // Set timeout for recovery
      this.recoveryTimeout = setTimeout(() => {
        if (this.isRecovering) {
          console.log('⏱️ Recovery timeout - creating new session');
          this.isRecovering = false;
          this.createNewSession();
        }
      }, 5000); // 5 second timeout for recovery
      
      this.socket.emit('recover_session', {
        sessionId: savedSession.sessionId,
        timestamp: savedSession.timestamp || Date.now()
      });
    } else {
      // No saved session - create new one
      console.log('✨ No saved session found - creating new session');
      this.createNewSession();
    }
  }

createNewSession() {
    // 1. Check if we are already waiting, but add a timeout check
    if (this.sessionCreationPending) {
      // If it's been stuck for more than 5 seconds, reset it automatically
      const timeStuck = Date.now() - (this.lastSessionAttempt || 0);
      if (timeStuck > 5000) {
         console.warn(`⚠️ Session creation lock stale (${timeStuck}ms). Resetting.`);
         this.sessionCreationPending = false;
      } else {
         console.log('⚠️ Session creation already pending. Please wait.');
         return;
      }
    }
    
    this.sessionCreationPending = true;
    this.lastSessionAttempt = Date.now(); // Track time
    console.log('📝 Requesting new session from server');
    
    // 2. Add a fallback timer: If server is silent for 5s, reset flag automatically
    setTimeout(() => {
        if (this.sessionCreationPending) {
            console.log('⚠️ Server took too long. Resetting creation flag to allow retry.');
            this.sessionCreationPending = false;
            // Optional: Auto-retry once
            // this.createNewSession(); 
        }
    }, 5000);

    // Get user ID if logged in
    const userId = this.app.authManager?.user?.id || null;
    
    this.socket.emit('create_session', {
      userId: userId,
      pseudoName: null // Server will generate
    });
  }
  handleSessionCreated(data) {
    console.log('✅ New session created:', data.sessionId);
    
    // Clear recovery state
    this.isRecovering = false;
    this.sessionCreationPending = false;
    
    if (this.recoveryTimeout) {
      clearTimeout(this.recoveryTimeout);
      this.recoveryTimeout = null;
    }
    
    // Update local state
    this.lastKnownState.session = data;
    this.saveSession(data);
    
    // Update app
    this.app.handleSessionCreated(data);
  }

  handleSessionRestored(data) {
    console.log('✅ Session restored:', data);
    
    // Clear recovery state
    this.isRecovering = false;
    this.sessionCreationPending = false;
    
    if (this.recoveryTimeout) {
      clearTimeout(this.recoveryTimeout);
      this.recoveryTimeout = null;
    }
    
    // Update local state with complete snapshot
    this.lastKnownState.session = data.session;
    this.saveSession(data.session);
    
    if (data.activeMatch) {
      this.lastKnownState.match = data.activeMatch;
      this.lastKnownState.conversationLog = data.activeMatch.conversationLog || [];
      this.lastKnownState.currentPhase = data.activeMatch.currentPhase;
      this.lastKnownState.currentTurn = data.activeMatch.currentTurn;
      
      // Restore reveal state
      if (data.activeMatch.state === 'reveal_voting') {
        this.lastKnownState.revealState.available = true;
        this.lastKnownState.revealState.votes = data.activeMatch.revealVotes || [false, false];
      } else if (data.activeMatch.state === 'revealed') {
        this.lastKnownState.revealState.revealed = true;
      }
      
      this.saveMatch(data.activeMatch);
    }
    
    // Update app with full state
    this.app.handleSessionCreated(data.session);
    
    if (data.activeMatch) {
      this.app.restoreMatch(data.activeMatch);
    }
    
    // Process any pending actions
    this.processPendingActions();
  }

  handleRecoveryFailed() {
    console.log('❌ Session recovery failed - creating new session');
    
    // Clear recovery state
    this.isRecovering = false;
    
    if (this.recoveryTimeout) {
      clearTimeout(this.recoveryTimeout);
      this.recoveryTimeout = null;
    }
    
    // Clear saved session data
    this.clearSavedData();
    
    // Create new session
    this.createNewSession();
  }

  handleStateSynced(data) {
    console.log('🔄 State synced from server');
    
    if (data.session) {
      this.lastKnownState.session = data.session;
      this.saveSession(data.session);
    }
    
    if (data.match) {
      this.lastKnownState.match = data.match;
      this.lastKnownState.conversationLog = data.match.conversationLog || [];
      this.lastKnownState.currentPhase = data.match.currentPhase;
      this.lastKnownState.currentTurn = data.match.currentTurn;
      
      // Update reveal state
      if (data.match.state === 'reveal_voting') {
        this.lastKnownState.revealState.available = true;
        this.lastKnownState.revealState.votes = data.match.revealVotes || [false, false];
      } else if (data.match.state === 'revealed') {
        this.lastKnownState.revealState.revealed = true;
      }
      
      this.saveMatch(data.match);
      
      if (this.app.currentMatch) {
        // Merge to keep local props while getting server state
        this.app.currentMatch = { ...this.app.currentMatch, ...data.match };
      }
      
      // Update app UI
      if (data.match.conversationLog) {
        this.app.updateConversationLog(data.match.conversationLog);
      }
    }
  }

  // ===== PARTNER STATUS =====

  handlePartnerReconnected(data) {
    console.log('✅ Partner reconnected');
    this.app.showPartnerStatus('reconnected', data.message);
    
    // Request state sync to ensure we're in sync
    if (this.lastKnownState.session) {
      this.syncState();
    }
  }

  handlePartnerDisconnected(data) {
    console.log('⚠️ Partner disconnected');
    this.app.showPartnerStatus('disconnected', data.message);
  }

  // ===== STATE MANAGEMENT =====

  saveCurrentState() {
    // Save complete state snapshot
    const state = {
      session: this.lastKnownState.session,
      match: this.lastKnownState.match,
      conversationLog: this.lastKnownState.conversationLog,
      currentPhase: this.lastKnownState.currentPhase,
      currentTurn: this.lastKnownState.currentTurn,
      revealState: { ...this.lastKnownState.revealState },
      timestamp: Date.now()
    };
    
    try {
      localStorage.setItem('touchblue_state', JSON.stringify(state));
    } catch (e) {
      console.warn('Failed to save state:', e);
    }
  }

  updateState(key, value) {
    this.lastKnownState[key] = value;
    
    if (key === 'session') {
      this.saveSession(value);
    } else if (key === 'match') {
      this.saveMatch(value);
    }
    
    // Save complete state
    this.saveCurrentState();
  }

  saveSession(session) {
    if (!session) return;
    
    try {
      localStorage.setItem('touchblue_session', JSON.stringify({
        sessionId: session.sessionId,
        pseudoName: session.pseudoName,
        tier: session.tier,
        userId: session.userId,
        timestamp: Date.now()
      }));
    } catch (e) {
      console.warn('Failed to save session:', e);
    }
  }

  saveMatch(match) {
    if (!match) return;
    
    try {
      localStorage.setItem('touchblue_match', JSON.stringify({
        matchId: match.matchId,
        conversationId: match.conversationId,
        state: match.state,
        timestamp: Date.now()
      }));
    } catch (e) {
      console.warn('Failed to save match:', e);
    }
  }

  getSavedSession() {
    try {
      const saved = localStorage.getItem('touchblue_session');
      if (!saved) return null;
      
      const data = JSON.parse(saved);
      
      // Check if session is too old (> 24 hours)
      const age = Date.now() - (data.timestamp || 0);
      if (age > 24 * 60 * 60 * 1000) {
        localStorage.removeItem('touchblue_session');
        return null;
      }
      
      return data;
    } catch (e) {
      console.warn('Failed to load session:', e);
      return null;
    }
  }

  clearSavedData() {
    try {
      localStorage.removeItem('touchblue_session');
      localStorage.removeItem('touchblue_match');
      localStorage.removeItem('touchblue_state');
    } catch (e) {
      console.warn('Failed to clear saved data:', e);
    }
  }

  // ===== STATE SYNC =====

  syncState() {
    if (this.socket && this.socket.connected && this.lastKnownState.session?.sessionId) {
      console.log('🔄 Requesting state sync...');
      this.socket.emit('sync_state', {
        sessionId: this.lastKnownState.session.sessionId
      });
    }
  }

  // ===== PAGE VISIBILITY HANDLING =====

  setupVisibilityHandling() {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        console.log('📱 Tab hidden - saving state');
        this.saveCurrentState();
      } else {
        console.log('📱 Tab visible - checking connection');
        
        if (!this.socket || !this.socket.connected) {
          console.log('  🔄 Connection lost while hidden - reconnecting');
          if (this.socket) {
            this.socket.connect();
          }
        } else if (this.lastKnownState.session) {
          // Sync state when tab becomes visible again
          this.syncState();
        }
      }
    });
    
    // Handle beforeunload
    window.addEventListener('beforeunload', (e) => {
      // Save complete state
      this.saveCurrentState();
      
      // Notify server of graceful disconnect
      if (this.socket && this.socket.connected) {
        this.socket.emit('graceful_disconnect', {
          reason: 'page_reload'
        });
      }
    });
  }

  // ===== PENDING ACTIONS =====

  queueAction(action, data) {
    this.pendingActions.push({
      action,
      data,
      timestamp: Date.now()
    });
    
    // Limit queue size
    if (this.pendingActions.length > 50) {
      this.pendingActions.shift();
    }
    
    console.log(`📦 Action queued: ${action} (${this.pendingActions.length} pending)`);
  }

  processPendingActions() {
    if (this.pendingActions.length === 0) return;
    
    console.log(`🔄 Processing ${this.pendingActions.length} pending actions`);
    
    const MAX_AGE = 5 * 60 * 1000; // 5 minutes
    
    while (this.pendingActions.length > 0) {
      const { action, data, timestamp } = this.pendingActions.shift();
      
      // Check if action is too old
      const age = Date.now() - timestamp;
      if (age > MAX_AGE) {
        console.warn('Skipping stale action:', action);
        continue;
      }
      
      // Emit action
      try {
        this.socket.emit(action, data);
      } catch (e) {
        console.error('Failed to emit queued action:', action, e);
      }
    }
  }

  // ===== EMIT WITH RESILIENCE =====

  emit(event, data, options = {}) {
    const { queueIfOffline = true, timeout = 5000 } = options;
    
    if (!this.socket || !this.socket.connected) {
      if (queueIfOffline) {
        console.log('📦 Queueing action (offline):', event);
        this.queueAction(event, data);
      }
      return Promise.reject(new Error('Not connected'));
    }
    
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        console.warn(`⚠️ Ack Timeout for event: ${event} (Server didn't respond in ${timeout}ms)`);
        // Don't reject - just resolve with null to prevent uncaught errors
        resolve(null);
      }, timeout);
      
      try {
        this.socket.emit(event, data, (response) => {
          clearTimeout(timer);
          resolve(response);
        });
      } catch (e) {
        clearTimeout(timer);
        console.error('Socket emit error:', e);
        // Fallback: emit without callback
        try {
          this.socket.emit(event, data);
        } catch (fallbackError) {
          console.error('Fallback emit failed:', fallbackError);
        }
        resolve(null);
      }
    });
  }

  // ===== CLEANUP =====

  destroy() {
    this.stopHeartbeat();
    
    if (this.recoveryTimeout) {
      clearTimeout(this.recoveryTimeout);
    }
    
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
  }
}

// Make available globally
if (typeof window !== 'undefined') {
  window.SocketManager = SocketManager;
}