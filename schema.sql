-- TOUCHBLUE PostgreSQL Schema
-- Complete database schema for production app

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================================
-- USERS & AUTHENTICATION
-- ============================================================================

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    google_id VARCHAR(255) UNIQUE,
    email VARCHAR(255) UNIQUE,
    pseudo_name VARCHAR(50) NOT NULL,
    tier VARCHAR(20) DEFAULT 'FREE' CHECK (tier IN ('FREE', 'PAID', 'PREMIUM')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_login_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    is_active BOOLEAN DEFAULT TRUE,
    metadata JSONB DEFAULT '{}'::JSONB
);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_google_id ON users(google_id);
CREATE INDEX idx_users_tier ON users(tier);
CREATE INDEX idx_users_last_login ON users(last_login_at DESC);

-- ============================================================================
-- USER STATISTICS & ENGAGEMENT
-- ============================================================================

CREATE TABLE user_stats (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    total_conversations INTEGER DEFAULT 0,
    total_reveals INTEGER DEFAULT 0,
    total_questions_asked INTEGER DEFAULT 0,
    total_responses_given INTEGER DEFAULT 0,
    longest_conversation INTEGER DEFAULT 0,
    average_conversation_length REAL DEFAULT 0,
    favorite_question_categories TEXT[] DEFAULT ARRAY[]::TEXT[],
    total_time_spent_seconds INTEGER DEFAULT 0,
    last_active_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================================================
-- QUESTIONS DATABASE
-- ============================================================================

CREATE TABLE questions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    text TEXT NOT NULL,
    category VARCHAR(50) DEFAULT 'general',
    tier_restriction VARCHAR(20) DEFAULT 'FREE' CHECK (tier_restriction IN ('FREE', 'PAID', 'PREMIUM')),
    turn_number INTEGER,
    difficulty_level INTEGER DEFAULT 1 CHECK (difficulty_level BETWEEN 1 AND 5),
    tags TEXT[] DEFAULT ARRAY[]::TEXT[],
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    is_active BOOLEAN DEFAULT TRUE,
    metadata JSONB DEFAULT '{}'::JSONB
);

CREATE INDEX idx_questions_category ON questions(category);
CREATE INDEX idx_questions_tier ON questions(tier_restriction);
CREATE INDEX idx_questions_turn ON questions(turn_number);
CREATE INDEX idx_questions_active ON questions(is_active) WHERE is_active = TRUE;
CREATE INDEX idx_questions_tags ON questions USING GIN(tags);

-- ============================================================================
-- QUESTION ENGAGEMENT METRICS
-- ============================================================================

CREATE TABLE question_engagement (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    question_id UUID REFERENCES questions(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    conversation_id UUID, -- Will reference conversations(id)
    
    -- Selection context
    selected_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    turn_number INTEGER,
    pool_size INTEGER, -- How many questions were in the pool when selected
    pool_questions UUID[], -- Other questions in the pool
    selection_rank INTEGER, -- Which option was this (1st, 2nd, 3rd)
    
    -- Engagement metrics
    time_to_select_ms INTEGER, -- How long user took to select
    was_answered BOOLEAN DEFAULT FALSE,
    response_length INTEGER,
    response_time_seconds INTEGER,
    
    -- Quality metrics
    led_to_reveal BOOLEAN DEFAULT FALSE,
    conversation_rating INTEGER CHECK (conversation_rating BETWEEN 1 AND 5),
    
    metadata JSONB DEFAULT '{}'::JSONB
);

CREATE INDEX idx_qe_question ON question_engagement(question_id);
CREATE INDEX idx_qe_user ON question_engagement(user_id);
CREATE INDEX idx_qe_conversation ON question_engagement(conversation_id);
CREATE INDEX idx_qe_selected_at ON question_engagement(selected_at DESC);

-- ============================================================================
-- QUESTION STATISTICS (Aggregated)
-- ============================================================================

CREATE TABLE question_stats (
    question_id UUID PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
    
    -- Selection metrics
    times_shown INTEGER DEFAULT 0,
    times_selected INTEGER DEFAULT 0,
    selection_rate REAL DEFAULT 0, -- selected / shown
    
    -- Quality metrics
    average_response_length REAL DEFAULT 0,
    average_response_time REAL DEFAULT 0,
    times_led_to_reveal INTEGER DEFAULT 0,
    reveal_rate REAL DEFAULT 0, -- led_to_reveal / times_selected
    
    -- Ratings
    average_rating REAL DEFAULT 0,
    total_ratings INTEGER DEFAULT 0,
    
    -- Last used
    last_shown_at TIMESTAMP WITH TIME ZONE,
    last_selected_at TIMESTAMP WITH TIME ZONE,
    
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- ============================================================================
-- CONVERSATIONS
-- ============================================================================

CREATE TABLE conversations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    
    -- Participants
    user1_id UUID REFERENCES users(id) ON DELETE SET NULL,
    user2_id UUID REFERENCES users(id) ON DELETE SET NULL,
    user1_pseudo VARCHAR(50),
    user2_pseudo VARCHAR(50),
    
    -- Status
    status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'completed', 'abandoned')),
    revealed BOOLEAN DEFAULT FALSE,
    
    -- Timing
    started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    ended_at TIMESTAMP WITH TIME ZONE,
    duration_seconds INTEGER,
    
    -- Metrics
    turn_count INTEGER DEFAULT 0,
    total_messages INTEGER DEFAULT 0,
    
    -- Quality
    user1_rating INTEGER CHECK (user1_rating BETWEEN 1 AND 5),
    user2_rating INTEGER CHECK (user2_rating BETWEEN 1 AND 5),
    average_rating REAL,
    
    -- Data
    metadata JSONB DEFAULT '{}'::JSONB
);

CREATE INDEX idx_conv_user1 ON conversations(user1_id);
CREATE INDEX idx_conv_user2 ON conversations(user2_id);
CREATE INDEX idx_conv_status ON conversations(status);
CREATE INDEX idx_conv_revealed ON conversations(revealed);
CREATE INDEX idx_conv_started ON conversations(started_at DESC);

-- ============================================================================
-- CONVERSATION TURNS
-- ============================================================================

CREATE TABLE conversation_turns (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    conversation_id UUID REFERENCES conversations(id) ON DELETE CASCADE,
    
    -- Turn info
    turn_number INTEGER NOT NULL,
    turn_type VARCHAR(20) CHECK (turn_type IN ('question', 'response', 'art', 'reveal')),
    user_index INTEGER CHECK (user_index IN (0, 1)),
    
    -- Content
    question_id UUID REFERENCES questions(id) ON DELETE SET NULL,
    question_text TEXT,
    response_text TEXT,
    art_data JSONB,
    
    -- Timing
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    response_time_seconds INTEGER,
    
    -- Metadata
    metadata JSONB DEFAULT '{}'::JSONB
);

CREATE INDEX idx_ct_conversation ON conversation_turns(conversation_id, turn_number);
CREATE INDEX idx_ct_question ON conversation_turns(question_id);
CREATE INDEX idx_ct_created ON conversation_turns(created_at DESC);

-- ============================================================================
-- CONVERSATION LOGS (Complete chat history)
-- ============================================================================

CREATE TABLE conversation_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    conversation_id UUID REFERENCES conversations(id) ON DELETE CASCADE,
    
    -- Entry info
    entry_type VARCHAR(20) CHECK (entry_type IN ('question', 'response', 'art', 'system')),
    user_index INTEGER CHECK (user_index IN (0, 1)),
    turn_number INTEGER,
    
    -- Content
    content TEXT,
    data JSONB DEFAULT '{}'::JSONB, -- For art, system messages, etc.
    
    -- Timing
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    
    -- Searchable
    search_vector tsvector
);

CREATE INDEX idx_cl_conversation ON conversation_logs(conversation_id, created_at);
CREATE INDEX idx_cl_type ON conversation_logs(entry_type);
CREATE INDEX idx_cl_search ON conversation_logs USING GIN(search_vector);

-- Auto-update search vector
CREATE OR REPLACE FUNCTION conversation_logs_search_update() RETURNS trigger AS $$
BEGIN
    NEW.search_vector := to_tsvector('english', COALESCE(NEW.content, ''));
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER conversation_logs_search_trigger
BEFORE INSERT OR UPDATE ON conversation_logs
FOR EACH ROW EXECUTE FUNCTION conversation_logs_search_update();

-- ============================================================================
-- WORD DICTIONARY
-- ============================================================================

CREATE TABLE words (
    id SERIAL PRIMARY KEY,
    word VARCHAR(30) NOT NULL UNIQUE,
    frequency_rank INTEGER,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_words_word ON words(word);
CREATE INDEX idx_words_rank ON words(frequency_rank);

-- ============================================================================
-- WORD SUGGESTIONS (Prefix lookup)
-- ============================================================================

CREATE TABLE word_suggestions (
    id SERIAL PRIMARY KEY,
    prefix VARCHAR(10) NOT NULL,
    suggestions TEXT[] NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE UNIQUE INDEX idx_ws_prefix ON word_suggestions(prefix);

-- ============================================================================
-- USER REPORTS (Moderation)
-- ============================================================================

CREATE TABLE user_reports (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    reporter_id UUID REFERENCES users(id) ON DELETE SET NULL,
    reported_id UUID REFERENCES users(id) ON DELETE CASCADE,
    conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
    
    reason VARCHAR(50) NOT NULL,
    description TEXT,
    
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'resolved', 'dismissed')),
    
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    reviewed_at TIMESTAMP WITH TIME ZONE,
    reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    
    metadata JSONB DEFAULT '{}'::JSONB
);

CREATE INDEX idx_ur_reported ON user_reports(reported_id);
CREATE INDEX idx_ur_status ON user_reports(status);
CREATE INDEX idx_ur_created ON user_reports(created_at DESC);

-- ============================================================================
-- USER BLOCKS
-- ============================================================================

CREATE TABLE user_blocks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    blocker_id UUID REFERENCES users(id) ON DELETE CASCADE,
    blocked_id UUID REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    
    UNIQUE(blocker_id, blocked_id)
);

CREATE INDEX idx_ub_blocker ON user_blocks(blocker_id);
CREATE INDEX idx_ub_blocked ON user_blocks(blocked_id);

-- ============================================================================
-- ANALYTICS EVENTS (User behavior tracking)
-- ============================================================================

CREATE TABLE analytics_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    session_id VARCHAR(255),
    
    event_type VARCHAR(50) NOT NULL,
    event_category VARCHAR(50),
    event_data JSONB DEFAULT '{}'::JSONB,
    
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    
    -- Partition by date for performance
    partition_date DATE DEFAULT CURRENT_DATE
);

CREATE INDEX idx_ae_user ON analytics_events(user_id, created_at DESC);
CREATE INDEX idx_ae_type ON analytics_events(event_type, created_at DESC);
CREATE INDEX idx_ae_session ON analytics_events(session_id);
CREATE INDEX idx_ae_partition ON analytics_events(partition_date);

-- ============================================================================
-- VIEWS FOR COMMON QUERIES
-- ============================================================================

-- Top questions by selection rate
CREATE VIEW top_questions_by_selection AS
SELECT 
    q.id,
    q.text,
    q.category,
    qs.times_shown,
    qs.times_selected,
    qs.selection_rate,
    qs.reveal_rate,
    qs.average_rating
FROM questions q
JOIN question_stats qs ON q.id = qs.question_id
WHERE q.is_active = TRUE
ORDER BY qs.selection_rate DESC;

-- User leaderboard
CREATE VIEW user_leaderboard AS
SELECT 
    u.id,
    u.pseudo_name,
    u.tier,
    us.total_conversations,
    us.total_reveals,
    us.longest_conversation,
    us.average_conversation_length
FROM users u
JOIN user_stats us ON u.id = us.user_id
WHERE u.is_active = TRUE
ORDER BY us.total_conversations DESC;

-- Active conversations
CREATE VIEW active_conversations AS
SELECT 
    c.id,
    c.user1_pseudo,
    c.user2_pseudo,
    c.turn_count,
    c.started_at,
    EXTRACT(EPOCH FROM (NOW() - c.started_at))::INTEGER as duration_seconds
FROM conversations c
WHERE c.status = 'active';

-- ============================================================================
-- FUNCTIONS FOR COMMON OPERATIONS
-- ============================================================================

-- Update user stats after conversation
CREATE OR REPLACE FUNCTION update_user_stats_after_conversation() RETURNS TRIGGER AS $$
BEGIN
    -- Update user1 stats
    IF NEW.user1_id IS NOT NULL THEN
        UPDATE user_stats
        SET 
            total_conversations = total_conversations + 1,
            total_reveals = total_reveals + (CASE WHEN NEW.revealed THEN 1 ELSE 0 END),
            longest_conversation = GREATEST(longest_conversation, NEW.turn_count),
            average_conversation_length = (
                (average_conversation_length * total_conversations + NEW.turn_count) / 
                (total_conversations + 1)
            ),
            updated_at = NOW()
        WHERE user_id = NEW.user1_id;
    END IF;
    
    -- Update user2 stats
    IF NEW.user2_id IS NOT NULL THEN
        UPDATE user_stats
        SET 
            total_conversations = total_conversations + 1,
            total_reveals = total_reveals + (CASE WHEN NEW.revealed THEN 1 ELSE 0 END),
            longest_conversation = GREATEST(longest_conversation, NEW.turn_count),
            average_conversation_length = (
                (average_conversation_length * total_conversations + NEW.turn_count) / 
                (total_conversations + 1)
            ),
            updated_at = NOW()
        WHERE user_id = NEW.user2_id;
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_user_stats
AFTER UPDATE OF status ON conversations
FOR EACH ROW
WHEN (NEW.status = 'completed' AND OLD.status != 'completed')
EXECUTE FUNCTION update_user_stats_after_conversation();

-- Update question stats
CREATE OR REPLACE FUNCTION update_question_stats() RETURNS TRIGGER AS $$
BEGIN
    -- Update times_shown
    UPDATE question_stats
    SET 
        times_shown = times_shown + 1,
        last_shown_at = NEW.selected_at,
        updated_at = NOW()
    WHERE question_id = NEW.question_id;
    
    -- Update times_selected if question was actually selected
    IF NEW.was_answered THEN
        UPDATE question_stats
        SET 
            times_selected = times_selected + 1,
            selection_rate = (times_selected + 1)::REAL / NULLIF(times_shown, 0),
            last_selected_at = NEW.selected_at,
            updated_at = NOW()
        WHERE question_id = NEW.question_id;
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_question_stats_trigger
AFTER INSERT ON question_engagement
FOR EACH ROW EXECUTE FUNCTION update_question_stats();

-- ============================================================================
-- INITIAL DATA SETUP
-- ============================================================================

-- Create function to initialize question_stats for all questions
CREATE OR REPLACE FUNCTION initialize_question_stats() RETURNS void AS $$
BEGIN
    INSERT INTO question_stats (question_id)
    SELECT id FROM questions
    ON CONFLICT (question_id) DO NOTHING;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- COMMENTS FOR DOCUMENTATION
-- ============================================================================

COMMENT ON TABLE users IS 'User accounts and authentication';
COMMENT ON TABLE user_stats IS 'Aggregated user engagement statistics';
COMMENT ON TABLE questions IS 'Question bank for conversations';
COMMENT ON TABLE question_engagement IS 'Detailed question selection and usage tracking';
COMMENT ON TABLE question_stats IS 'Aggregated question performance metrics';
COMMENT ON TABLE conversations IS 'Chat session records';
COMMENT ON TABLE conversation_turns IS 'Individual turns within conversations';
COMMENT ON TABLE conversation_logs IS 'Complete chat history with full-text search';
COMMENT ON TABLE words IS 'Word dictionary for word builder';
COMMENT ON TABLE word_suggestions IS 'Prefix-based word suggestions lookup';
COMMENT ON TABLE analytics_events IS 'User behavior and interaction tracking';

-- ============================================================================
-- GRANTS (Adjust based on your user setup)
-- ============================================================================

-- Grant permissions to application user
-- GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO touchblue_user;
-- GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO touchblue_user;
-- GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO touchblue_user;
