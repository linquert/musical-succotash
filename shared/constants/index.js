/**
 * Shared Constants
 * Used by both client and server
 */

// Socket.io event names
const SOCKET_EVENTS = {
  // Connection
  CONNECT: 'connect',
  DISCONNECT: 'disconnect',
  ERROR: 'error',
  
  // Session management
  CREATE_SESSION: 'create_session',
  SESSION_CREATED: 'session_created',
  RECOVER_SESSION: 'recover_session',
  SESSION_RESTORED: 'session_restored',
  SESSION_RECOVERY_FAILED: 'session_recovery_failed',
  GRACEFUL_DISCONNECT: 'graceful_disconnect',
  SYNC_STATE: 'sync_state',
  STATE_SYNCED: 'state_synced',
  
  // Matchmaking
  ENTER_QUEUE: 'enter_queue',
  LEAVE_QUEUE: 'leave_queue',
  QUEUE_JOINED: 'queue_joined',
  MATCH_FOUND: 'match_found',
  MATCH_UPDATE: 'match_update',
  
  // Conversation
  SELECT_QUESTION: 'select_question',
  REFRESH_QUESTIONS: 'refresh_questions',
  QUESTIONS_REFRESHED: 'questions_refreshed',
  SUBMIT_RESPONSE: 'submit_response',
  VOTE_REVEAL: 'vote_reveal',
  RATE_CONVERSATION: 'rate_conversation',
  RATING_SAVED: 'rating_saved',
  EXIT_CONVERSATION: 'exit_conversation',
  
  // Word builder
  GET_WORD_SUGGESTIONS: 'get_word_suggestions',
  WORD_SUGGESTIONS: 'word_suggestions',
  
  // Playground
  PLAYGROUND_ACTION: 'playground_action',
  TOGGLE_PLAYGROUND: 'toggle_playground',
  MUSIC_NOTE: 'music_note',
  DRAW_PIXEL: 'draw_pixel',
  SHARE_ART: 'share_art',
  
  // Partner events
  PARTNER_RECONNECTED: 'partner_reconnected',
  PARTNER_DISCONNECTED: 'partner_disconnected',
  PARTNER_EXITED: 'partner_exited'
};

// Match states
const MATCH_STATES = {
  WAITING: 'waiting',
  ACTIVE: 'active',
  REVEALED: 'revealed',
  COMPLETED: 'completed',
  ABANDONED: 'abandoned'
};

// Turn phases
const TURN_PHASES = {
  QUESTION: 'question',
  RESPONSE: 'response',
  REVEAL_PROMPT: 'reveal_prompt',
  REVEALED: 'revealed'
};

// Tier definitions
const TIERS = {
  FREE: {
    name: 'Free',
    features: {
      dailyMatches: 3,
      premiumQuestions: false,
      customQuestions: false,
      conversationHistory: 7, // days
      analytics: false
    }
  },
  COLLEGE: {
    name: 'College',
    features: {
      dailyMatches: 10,
      premiumQuestions: true,
      customQuestions: true,
      conversationHistory: 30, // days
      analytics: true
    }
  },
  PREMIUM: {
    name: 'Premium',
    features: {
      dailyMatches: -1, // unlimited
      premiumQuestions: true,
      customQuestions: true,
      conversationHistory: -1, // unlimited
      analytics: true,
      priorityMatching: true
    }
  }
};

// Limits and constraints
const LIMITS = {
  MIN_TURNS_FOR_REVEAL: 3,
  MAX_TURNS_FOR_REVEAL: 15,
  MAX_RESPONSE_LENGTH: 500,
  MAX_CUSTOM_WORD_LENGTH: 30,
  MIN_WORD_LENGTH: 2,
  MAX_QUESTION_LENGTH: 200,
  MAX_ART_DATA_SIZE: 50000, // 50KB
  WORD_SUGGESTIONS_LIMIT: 10,
  QUESTIONS_PER_TURN: 3,
  MUSIC_RATE_LIMIT: 100 // notes per second
};

// Timeouts (in milliseconds)
const TIMEOUTS = {
  SESSION_TTL_SECONDS: 3600, // 1 hour
  MATCH_TTL_SECONDS: 1800, // 30 minutes
  TURN_TIMEOUT_MS: 120000, // 2 minutes
  GRACEFUL_DISCONNECT_WINDOW_MS: 30000, // 30 seconds to reconnect
  SESSION_CLEANUP_INTERVAL_MS: 300000, // 5 minutes
  SOCKET_PING_TIMEOUT_MS: 60000,
  SOCKET_PING_INTERVAL_MS: 25000
};

// Question categories
const QUESTION_CATEGORIES = {
  ICEBREAKER: 'icebreaker',
  DEEP: 'deep',
  FUN: 'fun',
  PHILOSOPHICAL: 'philosophical',
  PERSONAL: 'personal',
  CREATIVE: 'creative',
  RAPID_FIRE: 'rapid_fire'
};

// Analytics event types
const ANALYTICS_EVENTS = {
  SESSION_START: 'session_start',
  SESSION_END: 'session_end',
  ENTER_QUEUE: 'enter_queue',
  MATCH_FOUND: 'match_found',
  CONVERSATION_STARTED: 'conversation_started',
  CONVERSATION_ENDED: 'conversation_ended',
  QUESTION_SELECTED: 'question_selected',
  RESPONSE_SUBMITTED: 'response_submitted',
  REVEALED: 'revealed',
  CONVERSATION_RATED: 'conversation_rated',
  SOCKET_CONNECT: 'socket_connect',
  SOCKET_DISCONNECT: 'socket_disconnect'
};

// Export for CommonJS (Node.js)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SOCKET_EVENTS,
    MATCH_STATES,
    TURN_PHASES,
    TIERS,
    LIMITS,
    TIMEOUTS,
    QUESTION_CATEGORIES,
    ANALYTICS_EVENTS
  };
}

// Export for ES6 modules (browser)
if (typeof window !== 'undefined') {
  window.TOUCHBLUE_CONSTANTS = {
    SOCKET_EVENTS,
    MATCH_STATES,
    TURN_PHASES,
    TIERS,
    LIMITS,
    TIMEOUTS,
    QUESTION_CATEGORIES,
    ANALYTICS_EVENTS
  };
}