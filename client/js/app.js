/**
 * REFINED TOUCHBLUE Client Application
 * Fixes: session creation flow, screen transitions, event handling
 */

class AuthManager {
  constructor(app) {
    this.app = app;
    this.user = null;
    this.token = localStorage.getItem('touchblue_token');
    this.checkUrlForToken();
  }

  checkUrlForToken() {
    const urlParams = new URLSearchParams(window.location.search);
    const token = urlParams.get('token');
    if (token) {
      this.token = token;
      localStorage.setItem('touchblue_token', token);
      window.history.replaceState({}, document.title, "/");
    }
  }

  loginWithGoogle() {
    window.location.href = '/api/auth/google';
  }

  logout() {
    this.user = null;
    this.token = null;
    localStorage.removeItem('touchblue_token');
    window.location.reload();
  }
}

class TouchBlueClient {
  constructor() {
    // Initialize SocketManager
    this.socketManager = new SocketManager(this);
    this.connectionStatus = new ConnectionStatus();
    
    this.socket = null; // Will be set by SocketManager
    this.session = null;
    this.currentMatch = null;
    this.currentState = 'loading';
    this.playgrounds = null; // Will be initialized after DOM ready
    this.authManager = new AuthManager(this);

    // Get constants
    this.EVENTS = window.TOUCHBLUE_CONSTANTS?.SOCKET_EVENTS || {};
    this.LIMITS = window.TOUCHBLUE_CONSTANTS?.LIMITS || {};
    
    this.wordBuilder = new WordBuilder();
    
    // Track if session is ready
    this.sessionReady = false;
  }

  emit(event, data) {
    return this.socketManager.emit(event, data);
  }

  async initialize() {
    console.log('🎮 Initializing TOUCHBLUE client...');
    
    // 1. Setup UI first
    this.setupUI();
    
    // 2. Initialize playgrounds (after DOM is ready)
    if (typeof PlaygroundManager !== 'undefined') {
      this.playgrounds = new PlaygroundManager(this);
    }
    
    // 3. Initialize socket manager
    this.socketManager.initialize();
    
    // 4. Assign socket reference
    this.socket = this.socketManager.socket;
    
    // 5. Register socket listeners
    this.registerSocketListeners();
    
    console.log('✅ Client initialized');
  }

  registerSocketListeners() {
    // Matchmaking
    this.socket.on('queue_joined', (data) => this.handleQueueJoined(data));
    this.socket.on(this.EVENTS.MATCH_FOUND, (data) => this.handleMatchFound(data));
    
    // Turn State Updates
    this.socket.on(this.EVENTS.YOUR_TURN_QUESTION, (data) => this.handleYourTurnQuestion(data));
    this.socket.on(this.EVENTS.WAIT_FOR_QUESTION, () => this.handleWaitForQuestion());
    this.socket.on(this.EVENTS.YOUR_TURN_RESPONSE, (data) => this.handleYourTurnResponse(data));
    this.socket.on(this.EVENTS.WAIT_FOR_RESPONSE, () => this.handleWaitForResponse());
    
    // Conversation Updates
    this.socket.on('conversation_update', (data) => {
      this.updateConversationLog(data.log);
      if (this.currentMatch) {
        this.currentMatch.turnCount = data.turnCount;
      }
    });

    this.socket.on(this.EVENTS.WORD_SUGGESTIONS, (data) => {
      this.wordBuilder.showSuggestions(data.suggestions);
    });

    // Reveal System
    this.socket.on(this.EVENTS.REVEAL_AVAILABLE, () => this.handleRevealAvailable());
    this.socket.on(this.EVENTS.REVEALED, (data) => this.handleRevealed(data));

    // Lifecycle
    this.socket.on(this.EVENTS.MATCH_ENDED, (data) => this.handleMatchEnded(data));
    this.socket.on(this.EVENTS.PARTNER_EXITED, () => this.handlePartnerExited());
    
    // Playground / Mini-app Sync
    if (this.playgrounds) {
      this.socket.on('playground_action', (payload) => {
        this.playgrounds.handleIncoming(payload.type, payload.data);
      });
      
      this.socket.on(this.EVENTS.TOGGLE_PLAYGROUND, (data) => {
        const overlay = document.getElementById(`${data.gameType}-playground`);
        if (overlay) {
          overlay.style.display = data.isOpen ? 'flex' : 'none';
          if (data.isOpen && this.playgrounds) {
            this.playgrounds.launch(data.gameType);
          } else if (this.playgrounds) {
            this.playgrounds.close();
          }
        }
      });
    }

    this.socket.on(this.EVENTS.ERROR, (data) => this.showError(data.message));
  }

  // ===== SESSION MANAGEMENT =====

  handleSessionCreated(data) {
    console.log('✅ Session created:', data);
    
    this.session = data;
    this.sessionReady = true;
    
    // Update UI
    const nameEl = document.getElementById('pseudo-name');
    if (nameEl) {
      nameEl.textContent = data.pseudoName || 'Anonymous';
    }
    
    const tierEl = document.getElementById('user-tier');
    if (tierEl) {
      tierEl.textContent = data.tier || 'Free';
    }
    
    // Transition to main menu
    console.log('🎯 Transitioning to main menu');
    this.showScreen('main-menu');
  }

  // Error display
  showError(message) {
    console.error('Error:', message);
    if (message && !message.includes('ping')) {
      // Create a nicer error UI instead of alert
      this.showNotification(message, 'error');
    }
  }

  showNotification(message, type = 'info') {
    let notif = document.getElementById('notification');
    
    if (!notif) {
      notif = document.createElement('div');
      notif.id = 'notification';
      notif.className = 'notification';
      document.body.appendChild(notif);
    }
    
    notif.className = `notification ${type}`;
    notif.textContent = message;
    notif.style.display = 'block';
    
    setTimeout(() => {
      notif.style.display = 'none';
    }, 3000);
  }

  // ===== MATCH RESTORATION =====

  restoreMatch(match) {
    console.log('🔄 Restoring match:', match);
    
    this.currentMatch = match;
    this.showScreen('chat-screen');
    
    // Restore complete conversation log
    if (match.conversationLog) {
      this.updateConversationLog(match.conversationLog);
    }
    
    // Restore turn state
    this.restoreTurnState(match);
    
    // Restore reveal state if applicable
    if (match.state === 'reveal_voting') {
      this.handleRevealAvailable();
    } else if (match.state === 'revealed') {
      this.showFreeTextChat();
    }
  }

  restoreTurnState(match) {
    if (!this.session || !match) return;
    
    // Determine which user index I am
    const mySessionId = this.session.sessionId;
    const myIndex = match.users.findIndex(u => u.sessionId === mySessionId);
    
    if (myIndex === -1) {
      console.error('User not found in match');
      return;
    }
    
    const isMyTurn = match.currentTurn === myIndex;
    
    // Update turn indicator
    const turnPhases = {
      'question': isMyTurn ? 'YOUR TURN TO ASK' : 'WAITING FOR QUESTION',
      'response': !isMyTurn ? 'YOUR TURN TO ANSWER' : 'WAITING FOR RESPONSE',
      'reveal_prompt': 'REVEAL AVAILABLE',
      'revealed': 'CHAT REVEALED'
    };
    
    this.setTurnIndicator(turnPhases[match.currentPhase] || 'IN PROGRESS');
    
    // Show appropriate UI
    if (match.currentPhase === 'question' && isMyTurn) {
      // Would need questions - request from server
      this.showWaitingState('Loading questions...');
    } else if (match.currentPhase === 'response' && !isMyTurn) {
      const lastLog = match.conversationLog[match.conversationLog.length - 1];
      if (lastLog && lastLog.type === 'question') {
        this.wordBuilder.reset();
        this.showWordBuilder(lastLog.text);
      }
    } else if (match.currentPhase === 'reveal_prompt') {
      this.handleRevealAvailable();
    } else {
      this.showWaitingState('Waiting for partner...');
    }
  }

  showFreeTextChat() {
    const inputArea = document.getElementById('input-area');
    
    inputArea.innerHTML = `
      <div class="free-text-chat">
        <h3>Free Text Chat</h3>
        <input type="text" id="free-text-input" class="word-input-field" 
               placeholder="Type your message..." autocomplete="off">
        <button class="btn btn-primary" id="send-free-text-btn">SEND</button>
      </div>
    `;
    
    const input = document.getElementById('free-text-input');
    const sendBtn = document.getElementById('send-free-text-btn');
    
    const sendMessage = () => {
      const text = input.value.trim();
      if (text) {
        this.emit(this.EVENTS.SEND_FREE_TEXT, { text });
        input.value = '';
      }
    };
    
    sendBtn.addEventListener('click', sendMessage);
    input.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') sendMessage();
    });
    
    input.focus();
  }

  // ===== PARTNER STATUS =====

  showPartnerStatus(status, message) {
    let indicator = document.getElementById('partner-status-indicator');
    
    if (!indicator) {
      indicator = document.createElement('div');
      indicator.id = 'partner-status-indicator';
      indicator.className = 'partner-status';
      document.body.appendChild(indicator);
    }
    
    indicator.className = `partner-status ${status}`;
    indicator.textContent = message;
    
    // Auto-hide after 3 seconds
    setTimeout(() => {
      if (indicator.parentNode) {
        indicator.style.animation = 'slideOut 0.3s ease-out';
        setTimeout(() => {
          if (indicator.parentNode) {
            indicator.parentNode.removeChild(indicator);
          }
        }, 300);
      }
    }, 3000);
  }

  // ===== CONNECTION STATUS =====

  showConnectionStatus(status, data) {
    this.connectionStatus.update(status, data);
  }

  updateLatencyIndicator(latency, quality) {
    this.connectionStatus.updateLatency(latency, quality);
  }

  // ===== UI SETUP =====

  setupUI() {
    // Sign in button
    const signInBtn = document.getElementById('sign-in-btn');
    if (signInBtn) {
      signInBtn.addEventListener('click', () => {
        if (this.authManager.user) {
          this.authManager.logout();
        } else {
          this.authManager.loginWithGoogle();
        }
      });
    }

    // Playground buttons
    const openMusicBtn = document.getElementById('open-music-btn');
    if (openMusicBtn) {
      openMusicBtn.addEventListener('click', () => {
        document.getElementById('music-playground').style.display = 'flex';
        if (this.playgrounds) this.playgrounds.launch('music');
        this.socket.emit(this.EVENTS.TOGGLE_PLAYGROUND, { isOpen: true, gameType: 'music' });
      });
    }

    const closeMusicBtn = document.getElementById('close-music-btn');
    if (closeMusicBtn) {
      closeMusicBtn.addEventListener('click', () => {
        document.getElementById('music-playground').style.display = 'none';
        if (this.playgrounds) this.playgrounds.close();
        this.socket.emit(this.EVENTS.TOGGLE_PLAYGROUND, { isOpen: false });
      });
    }

    const openDrawBtn = document.getElementById('open-draw-btn');
    if (openDrawBtn) {
      openDrawBtn.addEventListener('click', () => {
        document.getElementById('draw-playground').style.display = 'flex';
        if (this.playgrounds) this.playgrounds.launch('draw');
        this.socket.emit(this.EVENTS.TOGGLE_PLAYGROUND, { isOpen: true, gameType: 'draw' });
      });
    }

    const closeDrawBtn = document.getElementById('close-draw-btn');
    if (closeDrawBtn) {
      closeDrawBtn.addEventListener('click', () => {
        document.getElementById('draw-playground').style.display = 'none';
        if (this.playgrounds) this.playgrounds.close();
        this.socket.emit(this.EVENTS.TOGGLE_PLAYGROUND, { isOpen: false });
      });
    }

    // Main menu buttons
    const findMatchBtn = document.getElementById('find-match-btn');
    if (findMatchBtn) {
      findMatchBtn.addEventListener('click', () => {
        this.findMatch();
      });
    }

    const cancelMatchBtn = document.getElementById('cancel-match-btn');
    if (cancelMatchBtn) {
      cancelMatchBtn.addEventListener('click', () => {
        this.cancelMatch();
      });
    }

    const exitChatBtn = document.getElementById('exit-chat-btn');
    if (exitChatBtn) {
      exitChatBtn.addEventListener('click', () => {
        this.exitChat();
      });
    }

    const leaderboardBtn = document.getElementById('leaderboard-btn');
    if (leaderboardBtn) {
      leaderboardBtn.addEventListener('click', () => {
        this.showLeaderboard();
      });
    }

    const backFromLeaderboardBtn = document.getElementById('back-from-leaderboard-btn');
    if (backFromLeaderboardBtn) {
      backFromLeaderboardBtn.addEventListener('click', () => {
        this.showScreen('main-menu');
      });
    }

    // Tab switching for leaderboard
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        this.switchTab(e.target.dataset.tab);
      });
    });
  }

  // ===== MATCHMAKING =====

  findMatch() {
    if (!this.sessionReady) {
      this.showError('Please wait, connecting to server...');
      return;
    }
    
    this.socket.emit('enter_queue');
  }

  cancelMatch() {
    this.socket.emit('leave_queue');
    this.showScreen('main-menu');
  }

  handleQueueJoined(data) {
    this.showScreen('matchmaking-screen');
    const queuePosEl = document.getElementById('queue-position');
    if (queuePosEl) {
      queuePosEl.textContent = data.position || data.queuePosition || '-';
    }
  }

handleMatchFound(data) {
    console.log('🎮 Match found!', data);
    this.currentMatch = data;
    
    // 1. Move to the chat screen
    this.showScreen('chat-screen');

    // 2. Decide what UI to show in the input-area immediately
    if (data.yourTurn) {
        // I am the asker
        if (data.initialQuestions && data.initialQuestions.length > 0) {
            this.handleYourTurnQuestion({
                questions: data.initialQuestions,
                refreshesLeft: data.refreshesLeft || 3
            });
        } else {
            this.showWaitingState('Generating questions...');
            // Fallback: ask server for questions if they were missing
            this.socket.emit(this.EVENTS.REFRESH_QUESTIONS);
        }
    } else {
        // I am the waiter
        this.handleWaitForQuestion();
    }
  }

  // ===== TURN HANDLING =====

  handleYourTurnQuestion(data) {
    this.showQuestionPicker(data.questions, data.refreshesLeft);
    this.setTurnIndicator('YOUR TURN TO ASK');
  }

  handleWaitForQuestion() {
    this.showWaitingState('Waiting for question...');
    this.setTurnIndicator('WAITING FOR QUESTION');
  }

  handleYourTurnResponse(data) {
    this.wordBuilder.reset();
    this.showWordBuilder(data.questionText);
    this.setTurnIndicator('YOUR TURN TO ANSWER');
  }

  handleWaitForResponse() {
    this.showWaitingState('Waiting for response...');
    this.setTurnIndicator('WAITING FOR RESPONSE');
  }

  // ===== CONVERSATION LOG =====

  updateConversationLog(log) {
    const logEl = document.getElementById('conversation-log');
    if (!logEl) return;
    
    logEl.innerHTML = '';
    
    if (!log || !Array.isArray(log)) return;
    
    log.forEach(entry => {
      const msgDiv = document.createElement('div');
      
      if (entry.type === 'question') {
        msgDiv.className = 'message question';
        msgDiv.innerHTML = `<strong>Q:</strong> ${entry.text}`;
      } else if (entry.type === 'response') {
        msgDiv.className = 'message response';
        msgDiv.innerHTML = `<strong>A:</strong> ${entry.text}`;
      } else if (entry.type === 'system') {
        msgDiv.className = 'message system';
        msgDiv.textContent = entry.text;
      }
      
      logEl.appendChild(msgDiv);
    });
    
    // Scroll to bottom
    logEl.scrollTop = logEl.scrollHeight;
  }

  // ===== REVEAL =====

  handleRevealAvailable() {
    const inputArea = document.getElementById('input-area');
    
    inputArea.innerHTML = `
      <div class="reveal-prompt">
        <h3>🎭 Ready to Reveal?</h3>
        <p>Both players must agree to reveal identities</p>
        <button class="btn btn-primary" id="vote-reveal-yes">YES, REVEAL</button>
        <button class="btn btn-secondary" id="vote-reveal-no">NO, KEEP CHATTING</button>
      </div>
    `;
    
    document.getElementById('vote-reveal-yes').addEventListener('click', () => {
      this.socket.emit(this.EVENTS.VOTE_REVEAL, { vote: true });
    });
    
    document.getElementById('vote-reveal-no').addEventListener('click', () => {
      this.socket.emit(this.EVENTS.VOTE_REVEAL, { vote: false });
    });
  }

  handleRevealed(data) {
    this.showFreeTextChat();
    this.setTurnIndicator('IDENTITIES REVEALED');
    
    // Show revealed names
    const logEl = document.getElementById('conversation-log');
    const revealMsg = document.createElement('div');
    revealMsg.className = 'message system reveal';
    revealMsg.innerHTML = `
      <h3>🎭 Identities Revealed!</h3>
      <p>You: ${data.user1Name}</p>
      <p>Partner: ${data.user2Name}</p>
    `;
    logEl.appendChild(revealMsg);
    logEl.scrollTop = logEl.scrollHeight;
  }

  // ===== LIFECYCLE =====

  handleMatchEnded(data) {
    this.showScreen('main-menu');
    this.currentMatch = null;
    this.showNotification('Conversation ended', 'info');
  }

  handlePartnerExited() {
    this.showScreen('main-menu');
    this.currentMatch = null;
    this.showNotification('Partner left the conversation', 'info');
  }

  exitChat() {
    if (confirm('Are you sure you want to exit this conversation?')) {
      this.socket.emit(this.EVENTS.EXIT_CONVERSATION);
      this.showScreen('main-menu');
      this.currentMatch = null;
    }
  }

  // ===== QUESTION PICKER =====

  showQuestionPicker(questions, refreshesLeft) {
    const inputArea = document.getElementById('input-area');
    
    inputArea.innerHTML = `
      <div class="question-picker">
        <h3>Choose a Question</h3>
        <div class="questions-list">
          ${questions.map((q, i) => `
            <button class="question-btn" data-id="${q.id}" data-index="${i}">
              ${q.text}
            </button>
          `).join('')}
        </div>
        <button class="btn btn-small" id="refresh-questions-btn" ${refreshesLeft <= 0 ? 'disabled' : ''}>
          🔄 Refresh (${refreshesLeft} left)
        </button>
      </div>
    `;
    
    document.querySelectorAll('.question-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.socket.emit(this.EVENTS.SELECT_QUESTION, {
          questionId: btn.dataset.id
        });
      });
    });
    
    const refreshBtn = document.getElementById('refresh-questions-btn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => {
        this.socket.emit(this.EVENTS.REFRESH_QUESTIONS);
      });
    }
  }

  // ===== WORD BUILDER =====

  showWordBuilder(questionText) {
    const inputArea = document.getElementById('input-area');
    
    inputArea.innerHTML = `
      <div class="word-builder">
        <div class="question-display">
          <strong>Q:</strong> ${questionText}
        </div>
        <div class="answer-preview" id="answer-preview">
          <span class="placeholder">Type your answer...</span>
        </div>
        <div class="word-input">
          <input type="text" id="word-input" class="word-input-field" 
                 placeholder="Type a word..." autocomplete="off">
          <button class="btn btn-small" id="add-custom-word-btn">ADD</button>
        </div>
        <div id="suggestions-grid" class="suggestions-grid"></div>
        <button class="btn btn-primary" id="submit-answer-btn">SUBMIT ANSWER</button>
      </div>
    `;
    
    const input = document.getElementById('word-input');
    const addBtn = document.getElementById('add-custom-word-btn');
    const submitBtn = document.getElementById('submit-answer-btn');
    
    // Input handler
    input.addEventListener('input', (e) => {
      const prefix = e.target.value.trim().toLowerCase();
      if (prefix.length > 0) {
        this.socket.emit(this.EVENTS.GET_WORD_SUGGESTIONS, { prefix });
      } else {
        this.wordBuilder.showSuggestions([]);
      }
    });
    
    // Add custom word
    addBtn.addEventListener('click', () => {
      const word = input.value.trim();
      if (word) {
        this.wordBuilder.addWord(word, 'custom');
        input.value = '';
        input.focus();
        this.updateAnswerPreview();
      }
    });
    
    // Submit answer
    submitBtn.addEventListener('click', () => {
      const answer = this.wordBuilder.getAnswerText();
      if (answer.trim()) {
        this.socket.emit(this.EVENTS.SUBMIT_RESPONSE, { response: answer });
        this.wordBuilder.reset();
      } else {
        this.showError('Please type an answer first');
      }
    });
    
    input.focus();
  }

  updateAnswerPreview() {
    const preview = document.getElementById('answer-preview');
    if (preview) {
      preview.innerHTML = this.wordBuilder.getAnswerHTML();
    }
  }

  showWaitingState(message) {
    const inputArea = document.getElementById('input-area');
    inputArea.innerHTML = `
      <div class="waiting-state">
        <div class="loading-spinner"></div>
        <p>${message}</p>
      </div>
    `;
  }

  setTurnIndicator(text) {
    const indicator = document.getElementById('turn-indicator');
    if (indicator) {
      indicator.textContent = text;
    }
  }

  // ===== LEADERBOARD =====

  async showLeaderboard() {
    this.showScreen('leaderboard-screen');
    await this.loadLeaderboard('questions');
  }

  async loadLeaderboard(type) {
    try {
      const response = await fetch(`/api/questions/top?metric=selection_rate&limit=50`);
      const data = await response.json();
      
      const listEl = document.getElementById('questions-list');
      if (listEl && data.questions) {
        listEl.innerHTML = data.questions.map((q, i) => `
          <div class="leaderboard-item">
            <span class="rank">#${i + 1}</span>
            <span class="text">${q.text}</span>
            <span class="stat">${Math.round(q.selection_rate * 100)}%</span>
          </div>
        `).join('');
      }
    } catch (error) {
      console.error('Failed to load leaderboard:', error);
    }
  }

  switchTab(tabName) {
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.classList.remove('active');
    });
    document.querySelectorAll('.tab-content').forEach(content => {
      content.classList.remove('active');
    });
    
    const activeBtn = document.querySelector(`[data-tab="${tabName}"]`);
    if (activeBtn) activeBtn.classList.add('active');
    
    const activeContent = document.getElementById(`${tabName}-leaderboard`);
    if (activeContent) activeContent.classList.add('active');
    
    this.loadLeaderboard(tabName);
  }

  // ===== SCREEN MANAGEMENT =====

  showScreen(screenId) {
    console.log(`🎯 Switching to screen: ${screenId}`);
    
    document.querySelectorAll('.screen').forEach(screen => {
      screen.classList.remove('active');
    });
    
    const targetScreen = document.getElementById(screenId);
    if (targetScreen) {
      targetScreen.classList.add('active');
      this.currentState = screenId;
    } else {
      console.error(`Screen not found: ${screenId}`);
    }
  }
}

class WordBuilder {
  constructor() {
    this.completedWords = []; 
    this.suggestions = [];
  }

  addWord(word, type = 'dictionary') {
    if (!word) return;
    
    this.completedWords.push({
      text: word.trim(),
      type: type,
      timestamp: Date.now()
    });
  }

  showSuggestions(suggestions) {
    this.suggestions = suggestions || [];
    
    const grid = document.getElementById('suggestions-grid');
    if (!grid) return;
    
    if (this.suggestions.length === 0) {
      grid.innerHTML = ''; 
      return;
    }

    grid.innerHTML = this.suggestions.map(word => `
      <button class="suggestion-btn" data-word="${word}">
        ${word}
      </button>
    `).join('');

    grid.querySelectorAll('.suggestion-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.addWord(btn.dataset.word, 'dictionary');
        
        const input = document.getElementById('word-input');
        if (input) {
          input.value = '';
          input.focus();
        }
        
        this.suggestions = [];
        grid.innerHTML = '';
        
        const preview = document.getElementById('answer-preview');
        if (preview) {
          preview.innerHTML = this.getAnswerHTML();
        }
      });
    });
  }

  getAnswerText() {
    return this.completedWords.map(w => w.text).join(' ');
  }

  getAnswerHTML() {
    if (this.completedWords.length === 0) {
      return '<span class="placeholder">Type your answer...</span>';
    }
    
    return this.completedWords.map(w => {
      if (w.type === 'custom') {
        return `<span class="custom-word" title="Custom word">${w.text}</span>`;
      }
      return w.text;
    }).join(' ');
  }

  reset() {
    this.completedWords = [];
    this.suggestions = [];
  }

  isReasonableCustomWord(word) {
    if (word.length < 2) return false;
    if (word.length > 30) return false;
    if (!/^[a-z]+$/i.test(word)) return false;
    if (/^(.)\1+$/.test(word)) return false;
    
    const keyboards = ['asdfgh', 'qwerty', 'zxcvbn'];
    if (keyboards.some(k => word.toLowerCase().includes(k))) return false;
    
    return true;
  }
}

// ===== Initialize Application =====
const app = new TouchBlueClient();

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    app.initialize();
  });
} else {
  app.initialize();
}


window.app = app; 
