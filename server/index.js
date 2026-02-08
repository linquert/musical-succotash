/**
 * TOUCHBLUE Server (PostgreSQL Version)
 * Main server initialization with complete service integration
 */
const express = require('express');
const { createServer } = require('http');
const { Server } = require('socket.io');
const path = require('path');
const cors = require('cors');
require('dotenv').config();

// Services
const DatabaseService = require('./database/database.service');
const RedisService = require('./services/redis.service');
const ConversationService = require('./services/conversation.service');
const QuestionService = require('./services/question.service');
const WordService = require('./services/word.service');
const MatchmakingService = require('./services/matchmaking.service');
const SessionRecoveryService = require('./services/session-recovery.service');
const AuthService = require('./services/auth.service');

// Handlers
const SocketHandler = require('./sockets/handler');

// Routes
const apiRoutes = require('./api/routes');
const authRoutes = require('./api/auth.routes');

// Passport
const passport = require('passport');

class TouchBlueServer {
  constructor() {
    this.app = express();
    this.server = createServer(this.app);
    this.io = new Server(this.server, {
      cors: {
        origin: process.env.CORS_ORIGIN || '*',
        methods: ['GET', 'POST']
      },
      pingTimeout: 60000,
      pingInterval: 25000
    });
    this.port = parseInt(process.env.PORT) || 3000;
    this.services = {};
  }

  async initialize() {
    console.log('🚀 Initializing TOUCHBLUE Server...\n');
    
    await this.initializeServices();
    this.setupMiddleware();
    this.setupRoutes();
    this.setupSocketIO();
    
    console.log('\n✅ Server initialized');
  }

  async initializeServices() {
    console.log('🔧 Initializing services...');
    
    // PostgreSQL Database
    this.services.db = new DatabaseService({
      host: process.env.POSTGRES_HOST || 'localhost',
      port: parseInt(process.env.POSTGRES_PORT) || 5432,
      database: process.env.POSTGRES_DB || 'touchblue',
      user: process.env.POSTGRES_USER || 'touchblue_user',
      password: process.env.POSTGRES_PASSWORD,
      max: parseInt(process.env.POSTGRES_POOL_MAX) || 20
    });
    
    await this.services.db.connect();
    console.log('  ✓ PostgreSQL connected');
    
    // Redis (Session & Match storage)
    this.services.redis = new RedisService({
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT) || 6379,
      password: process.env.REDIS_PASSWORD || undefined
    });
    
    await this.services.redis.connect();
    console.log('  ✓ Redis connected');
    
    // Question Service
    this.services.question = new QuestionService(this.services.db);
    console.log('  ✓ Question service ready');
    
    // Word Service
    this.services.word = new WordService(this.services.db);
    
    // Warmup cache
    try {
      await this.services.word.warmupCache();
    } catch (error) {
      console.log('  ⚠️  Word cache warmup skipped (dictionary not built yet)');
    }
    
    console.log('  ✓ Word service ready');
    
    // Conversation Service
    this.services.conversation = new ConversationService(
      this.services.redis,
      this.services.db,
      this.services.question
    );
    console.log('  ✓ Conversation service ready');
    
    // Matchmaking Service (needs io for notifications)
// Matchmaking Service (needs io for notifications)
    this.services.matchmaking = new MatchmakingService(
      this.services.redis,
      this.services.conversation,
      this.services.question, // <--- ADD THIS LINE (Inject QuestionService)
      this.io
    );    
        this.services.matchmaking.startMatchingLoop();
    
    console.log('  ✓ Matchmaking service ready');

    // Session Recovery Service
    this.services.sessionRecovery = new SessionRecoveryService(
      this.services.redis,
      this.services.db
    );
    
    this.services.sessionRecovery.startCleanupJob();
    console.log('  ✓ Session recovery ready');
    
    // Auth Service
    const authConfig = {
      session: {
        secret: process.env.SESSION_SECRET || 'dev-secret-change-in-production'
      },
      oauth: {
        google: {
          clientId: process.env.GOOGLE_CLIENT_ID,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          callbackURL: process.env.GOOGLE_CALLBACK_URL || 'http://localhost:3000/api/auth/google/callback'
        }
      }
    };
    
this.services.authService = new AuthService(this.services.db, authConfig); 
    console.log('  ✓ Auth service ready');
  }

  setupMiddleware() {
    console.log('🔧 Setting up middleware...');
    
    // CORS
    this.app.use(cors({
      origin: process.env.CORS_ORIGIN || '*',
      credentials: true
    }));
    
    // Body parsing
    this.app.use(express.json({ limit: '10mb' }));
    this.app.use(express.urlencoded({ extended: true, limit: '10mb' }));
    
    // Passport
    this.app.use(passport.initialize());
    
    // Static files
    this.app.use(express.static(path.join(__dirname, '../client')));
    this.app.use('/shared', express.static(path.join(__dirname, '../shared')));
    
    console.log('  ✓ Middleware configured');
  }

  setupRoutes() {
    console.log('🔧 Setting up routes...');
    
    // API routes
    this.app.use('/api', apiRoutes(this.services));
    
    // Auth routes
    this.app.use('/api/auth', authRoutes(this.services));
    
    // Health check
    this.app.get('/health', async (req, res) => {
      const dbHealth = await this.services.db.healthCheck();
      const redisHealth = await this.services.redis.healthCheck();
      
      res.json({
        status: 'ok',
        timestamp: new Date().toISOString(),
        database: dbHealth,
        redis: redisHealth,
        services: {
          conversation: 'ready',
          question: 'ready',
          word: 'ready',
          matchmaking: 'ready',
          sessionRecovery: 'ready'
        }
      });
    });
    
    // Catch-all for SPA
    this.app.get('*', (req, res) => {
      res.sendFile(path.join(__dirname, '../client/index.html'));
    });
    
    console.log('  ✓ Routes configured');
  }

  setupSocketIO() {
    console.log('🔧 Setting up Socket.IO...');
    
    const socketHandler = new SocketHandler(this.io, this.services);
    
    this.io.on('connection', (socket) => {
      socketHandler.handleConnection(socket);
    });
    
    console.log('  ✓ Socket.IO configured');
  }

  async start() {
    this.server.listen(this.port, () => {
      console.log('\n🎮 TOUCHBLUE Server Running');
      console.log(`📍 Port: ${this.port}`);
      console.log(`🌐 URL: http://localhost:${this.port}`);
      console.log(`🗄️  Database: PostgreSQL (${this.services.db.getStats().total} connections)`);
      console.log(`💾 Cache: Redis`);
      console.log('\n✨ Ready for connections!\n');
    });
  }

  async shutdown() {
    console.log('\n🛑 Shutting down server...');
    
    // Stop matchmaking
    if (this.services.matchmaking) {
      this.services.matchmaking.stopMatchingLoop();
    }
    
    // Stop session recovery
    if (this.services.sessionRecovery) {
      this.services.sessionRecovery.stopCleanupJob();
    }
    
    // Close database connections
    if (this.services.db) {
      await this.services.db.close();
    }
    
    if (this.services.redis) {
      await this.services.redis.disconnect();
    }
    
    // Close server
    this.server.close(() => {
      console.log('✅ Server shut down gracefully');
      process.exit(0);
    });
    
    // Force shutdown after 10 seconds
    setTimeout(() => {
      console.error('⚠️  Forced shutdown');
      process.exit(1);
    }, 10000);
  }
}

// Create and start server
const server = new TouchBlueServer();

server.initialize()
  .then(() => server.start())
  .catch((error) => {
    console.error('❌ Server initialization failed:', error);
    process.exit(1);
  });

// Graceful shutdown
process.on('SIGTERM', () => server.shutdown());
process.on('SIGINT', () => server.shutdown());

module.exports = TouchBlueServer;