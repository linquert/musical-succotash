# TOUCHBLUE - PostgreSQL Migration & Codebase Analysis

**Status:** Migration in Progress (PostgreSQL initialized, legacy code needs updates)  
**Version:** 2.0.0-beta  
**Architecture:** Node.js + PostgreSQL + Redis + Socket.io  
**Last Updated:** February 2026

---

## Table of Contents

1. [Executive Summary](#executive-summary)
2. [System Architecture](#system-architecture)
3. [Database Migration Status](#database-migration-status)
4. [Code Structure Analysis](#code-structure-analysis)
5. [Critical Issues & Gaps](#critical-issues--gaps)
6. [Socket.io Architecture](#socketio-architecture)
7. [Migration Checklist](#migration-checklist)
8. [Recommended Changes](#recommended-changes)
9. [Testing Strategy](#testing-strategy)

---

## Executive Summary

### What is TOUCHBLUE?

TOUCHBLUE is an anonymous conversation platform where strangers are matched to have structured conversations through question-answer exchanges. The application features:

- **Anonymous Matchmaking**: Users are paired randomly with strangers
- **Structured Conversations**: Turn-based Q&A format with word-building responses
- **Reveal Mechanism**: Both users can vote to reveal identities after meaningful conversation
- **Collaborative Mini-Games**: Music playground, pixel art, and charm shop
- **Tiered System**: Free, College (verified email), and Premium users

### Current Migration State

**PostgreSQL Database:**
- ✅ Schema fully designed and initialized (`schema.sql`)
- ✅ Core repositories created (User, Question, Conversation, Word, Analytics)
- ✅ Migration scripts ready (`init-database.js`)

**Legacy Code Issues:**
- ⚠️ **Server still references old SQLite methods** (not PostgreSQL)
- ⚠️ **Session recovery has incomplete implementations**
- ⚠️ **Anonymous session handling not properly integrated**
- ⚠️ **Socket events missing handlers in multiple areas**
- ⚠️ **Playground sync logic incomplete**

---

## System Architecture

### Technology Stack

```
┌─────────────────────────────────────────────────┐
│              TOUCHBLUE STACK                    │
├─────────────────────────────────────────────────┤
│ Frontend:  Vanilla JS + Socket.io Client       │
│ Backend:   Node.js + Express                   │
│ Database:  PostgreSQL (persistent data)        │
│ Cache:     Redis (ephemeral sessions/matches)  │
│ Transport: Socket.io (WebSocket + polling)     │
│ Auth:      Google OAuth 2.0 + JWT              │
└─────────────────────────────────────────────────┘
```

### Data Flow Architecture

```
┌──────────────┐         ┌──────────────┐         ┌──────────────┐
│   Client     │◄───────►│   Socket     │◄───────►│    Redis     │
│  (Browser)   │  WS/SSE │   Handler    │  Fast   │  (Sessions)  │
└──────────────┘         └──────────────┘         └──────────────┘
                                 │
                                 ▼
                         ┌──────────────┐
                         │  PostgreSQL  │
                         │ (Analytics & │
                         │   History)   │
                         └──────────────┘
```

**Design Philosophy:**
- **Redis**: Handles real-time, ephemeral state (sessions, active matches, queues)
- **PostgreSQL**: Stores persistent data (user profiles, conversation history, analytics)
- **Socket.io**: Manages WebSocket connections with automatic fallback to polling

---

## Database Migration Status

### PostgreSQL Schema (✅ Complete)

The PostgreSQL schema includes all necessary tables for production:

#### Core Tables
- **users** - User accounts with Google OAuth integration
- **user_stats** - Aggregated engagement metrics per user
- **questions** - Question bank with categorization
- **question_engagement** - Detailed tracking of question selections
- **question_stats** - Aggregated question performance metrics
- **conversations** - Chat session records
- **conversation_turns** - Individual Q&A turns
- **conversation_logs** - Complete chat history with full-text search
- **words** - Dictionary for word builder
- **word_suggestions** - Prefix-based autocomplete cache
- **user_reports** - Moderation system
- **user_blocks** - User blocking relationships
- **analytics_events** - User behavior tracking

#### Advanced Features
- **Full-text search** on conversation logs (using PostgreSQL tsvector)
- **Materialized views** for leaderboards
- **Trigger functions** for automatic stat updates
- **Partitioning strategy** for analytics_events by date

### Redis Data Structures (✅ Active)

Redis handles ephemeral, real-time state:

```
sessions:{sessionId}          → Session object (TTL: 1 hour)
match:{matchId}                → Active match state (TTL: 30 min)
matchmaking_queue              → Sorted set of waiting users
timer:{timerId}                → Turn timers
active_connections             → Hash of socketId → sessionId
metric:{metricName}            → Daily counters
```

### Migration Gap Analysis

| Component | Status | Issue |
|-----------|--------|-------|
| **Database Service** | ❌ Broken | Uses old SQLite methods (`db.prepare()`, `db.run()`) |
| **Question Service** | ⚠️ Incomplete | Calls wrong repository methods |
| **Conversation Service** | ⚠️ Incomplete | Missing PostgreSQL integration |
| **Word Service** | ⚠️ Incomplete | Cache not properly wired |
| **Auth Service** | ✅ Good | Properly uses PostgreSQL |
| **Socket Handler** | ❌ Critical | Missing event handlers, wrong emit patterns |

---

## Code Structure Analysis

### Server Architecture

```
server/
├── index.js                     # Main server initialization ✅
├── config/
│   └── index.js                 # Environment config ✅
├── database/
│   ├── database.service.js      # ❌ BROKEN - Uses old SQLite API
│   ├── postgres.service.js      # ✅ Connection pool manager
│   └── repositories/            # ✅ All repos properly structured
│       ├── user.repository.js
│       ├── question.repository.js
│       ├── conversation.repository.js
│       ├── word.repository.js
│       └── analytics.repository.js
├── services/
│   ├── auth.service.js          # ✅ Works with PostgreSQL
│   ├── conversation.service.js  # ⚠️ Partially migrated
│   ├── question.service.js      # ⚠️ Partially migrated
│   ├── word.service.js          # ⚠️ Needs cache integration
│   ├── matchmaking.service.js   # ✅ Redis-based
│   ├── session-recovery.service.js  # ⚠️ Incomplete
│   └── redis.service.js         # ✅ Fully functional
├── sockets/
│   └── handler.js               # ❌ CRITICAL - Missing handlers
└── api/
    ├── routes.js                # ⚠️ Uses wrong DB methods
    └── auth.routes.js           # ✅ Functional
```

### Client Architecture

```
client/
├── index.html                   # ✅ Main app shell
├── js/
│   ├── app.js                   # ⚠️ Main application logic
│   ├── socket-manager.js        # ✅ Robust reconnection
│   ├── connection-status.js     # ✅ Visual feedback
│   └── playgrounds/
│       ├── manager.js           # ✅ Playground orchestration
│       ├── music.js             # ✅ Collaborative synth
│       └── draw.js              # ✅ Pixel art (with solo/sync modes)
└── css/
    └── style.css                # ✅ Retro styling
```

---

## Critical Issues & Gaps

### 1. **DATABASE SERVICE CRITICAL BUG** ❌

**File:** `server/database/database.service.js`

**Problem:** The service uses **SQLite API** instead of PostgreSQL:

```javascript
// ❌ WRONG - This is SQLite, not PostgreSQL
const stmt = this.db.prepare('SELECT * FROM users WHERE id = ?');
return stmt.get(userId);
```

**Should be:**

```javascript
// ✅ CORRECT - PostgreSQL
const result = await this.db.query('SELECT * FROM users WHERE id = $1', [userId]);
return result.rows[0];
```

**Impact:** All database calls will fail at runtime.

**Fix Required:** Completely replace `database.service.js` with PostgreSQL repository pattern (already in `repositories/`).

---

### 2. **SOCKET HANDLER MISSING EVENTS** ❌

**File:** `server/sockets/handler.js`

**Missing Handlers:**
- ❌ `create_session` - Client requests new session but server doesn't respond
- ❌ `recover_session` - Session recovery not implemented
- ❌ `playground_action` - Playground sync partially broken
- ❌ `graceful_disconnect` - Client signals reload but server doesn't handle it
- ❌ `sync_state` - Client requests state sync but no response

**Current Implementation:**
```javascript
setupEventHandlers(socket) {
    // Session management
    socket.on(SOCKET_EVENTS.CREATE_SESSION, (data) => this.handleCreateSession(socket, data));
    socket.on(SOCKET_EVENTS.RECOVER_SESSION, (data) => this.handleRecoverSession(socket, data));
    
    // ❌ BUT THESE METHODS DON'T EXIST IN THE CLASS!
}
```

**Impact:** Client gets stuck in loading screen waiting for `session_created` event.

---

### 3. **ANONYMOUS SESSION SYSTEM INCOMPLETE** ⚠️

**Current Behavior:**
- Client connects → waits for session
- Server doesn't auto-create sessions for anonymous users
- User sees infinite loading screen

**Expected Behavior:**
1. Client connects → emits `create_session`
2. Server generates pseudo-name → creates Redis session
3. Server emits `session_created` → client shows main menu

**Missing Implementation:**
- Auto-generation of creative pseudo-names
- Session creation on first connect
- Proper TTL management in Redis

---

### 4. **WORD BUILDER CACHE NOT WIRED** ⚠️

**File:** `server/services/word.service.js`

**Problem:** Cache reads from DB but doesn't use the in-memory cache properly:

```javascript
async getSuggestions(prefix) {
    // ⚠️ Always hits database, cache never used
    const suggestions = await this.db.getWordSuggestions(prefix);
    return suggestions;
}
```

**Should implement:**
```javascript
async getSuggestions(prefix) {
    // Check memory cache first
    if (this.cache.has(prefix)) {
        return this.cache.get(prefix);
    }
    
    // Hit database
    const suggestions = await this.db.getWordSuggestions(prefix);
    
    // Store in cache
    this.cache.set(prefix, suggestions);
    
    return suggestions;
}
```

---

### 5. **PLAYGROUND SYNC INCOMPLETE** ⚠️

**Files:** 
- `client/js/playgrounds/draw.js`
- `client/js/playgrounds/music.js`

**Issues:**
- Draw playground has "solo mode" but server doesn't filter messages
- Music playground sends every note but no rate limiting
- Art sharing works but loading from chat doesn't reconnect to playground properly
- Partner status indicator exists but server doesn't broadcast mode changes

**Missing Server Logic:**
```javascript
// server/sockets/handler.js
handlePlaygroundAction(socket, data) {
    const { matchId, action, payload } = data;
    const match = await this.redis.getMatch(matchId);
    
    // ❌ MISSING: Check if partner is in sync mode
    // ❌ MISSING: Rate limiting for music notes
    // ❌ MISSING: Validation of art data
    
    // Current: Blindly broadcasts everything
    this.io.to(partnerSocketId).emit('playground_action', payload);
}
```

---

### 6. **SESSION RECOVERY GAPS** ⚠️

**File:** `server/services/session-recovery.service.js`

**Implemented:**
- ✅ Cleanup job runs every 5 minutes
- ✅ Graceful disconnect tracking
- ✅ Partner notification system

**Missing:**
- ❌ Actual recovery flow when client reconnects
- ❌ State restoration from PostgreSQL for logged-in users
- ❌ Match state reconstruction from conversation_logs table
- ❌ Proper handling of "both users disconnected" scenario

**Critical Gap:**
```javascript
async recoverSession(sessionId, clientTimestamp) {
    // ✅ Checks Redis
    let session = await this.redis.getSession(sessionId);
    
    // ❌ MISSING: If Redis expired but user has userId, recreate from PostgreSQL
    // ❌ MISSING: Restore active match by querying conversation_logs
    // ❌ MISSING: Notify partner that user reconnected
}
```

---

## Socket.io Architecture

### Connection Lifecycle

```
┌─────────────┐
│   Connect   │ → Socket established
└──────┬──────┘
       │
       ▼
┌─────────────┐
│Create/Recover│ → Session management
│   Session   │
└──────┬──────┘
       │
       ▼
┌─────────────┐
│ Main Menu   │ → User chooses action
└──────┬──────┘
       │
       ├─→ Find Match → Matchmaking Queue → Match Found
       ├─→ View Leaderboard
       └─→ Sign In → OAuth Flow
```

### Real-time Event Flow

**Matchmaking:**
```
Client                  Server                  Redis
  │                       │                       │
  ├─ enter_queue ────────→│                       │
  │                       ├─ addToQueue ─────────→│
  │                       │                       │
  │←── queue_joined ──────┤                       │
  │                       │                       │
  │                   [MATCHING LOOP]             │
  │                       ├─ popFromQueue ───────→│
  │                       ├─ popFromQueue ───────→│
  │                       ├─ createMatch ────────→│
  │                       │                       │
  │←── match_found ───────┤                       │
```

**Conversation Turn:**
```
Client A                Server                  Client B
  │                       │                       │
  ├─ select_question ────→│                       │
  │                       ├─ saveToPostgres       │
  │                       ├─ updateRedisMatch     │
  │                       │                       │
  │←── wait_for_response ─┤                       │
  │                       ├─→ your_turn_response ─┤
  │                       │                       │
  │                       │←─ submit_response ────┤
  │                       ├─ saveToPostgres       │
  │                       │                       │
  │←── response_received ─┤                       │
  │                       ├─→ wait_for_question ──┤
```

### Event Catalog

**Session Events:**
- `create_session` → `session_created`
- `recover_session` → `session_restored` / `session_recovery_failed`
- `graceful_disconnect` (no response needed)
- `sync_state` → `state_synced`

**Matchmaking Events:**
- `enter_queue` → `queue_joined`
- `leave_queue` (no response)
- (server) → `match_found`

**Conversation Events:**
- `select_question` → (state update)
- `refresh_questions` → `questions_refreshed`
- `submit_response` → (state update)
- `vote_reveal` → `reveal_available` / `revealed`
- `exit_conversation` → `match_ended`

**Word Builder Events:**
- `get_word_suggestions` → `word_suggestions`

**Playground Events:**
- `playground_action` → `playground_action` (relay)
- `toggle_playground` → `toggle_playground` (relay)

**System Events:**
- `partner_reconnected` (server notification)
- `partner_disconnected` (server notification)
- `error` (server error messages)

---

## Migration Checklist

### Phase 1: Database Layer (🔴 CRITICAL)

- [ ] **Replace `database.service.js`**
  - Remove all SQLite references
  - Use repository pattern exclusively
  - Ensure all methods return Promises
  
- [ ] **Fix Repository Integration**
  - Update `question.service.js` to use `db.questions.*`
  - Update `conversation.service.js` to use `db.conversations.*`
  - Update `word.service.js` to use `db.words.*`
  
- [ ] **Test Database Connectivity**
  - Run init-database.js
  - Verify all tables created
  - Test repository methods

### Phase 2: Session Management (🔴 CRITICAL)

- [ ] **Implement Session Creation**
  - Add `handleCreateSession()` to socket handler
  - Generate creative pseudo-names
  - Create session in Redis with TTL
  - Emit `session_created` event
  
- [ ] **Implement Session Recovery**
  - Add `handleRecoverSession()` logic
  - Check Redis first, then PostgreSQL
  - Reconstruct match state from DB
  - Emit `session_restored` with full state
  
- [ ] **Add Graceful Disconnect**
  - Handle `graceful_disconnect` event
  - Mark session in Redis
  - Notify partner
  - Set recovery window (5 minutes)

### Phase 3: Socket Event Handlers (🟡 HIGH)

- [ ] **Add Missing Handlers**
  - `create_session`
  - `recover_session`
  - `graceful_disconnect`
  - `sync_state`
  
- [ ] **Fix Existing Handlers**
  - `select_question` - save to PostgreSQL
  - `submit_response` - save to PostgreSQL
  - `playground_action` - validate and filter

### Phase 4: Playground System (🟡 HIGH)

- [ ] **Server-side Filtering**
  - Respect solo mode (don't broadcast)
  - Add rate limiting for music notes
  - Validate art data size/format
  
- [ ] **Mode Synchronization**
  - Broadcast mode changes to partner
  - Update partner status indicator
  - Handle "both in solo" scenario

### Phase 5: Word Builder (🟢 MEDIUM)

- [ ] **Implement Caching**
  - Add in-memory LRU cache
  - Cache DB results
  - Warmup common prefixes on startup
  
- [ ] **Custom Word Validation**
  - Implement `isReasonableCustomWord()` checks
  - Add server-side validation
  - Return errors for invalid words

### Phase 6: Analytics Integration (🟢 LOW)

- [ ] **Wire Analytics Events**
  - Track `session_start`
  - Track `match_found`
  - Track `conversation_completed`
  - Track `reveal_accepted`
  
- [ ] **Question Analytics**
  - Track selections via `question_engagement`
  - Update `question_stats` via triggers
  - Implement selection rate calculations

---

## Recommended Changes

### 1. **Refactor Database Service**

**Create:** `server/database/integrated.service.js`

```javascript
class IntegratedDatabaseService {
  constructor(postgresConfig) {
    this.postgres = new PostgresService(postgresConfig);
    
    // Repositories
    this.users = new UserRepository(this.postgres);
    this.questions = new QuestionRepository(this.postgres);
    this.conversations = new ConversationRepository(this.postgres);
    this.words = new WordRepository(this.postgres);
    this.analytics = new AnalyticsRepository(this.postgres);
  }
  
  async connect() {
    await this.postgres.connect();
  }
  
  async query(text, params) {
    return await this.postgres.query(text, params);
  }
  
  async transaction(callback) {
    return await this.postgres.transaction(callback);
  }
  
  async close() {
    await this.postgres.close();
  }
  
  // Convenience methods
  async getUserById(userId) {
    return await this.users.findById(userId);
  }
  
  async createConversation(data) {
    return await this.conversations.create(data);
  }
  
  async getWordSuggestions(prefix) {
    return await this.words.getSuggestions(prefix);
  }
  
  // ... etc
}
```

### 2. **Complete Socket Handler**

**File:** `server/sockets/handler.js`

```javascript
async handleCreateSession(socket, data = {}) {
  try {
    const pseudoName = data.pseudoName || this.generatePseudoName();
    const userId = data.userId || null;
    
    // Get user tier if logged in
    let tier = 'FREE';
    if (userId) {
      const user = await this.db.getUserById(userId);
      if (user) {
        tier = user.tier;
        socket.userId = userId;
      }
    }
    
    // Create session in Redis
    const sessionId = `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const session = {
      sessionId,
      socketId: socket.id,
      pseudoName,
      userId,
      tier,
      connectedAt: Date.now(),
      lastActivity: Date.now()
    };
    
    await this.redis.createSession(sessionId, session);
    socket.sessionId = sessionId;
    
    // Track analytics
    await this.db.analytics.trackEvent({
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
      tier
    });
    
    console.log(`✅ Session created: ${sessionId} (${pseudoName})`);
  } catch (error) {
    console.error('Create session error:', error);
    socket.emit('error', { message: 'Failed to create session' });
  }
}

generatePseudoName() {
  const adjectives = [
    'Crystal', 'Neon', 'Cosmic', 'Shadow', 'Velvet', 'Thunder',
    'Mystic', 'Silver', 'Golden', 'Azure', 'Crimson', 'Emerald'
  ];
  const nouns = [
    'Phoenix', 'Dragon', 'Wolf', 'Tiger', 'Eagle', 'Falcon',
    'Panther', 'Lion', 'Bear', 'Fox', 'Raven', 'Hawk'
  ];
  const number = Math.floor(Math.random() * 100);
  
  const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
  const noun = nouns[Math.floor(Math.random() * nouns.length)];
  
  return `${adj}${noun}${number}`;
}
```

### 3. **Implement Full Session Recovery**

```javascript
async handleRecoverSession(socket, data) {
  try {
    const { sessionId, timestamp } = data;
    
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
          pseudoName: user.pseudo_name,
          userId: user.id,
          tier: user.tier,
          connectedAt: Date.now(),
          lastActivity: Date.now()
        };
        
        // Save to Redis
        await this.redis.createSession(sessionId, session);
      }
    }
    
    if (!session) {
      socket.emit('session_recovery_failed');
      return;
    }
    
    // Update socket binding
    socket.sessionId = sessionId;
    socket.userId = session.userId;
    await this.redis.updateSession(sessionId, { 
      socketId: socket.id,
      lastActivity: Date.now()
    });
    
    // Check for active match
    let activeMatch = null;
    if (session.currentMatchId) {
      activeMatch = await this.redis.getMatch(session.currentMatchId);
      
      // If match not in Redis, try to restore from PostgreSQL
      if (!activeMatch && session.userId) {
        const conversations = await this.db.conversations.getUserConversations(
          session.userId,
          { limit: 1, status: 'active' }
        );
        
        if (conversations.length > 0) {
          const conv = conversations[0];
          const logs = await this.db.conversations.getLogs(conv.id);
          
          // Reconstruct match state
          activeMatch = {
            matchId: conv.id,
            users: [
              { sessionId: null, userId: conv.user1Id, pseudoName: conv.user1Pseudo },
              { sessionId: null, userId: conv.user2Id, pseudoName: conv.user2Pseudo }
            ],
            conversationLog: logs.map(log => ({
              type: log.entryType,
              userIndex: log.userIndex,
              text: log.content,
              timestamp: log.createdAt
            })),
            state: conv.revealed ? 'revealed' : 'active',
            turnCount: conv.turnCount
          };
          
          // Save to Redis
          await this.redis.createMatch(conv.id, activeMatch);
        }
      }
    }
    
    // Emit restoration
    socket.emit('session_restored', {
      session,
      activeMatch
    });
    
    // Notify partner if in a match
    if (activeMatch) {
      const userIndex = activeMatch.users.findIndex(u => u.userId === session.userId);
      const partnerIndex = (userIndex + 1) % 2;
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
    
    console.log(`✅ Session recovered: ${sessionId}`);
  } catch (error) {
    console.error('Session recovery error:', error);
    socket.emit('session_recovery_failed');
  }
}
```

### 4. **Add Playground Filtering**

```javascript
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
    
    // Handle mode changes
    if (type === 'draw_mode_update') {
      // Store user's mode preference
      if (!match.playgroundModes) match.playgroundModes = {};
      match.playgroundModes[`user${userIndex}_draw`] = payload.isSync;
      await this.redis.saveMatch(match);
      
      // Broadcast to partner
      const partnerSocketId = await this.redis.getSocketId(partnerSessionId);
      if (partnerSocketId) {
        this.io.to(partnerSocketId).emit('playground_action', { type, data: payload });
      }
      return;
    }
    
    // For drawing actions, check if sender is in sync mode
    if (type.startsWith('draw_')) {
      const senderMode = match.playgroundModes?.[`user${userIndex}_draw`];
      if (senderMode === false) {
        // User is in solo mode, don't broadcast
        return;
      }
    }
    
    // Rate limiting for music (max 100 notes per second)
    if (type === 'music_note') {
      const rateLimitKey = `music_rate_${socket.sessionId}`;
      const count = await this.redis.client.incr(rateLimitKey);
      await this.redis.client.expire(rateLimitKey, 1);
      
      if (count > 100) {
        socket.emit('error', { message: 'Too many notes, slow down!' });
        return;
      }
    }
    
    // Validate art data size
    if (type === 'share_art') {
      const artSize = JSON.stringify(payload).length;
      if (artSize > 50000) { // 50KB limit
        socket.emit('error', { message: 'Art data too large' });
        return;
      }
      
      // Save to conversation log
      await this.db.conversations.addLog({
        conversationId: match.matchId,
        entryType: 'art',
        userIndex: userIndex,
        turnNumber: match.turnCount,
        data: payload
      });
    }
    
    // Broadcast to partner
    const partnerSocketId = await this.redis.getSocketId(partnerSessionId);
    if (partnerSocketId) {
      this.io.to(partnerSocketId).emit('playground_action', { type, data: payload });
    }
  } catch (error) {
    console.error('Playground action error:', error);
  }
}
```

---

## Testing Strategy

### Unit Tests Needed

**Database Layer:**
```javascript
describe('IntegratedDatabaseService', () => {
  test('getUserById returns user object', async () => {
    const user = await db.getUserById('test-user-id');
    expect(user).toHaveProperty('pseudo_name');
    expect(user).toHaveProperty('tier');
  });
  
  test('createConversation stores in PostgreSQL', async () => {
    const conv = await db.createConversation({
      user1Id: 'user1',
      user2Id: 'user2',
      user1Pseudo: 'TestUser1',
      user2Pseudo: 'TestUser2'
    });
    expect(conv).toHaveProperty('id');
  });
});
```

**Session Management:**
```javascript
describe('Session Creation', () => {
  test('creates anonymous session', async () => {
    const socket = createMockSocket();
    await handler.handleCreateSession(socket, {});
    
    expect(socket.emit).toHaveBeenCalledWith('session_created', expect.objectContaining({
      sessionId: expect.any(String),
      pseudoName: expect.any(String),
      tier: 'FREE'
    }));
  });
  
  test('recovers session from Redis', async () => {
    const sessionId = 'test-session-123';
    await redis.createSession(sessionId, { pseudoName: 'TestUser' });
    
    const socket = createMockSocket();
    await handler.handleRecoverSession(socket, { sessionId });
    
    expect(socket.emit).toHaveBeenCalledWith('session_restored', expect.objectContaining({
      session: expect.objectContaining({ sessionId })
    }));
  });
});
```

### Integration Tests

**End-to-End Flow:**
```javascript
describe('Complete Conversation Flow', () => {
  test('two users can have a conversation', async () => {
    // Create two clients
    const client1 = io('http://localhost:3000');
    const client2 = io('http://localhost:3000');
    
    // Both create sessions
    await Promise.all([
      waitForEvent(client1, 'session_created'),
      waitForEvent(client2, 'session_created')
    ]);
    
    // Both enter queue
    client1.emit('enter_queue');
    client2.emit('enter_queue');
    
    // Wait for match
    const [match1, match2] = await Promise.all([
      waitForEvent(client1, 'match_found'),
      waitForEvent(client2, 'match_found')
    ]);
    
    expect(match1.matchId).toBe(match2.matchId);
    
    // Complete a turn
    client1.emit('select_question', { questionId: 'q1' });
    await waitForEvent(client2, 'your_turn_response');
    
    client2.emit('submit_response', { text: 'My answer' });
    await waitForEvent(client1, 'response_received');
    
    // Verify saved to database
    const conv = await db.conversations.findById(match1.matchId);
    expect(conv.turnCount).toBe(1);
  });
});
```

### Load Testing

**Concurrent Connections:**
```javascript
describe('Load Test', () => {
  test('handles 1000 concurrent users', async () => {
    const clients = [];
    
    for (let i = 0; i < 1000; i++) {
      const client = io('http://localhost:3000');
      clients.push(client);
      await waitForEvent(client, 'session_created');
    }
    
    // All enter queue
    clients.forEach(c => c.emit('enter_queue'));
    
    // Wait for all to match (500 pairs)
    const matches = await Promise.all(
      clients.map(c => waitForEvent(c, 'match_found'))
    );
    
    expect(matches.length).toBe(1000);
    expect(new Set(matches.map(m => m.matchId)).size).toBe(500);
  });
});
```

---

## Conclusion

The TOUCHBLUE codebase has a **solid foundation** with a well-designed PostgreSQL schema and modern Socket.io architecture, but requires **critical fixes** to the database layer and socket handler before it can function properly.

**Priority Order:**
1. **Fix database.service.js** (without this, nothing works)
2. **Implement session creation/recovery** (users can't connect)
3. **Complete socket event handlers** (features won't work)
4. **Add playground filtering** (prevents abuse)
5. **Implement analytics tracking** (for insights)

**Estimated Development Time:**
- Phase 1-2 (Critical): 2-3 days
- Phase 3-4 (High): 3-4 days
- Phase 5-6 (Medium/Low): 2-3 days
- Testing: 2-3 days

**Total:** ~10-14 days for full migration completion

---

**Next Steps:**
1. Run `npm install` to install dependencies
2. Run `node scripts/init-database.js` to initialize PostgreSQL
3. Fix `database.service.js` to use repository pattern
4. Implement missing socket handlers
5. Test session creation flow
6. Proceed with remaining phases