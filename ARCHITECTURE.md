# TOUCHBLUE Architecture Documentation

## Table of Contents
1. [System Overview](#system-overview)
2. [Service Layer Architecture](#service-layer-architecture)
3. [Data Flow](#data-flow)
4. [State Management](#state-management)
5. [Future ML/RL Integration](#future-mlrl-integration)

---

## System Overview

### Design Philosophy

TOUCHBLUE is built with **clean abstraction layers** and **modular services** to enable easy replacement of algorithms as the product evolves. The current implementation uses simple, deterministic algorithms, but the architecture is designed to seamlessly integrate advanced ML/RL features in the future.

### Core Principles

1. **Separation of Concerns**: Each service has a single, well-defined responsibility
2. **Dependency Injection**: Services receive their dependencies, making them testable and swappable
3. **Interface Contracts**: Clear APIs between layers prevent tight coupling
4. **Future-Ready**: Placeholder methods and comments mark future ML integration points

---

## Service Layer Architecture

### DatabaseService (`database.service.js`)

**Responsibility**: All persistent data operations

**Interface**:
```javascript
class DatabaseService {
  // Users
  createUser(id, email, pseudoName, tier)
  getUserById(userId)
  updateUserTier(userId, tier)
  
  // Questions
  createQuestion(id, text, category, isPremium, createdBy)
  getQuestionsByCategory(category, limit)
  incrementQuestionUsage(questionId)
  getTopQuestions(limit)
  
  // Words
  insertWord(word, frequencyRank)
  insertWordSuggestions(prefix, suggestions)
  getWordSuggestions(prefix)
  
  // Conversations
  createConversation(id, user1Id, user2Id)
  addConversationTurn(conversationId, turnNumber, ...)
  markConversationRevealed(conversationId)
  
  // Stats
  getOrCreateUserStats(userId)
  incrementUserStats(userId, field)
  getMatchCountToday(userId)
}
```

**Design Notes**:
- Uses better-sqlite3 for synchronous API (simpler code)
- Prepared statements for performance
- Indexed columns for fast queries
- Schema designed to collect ML training data

---

### RedisService (`redis.service.js`)

**Responsibility**: Ephemeral state and real-time data

**Interface**:
```javascript
class RedisService {
  // Sessions (TTL: 1 hour)
  createSession(sessionId, data)
  getSession(sessionId)
  updateSession(sessionId, updates)
  deleteSession(sessionId)
  
  // Matchmaking queue
  addToQueue(sessionId)
  removeFromQueue(sessionId)
  getQueueSize()
  popFromQueue()
  
  // Active matches (TTL: 30 minutes)
  createMatch(matchId, matchData)
  getMatch(matchId)
  updateMatch(matchId, updates)
  deleteMatch(matchId)
  
  // Metrics
  incrementMetric(metricName)
  getMetric(metricName, date)
}
```

**Design Notes**:
- All data has TTL (automatic cleanup)
- Uses Redis sorted sets for queue (timestamp-ordered)
- JSON serialization for complex objects
- Metrics tracking for analytics

---

### MatchmakingService (`matchmaking.service.js`)

**Responsibility**: Finding compatible conversation partners

**Current Implementation**: Simple FIFO queue

**Future Implementation**: ML-based matching

**Interface**:
```javascript
class MatchmakingService {
  startMatchmaking(intervalMs)
  stopMatchmaking()
  
  addToQueue(sessionId, preferences)
  removeFromQueue(sessionId)
  
  // CURRENT: Simple FIFO
  processQueue()
  
  // FUTURE: Smart matching
  // intelligentMatching(waitingUsers)
  // calculateCompatibility(user1, user2)
  // applyCollaborativeFiltering(user)
  // useRLPolicy(context)
}
```

**ML Integration Points**:

```javascript
// FUTURE: Replace processQueue() with:
async intelligentMatching(waitingUsers) {
  // 1. Extract user features
  const userFeatures = await this.extractFeatures(waitingUsers);
  
  // 2. Calculate pairwise compatibility scores
  const scores = await this.compatibilityModel.predict(userFeatures);
  
  // 3. Apply collaborative filtering
  const cfAdjusted = this.applyCollaborativeFiltering(scores);
  
  // 4. Use RL policy to select optimal matches
  const matches = await this.rlPolicy.selectMatches(cfAdjusted);
  
  // 5. Create matches
  return matches;
}

// Feature extraction
async extractFeatures(user) {
  const stats = await this.db.getOrCreateUserStats(user.userId);
  
  return {
    // Engagement history
    avgConversationLength: stats.longest_conversation,
    revealRate: stats.total_reveals / stats.total_conversations,
    
    // Question preferences (collaborative filtering)
    questionCategories: await this.getUserQuestionPreferences(user.userId),
    
    // Time patterns
    activeHours: await this.getUserActiveHours(user.userId),
    
    // Quality signals
    conversationQuality: await this.getAvgConversationQuality(user.userId)
  };
}
```

---

### QuestionService (`question.service.js`)

**Responsibility**: Question selection and recommendation

**Current Implementation**: Category-based progression

**Future Implementation**: Personalized ML recommendations

**Interface**:
```javascript
class QuestionService {
  // CURRENT
  recommendQuestions(turnCount, categoryHistory, limit)
  selectQuestion(questionId)
  getQuestionLeaderboard(limit)
  
  // FUTURE
  // getPersonalizedQuestions(userId, context)
  // calculateQuestionEffectiveness(questionId)
  // adjustQuestionDifficulty(conversationContext)
}
```

**ML Integration Points**:

```javascript
// FUTURE: Personalized recommendations
async getPersonalizedQuestions(userId, context) {
  // 1. Get user's question history and preferences
  const userHistory = await this.getUserQuestionHistory(userId);
  
  // 2. Collaborative filtering: find similar users
  const similarUsers = await this.findSimilarUsers(userId);
  
  // 3. Get questions that worked well for similar users
  const collaborativeQuestions = await this.getQuestionsFromSimilarUsers(similarUsers);
  
  // 4. Context-aware filtering (turn count, conversation depth)
  const contextFiltered = this.filterByContext(collaborativeQuestions, context);
  
  // 5. Rank by predicted engagement
  const ranked = await this.engagementModel.rank(contextFiltered, userId);
  
  return ranked.slice(0, 4);
}

// Question effectiveness scoring
async calculateQuestionEffectiveness(questionId) {
  // Get all conversations where this question was used
  const conversations = await this.db.getConversationsWithQuestion(questionId);
  
  const metrics = {
    avgTurnsAfter: 0,
    revealRate: 0,
    responseDepth: 0,
    conversationQuality: 0
  };
  
  conversations.forEach(conv => {
    metrics.avgTurnsAfter += conv.turnsAfterQuestion;
    metrics.revealRate += conv.revealed ? 1 : 0;
    // ... calculate other metrics
  });
  
  return {
    questionId,
    effectiveness: this.calculateCompositeScore(metrics),
    metrics
  };
}
```

---

### WordService (`word.service.js`)

**Responsibility**: Word suggestion for progressive typing

**Current Implementation**: Dictionary lookup (NO LLM)

**Future Implementation**: Optional LLM enhancement

**Interface**:
```javascript
class WordService {
  // Dictionary-based (CURRENT - KEEP THIS)
  getSuggestions(prefix)
  buildDictionary(words)
  warmupCache()
  
  // Optional LLM fallback (FUTURE)
  // getCreativeSuggestions(context, prefix)
}
```

**Design Rationale**:

The dictionary-based approach is **intentionally simple** and should remain the primary method:

**Advantages**:
- ⚡ <1ms latency
- 💰 Zero cost
- 🎯 Deterministic
- 📦 No external dependencies
- 🔒 Always works offline

**When to Use LLM** (optional future feature):
```javascript
// Only for creative/premium users who want context-aware suggestions
async getCreativeSuggestions(context, prefix) {
  // Fall back to dictionary first
  const dictionarySuggestions = this.getSuggestions(prefix);
  
  // If user is premium and wants creative mode
  if (userWantsCreative) {
    // Use LLM for context-aware suggestions
    const creativeSuggestions = await this.llm.suggest({
      prefix,
      context: conversationHistory,
      tone: 'casual'
    });
    
    // Blend dictionary and creative suggestions
    return [...dictionarySuggestions.slice(0, 3), ...creativeSuggestions.slice(0, 3)];
  }
  
  return dictionarySuggestions;
}
```

---

### ConversationService (`conversation.service.js`)

**Responsibility**: Turn management and conversation flow

**Current Implementation**: State machine for turn phases

**Future Implementation**: Quality scoring and optimization

**Interface**:
```javascript
class ConversationService {
  // Turn management
  completeQuestionTurn(matchId, userIndex, questionId)
  completeResponseTurn(matchId, userIndex, responseText)
  
  // Reveal system
  voteReveal(matchId, userIndex, vote)
  
  // Post-reveal
  sendFreeTextMessage(matchId, userIndex, text)
  
  // Lifecycle
  endConversation(matchId, reason)
  
  // Timers
  startTurnTimer(matchId, timeoutMs)
  handleTurnTimeout(matchId)
}
```

**State Machine**:

```
[QUESTION] → (select question) → [RESPONSE]
           ↗                              ↓
[QUESTION] ← (submit response)    [RESPONSE]
    ↓
(after N turns)
    ↓
[REVEAL_PROMPT] → (both vote yes) → [REVEALED]
                ↘ (anyone votes no) → [QUESTION]
```

---

## Data Flow

### Complete Turn Flow

```
1. User clicks question
   ↓
2. Client emits 'select_question'
   ↓
3. SocketHandler receives event
   ↓
4. ConversationService.completeQuestionTurn()
   ↓
5. Update match state in Redis
   ↓
6. Log turn in SQLite
   ↓
7. Increment question usage count
   ↓
8. Emit events to both users
   ↓
9. Client updates UI
```

### Matchmaking Flow

```
1. User clicks "Find Match"
   ↓
2. Client emits 'find_match'
   ↓
3. SocketHandler calls MatchmakingService.addToQueue()
   ↓
4. Session added to Redis sorted set
   ↓
5. Matchmaking loop (runs every 1s):
   a. Check queue size >= 2
   b. Pop two sessions
   c. Create match in Redis
   d. Create conversation in SQLite
   e. Increment daily match counters
   ↓
6. Emit 'match_found' to both users
   ↓
7. Client shows chat interface
```

---

## State Management

### Session State (Redis)

```javascript
{
  sessionId: "uuid",
  socketId: "socket-id",
  pseudoName: "CrystalPhoenix42",
  tier: "FREE",
  userId: null, // or user ID if logged in
  currentMatchId: null, // or match ID if in conversation
  connectedAt: 1234567890
}
```

**TTL**: 1 hour (auto-cleanup)

### Match State (Redis)

```javascript
{
  matchId: "uuid",
  users: [
    { sessionId, userId, pseudoName, tier },
    { sessionId, userId, pseudoName, tier }
  ],
  state: "active", // "searching" | "active" | "reveal_voting" | "revealed" | "ended"
  currentTurn: 0, // User index (0 or 1)
  currentPhase: "question", // "question" | "response" | "reveal_prompt" | "revealed"
  turnCount: 3,
  conversationLog: [
    { turn: 0, type: "question", userIndex: 0, questionId, text, timestamp },
    { turn: 1, type: "response", userIndex: 1, text, timestamp },
    // ...
  ],
  revealVotes: [false, false],
  revealTurnThreshold: 6,
  refreshCount: { 0: 1, 1: 0 },
  createdAt: 1234567890,
  timedOut: false
}
```

**TTL**: 30 minutes (auto-cleanup)

---

## Future ML/RL Integration

### Data Collection Strategy

The current database schema is **already collecting** the data needed for ML:

**User Engagement**:
```sql
SELECT 
  u.id,
  s.total_conversations,
  s.total_reveals,
  s.longest_conversation,
  s.total_questions_asked,
  s.total_responses_sent
FROM users u
JOIN user_stats s ON u.id = s.user_id;
```

**Question Effectiveness**:
```sql
SELECT 
  q.id,
  q.text,
  q.category,
  q.usage_count,
  COUNT(DISTINCT c.id) as conversations_used,
  AVG(c.turn_count) as avg_conversation_length,
  SUM(CASE WHEN c.revealed = 1 THEN 1 ELSE 0 END) as reveal_count
FROM questions q
LEFT JOIN conversation_turns ct ON q.id = ct.question_id
LEFT JOIN conversations c ON ct.conversation_id = c.id
GROUP BY q.id;
```

**Conversation Quality**:
```sql
SELECT 
  c.id,
  c.turn_count,
  c.revealed,
  (julianday(c.ended_at) - julianday(c.started_at)) * 86400 as duration_seconds,
  COUNT(ct.id) as total_turns
FROM conversations c
LEFT JOIN conversation_turns ct ON c.id = ct.conversation_id
WHERE c.ended_at IS NOT NULL
GROUP BY c.id;
```

### ML Model Integration Points

#### 1. User Embeddings

```javascript
// Add to MatchmakingService
async generateUserEmbedding(userId) {
  const features = {
    // Engagement metrics
    conversationRate: stats.total_conversations / daysSinceJoin,
    revealRate: stats.total_reveals / stats.total_conversations,
    avgTurns: stats.longest_conversation / stats.total_conversations,
    
    // Question preferences (TF-IDF or embeddings)
    questionCategoryPreferences: await this.getQuestionPreferences(userId),
    
    // Temporal patterns
    preferredTimeSlots: await this.getActiveHours(userId),
    
    // Quality signals
    avgResponseLength: await this.getAvgResponseLength(userId),
    conversationCompletionRate: await this.getCompletionRate(userId)
  };
  
  // Use simple embedding model (or train custom)
  return this.embeddingModel.encode(features);
}
```

#### 2. Collaborative Filtering

```javascript
// Add to QuestionService
async findSimilarUsers(userId) {
  // Get user's question history
  const userQuestions = await this.getUserQuestionHistory(userId);
  
  // Build user-question matrix
  const matrix = await this.buildUserQuestionMatrix();
  
  // Compute cosine similarity
  const similarities = this.computeCosineSimilarity(userId, matrix);
  
  // Return top K similar users
  return similarities.slice(0, 10);
}
```

#### 3. Reinforcement Learning

```javascript
// Add to MatchmakingService
async rlBasedMatching(waitingUsers) {
  // State: current queue state + user features
  const state = {
    queueSize: waitingUsers.length,
    userFeatures: await Promise.all(
      waitingUsers.map(u => this.generateUserEmbedding(u.userId))
    ),
    timeOfDay: new Date().getHours(),
    dayOfWeek: new Date().getDay()
  };
  
  // Action: which pairs to match
  const action = await this.rlPolicy.selectAction(state);
  
  // Create matches based on policy
  const matches = this.createMatchesFromAction(action, waitingUsers);
  
  // Later: collect reward signal
  // Reward = conversation quality metrics
  // Update policy with (state, action, reward)
  
  return matches;
}

// Reward signal (call after conversation ends)
async updateRLPolicy(matchId, conversationOutcome) {
  const reward = this.calculateReward(conversationOutcome);
  // reward = f(turnCount, revealed, duration, userSatisfaction)
  
  await this.rlPolicy.update(state, action, reward);
}
```

### Training Data Export

```javascript
// Add utility script: scripts/export-training-data.js
async function exportTrainingData() {
  const db = new DatabaseService(dbPath);
  
  // Export user features
  const users = db.db.prepare(`
    SELECT u.*, s.* 
    FROM users u 
    JOIN user_stats s ON u.id = s.user_id
  `).all();
  
  // Export conversations with outcomes
  const conversations = db.db.prepare(`
    SELECT c.*, 
      GROUP_CONCAT(ct.question_id) as questions_used,
      GROUP_CONCAT(ct.response_text) as responses
    FROM conversations c
    LEFT JOIN conversation_turns ct ON c.id = ct.conversation_id
    GROUP BY c.id
  `).all();
  
  // Export question effectiveness
  const questions = db.getTopQuestions(1000);
  
  // Save as JSON for ML pipeline
  fs.writeFileSync('training-data.json', JSON.stringify({
    users,
    conversations,
    questions,
    exportedAt: Date.now()
  }));
}
```

---

## Summary

The TOUCHBLUE architecture is designed for **gradual enhancement**:

1. **Now**: Simple, deterministic algorithms
2. **Phase 1**: Add basic analytics and A/B testing
3. **Phase 2**: Introduce collaborative filtering
4. **Phase 3**: ML-based question recommendations
5. **Phase 4**: RL-optimized matchmaking

Each service has clear **insertion points** for advanced features, and the current implementation is already **collecting the data** needed for ML training.

The modular design ensures you can **swap algorithms** without touching other parts of the system.
