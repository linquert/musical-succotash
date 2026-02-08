/**
 * Configuration Service
 * Manages environment-specific settings
 */

require('dotenv').config();
const path = require('path');
const result = require('dotenv').config({ path: path.join(__dirname, '../../.env') });
if (result.error) {
  console.error("❌ DOTENV ERROR:", result.error.message);
} else {
  console.log("✅ DOTENV LOADED FROM:", path.join(__dirname, '../../.env'));
}

console.log('DEBUG: process.env.GOOGLE_CLIENT_ID =', process.env.GOOGLE_CLIENT_ID);

const config = {
  // Environment
  env: process.env.NODE_ENV || 'development',
  
  // Server
  server: {
    port: parseInt(process.env.PORT) || 3000,
    host: process.env.HOST || 'localhost'
  },
  
  // Database
  database: {
    path: process.env.DB_PATH || './data/touchblue.db'
  },
  
  // Redis
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT) || 6379,
    password: process.env.REDIS_PASSWORD || undefined,
    tls: process.env.REDIS_TLS === 'true' ? {} : undefined
  },
  
  // Session
  session: {
    secret: process.env.SESSION_SECRET || 'dev-secret-change-in-production',
    ttl: parseInt(process.env.SESSION_TTL) || 3600
  },
  
  // Matching
  matching: {
    ttl: parseInt(process.env.MATCH_TTL) || 1800,
    queueInterval: parseInt(process.env.QUEUE_INTERVAL) || 1000
  },
  
  // Rate Limits
  rateLimit: {
    api: parseInt(process.env.API_RATE_LIMIT) || 100,
    socket: parseInt(process.env.SOCKET_RATE_LIMIT) || 30,
    wordSuggestions: parseInt(process.env.WORD_SUGGESTIONS_RATE_LIMIT) || 20
  },
  
  // Features
  features: {
    googleAuth: process.env.ENABLE_GOOGLE_AUTH === 'true',
    emailAuth: process.env.ENABLE_EMAIL_AUTH === 'true',
    premium: process.env.ENABLE_PREMIUM === 'true'
  },
  
  // OAuth
  oauth: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      callbackURL: process.env.GOOGLE_CALLBACK_URL || 'http://localhost:3000/api/auth/google/callback'
    }
  },
  
  // CORS
  cors: {
    origin: process.env.CORS_ORIGIN || '*'
  },
  
  // Logging
  logging: {
    level: process.env.LOG_LEVEL || 'info'
  },
  
  // Helper flags
  isDevelopment: process.env.NODE_ENV === 'development',
  isProduction: process.env.NODE_ENV === 'production'
};

// Validation for production
// Validation for production
if (config.isProduction) {
  const required = [
    'SESSION_SECRET',
    'CORS_ORIGIN',
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'GOOGLE_CALLBACK_URL'
  ];
  
  const missing = required.filter(key => !process.env[key]);
  
  if (missing.length > 0) {
    console.error(`❌ PRODUCTION ERROR: Missing env vars: ${missing.join(', ')}`);
    process.exit(1);
  }
}
  

console.log('DEBUG: Env Client ID:', process.env.GOOGLE_CLIENT_ID);
module.exports = config;