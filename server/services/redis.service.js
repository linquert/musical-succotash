/**
 * REFINED Redis Service for Ephemeral State Management
 * Fixes: connection handling, error recovery, proper key expiration
 */
const redis = require('redis');
const { TIMEOUTS } = require('../../shared/constants');

class RedisService {
  constructor(config = {}) {
    this.config = {
      host: config.host || 'localhost',
      port: config.port || 6379,
      password: config.password || undefined,
      retryStrategy: config.retryStrategy || this.defaultRetryStrategy.bind(this)
    };
    
    this.client = null;
    this.connected = false;
    this.reconnecting = false;
  }

  /**
   * Default retry strategy for Redis connection
   */
  defaultRetryStrategy(times) {
    const delay = Math.min(times * 50, 2000);
    console.log(`  🔄 Redis retry attempt ${times} (delay: ${delay}ms)`);
    return delay;
  }

  async connect() {
    if (this.connected) {
      console.log('  ⚠️ Redis already connected');
      return;
    }

    try {
      this.client = redis.createClient({
        socket: {
          host: this.config.host,
          port: this.config.port,
          reconnectStrategy: this.config.retryStrategy
        },
        password: this.config.password
      });
      
      this.client.on('error', (err) => {
        console.error('Redis Client Error:', err.message);
        this.connected = false;
      });
      
      this.client.on('connect', () => {
        console.log('  🔄 Redis connecting...');
      });
      
      this.client.on('ready', () => {
        console.log('  ✓ Redis ready');
        this.connected = true;
        this.reconnecting = false;
      });
      
      this.client.on('reconnecting', () => {
        console.log('  🔄 Redis reconnecting...');
        this.connected = false;
        this.reconnecting = true;
      });
      
      this.client.on('end', () => {
        console.log('  ⚠️ Redis connection ended');
        this.connected = false;
      });
      
      await this.client.connect();
      this.connected = true;
      
      console.log('  ✓ Redis connected');
      
    } catch (error) {
      console.error('Failed to connect to Redis:', error.message);
      this.connected = false;
      throw error;
    }
  }

  async disconnect() {
    if (this.connected && this.client) {
      try {
        await this.client.quit();
        this.connected = false;
        console.log('  ✓ Redis disconnected');
      } catch (error) {
        console.error('Error disconnecting from Redis:', error);
        // Force disconnect
        if (this.client) {
          await this.client.disconnect();
        }
        this.connected = false;
      }
    }
  }

  async ping() {
    if (!this.connected || !this.client) return false;
    
    try {
      const result = await this.client.ping();
      return result === 'PONG';
    } catch (error) {
      console.error('Redis ping error:', error);
      return false;
    }
  }

  /**
   * Ensure client is connected before operation
   */
  ensureConnected() {
    if (!this.connected || !this.client) {
      throw new Error('Redis not connected');
    }
  }

  // ===== SESSION MANAGEMENT =====

  async createSession(sessionId, data) {
    this.ensureConnected();
    
    const key = `session:${sessionId}`;
    const ttl = TIMEOUTS.SESSION_TTL_SECONDS || 3600;
    
    try {
      await this.client.setEx(
        key,
        ttl,
        JSON.stringify(data)
      );
      return data;
    } catch (error) {
      console.error('Error creating session:', error);
      throw error;
    }
  }

  async getSession(sessionId) {
    this.ensureConnected();
    
    const key = `session:${sessionId}`;
    
    try {
      const data = await this.client.get(key);
      return data ? JSON.parse(data) : null;
    } catch (error) {
      console.error('Error getting session:', error);
      return null;
    }
  }

  async updateSession(sessionId, updates) {
    this.ensureConnected();
    
    try {
      const session = await this.getSession(sessionId);
      if (!session) return null;
      
      const updated = { ...session, ...updates };
      await this.createSession(sessionId, updated);
      return updated;
    } catch (error) {
      console.error('Error updating session:', error);
      return null;
    }
  }

  async deleteSession(sessionId) {
    this.ensureConnected();
    
    const key = `session:${sessionId}`;
    
    try {
      await this.client.del(key);
    } catch (error) {
      console.error('Error deleting session:', error);
    }
  }

  // ===== MATCHMAKING QUEUE =====

  async addToQueue(sessionId) {
    this.ensureConnected();
    
    const timestamp = Date.now();
    
    try {
      await this.client.zAdd('matchmaking_queue', {
        score: timestamp,
        value: sessionId
      });
    } catch (error) {
      console.error('Error adding to queue:', error);
      throw error;
    }
  }

  async removeFromQueue(sessionId) {
    this.ensureConnected();
    
    try {
      await this.client.zRem('matchmaking_queue', sessionId);
    } catch (error) {
      console.error('Error removing from queue:', error);
    }
  }

  async getQueueSize() {
    this.ensureConnected();
    
    try {
      return await this.client.zCard('matchmaking_queue');
    } catch (error) {
      console.error('Error getting queue size:', error);
      return 0;
    }
  }

  async popFromQueue() {
    this.ensureConnected();
    
    try {
      const members = await this.client.zRange('matchmaking_queue', 0, 0);
      
      if (members.length > 0) {
        await this.client.zRem('matchmaking_queue', members[0]);
        return members[0];
      }
      
      return null;
    } catch (error) {
      console.error('Error popping from queue:', error);
      return null;
    }
  }

  async getQueueMembers() {
    this.ensureConnected();
    
    try {
      return await this.client.zRange('matchmaking_queue', 0, -1);
    } catch (error) {
      console.error('Error getting queue members:', error);
      return [];
    }
  }

  // ===== MATCH MANAGEMENT =====

  async createMatch(matchId, matchData) {
    this.ensureConnected();
    
    const key = `match:${matchId}`;
    const ttl = TIMEOUTS.MATCH_TTL_SECONDS || 1800;
    
    try {
      await this.client.setEx(
        key,
        ttl,
        JSON.stringify(matchData)
      );
      return matchData;
    } catch (error) {
      console.error('Error creating match:', error);
      throw error;
    }
  }

  async getMatch(matchId) {
    this.ensureConnected();
    
    const key = `match:${matchId}`;
    
    try {
      const data = await this.client.get(key);
      return data ? JSON.parse(data) : null;
    } catch (error) {
      console.error('Error getting match:', error);
      return null;
    }
  }

  async updateMatch(matchId, updates) {
    this.ensureConnected();
    
    try {
      const match = await this.getMatch(matchId);
      
      if (!match) {
        // Create new match if it doesn't exist
        return await this.createMatch(matchId, updates);
      }
      
      const updated = { ...match, ...updates };
      await this.createMatch(matchId, updated);
      return updated;
    } catch (error) {
      console.error('Error updating match:', error);
      return null;
    }
  }

  async deleteMatch(matchId) {
    this.ensureConnected();
    
    const key = `match:${matchId}`;
    
    try {
      await this.client.del(key);
    } catch (error) {
      console.error('Error deleting match:', error);
    }
  }

  async saveMatch(match) {
    return await this.updateMatch(match.matchId, match);
  }

  async addToMatchLog(matchId, entry) {
    this.ensureConnected();
    
    try {
      const match = await this.getMatch(matchId);
      if (!match) return null;
      
      match.conversationLog = match.conversationLog || [];
      match.conversationLog.push(entry);
      match.lastActivity = Date.now();
      
      await this.createMatch(matchId, match);
      return match;
    } catch (error) {
      console.error('Error adding to match log:', error);
      return null;
    }
  }

  // ===== TIMER MANAGEMENT =====

  async setTimer(timerId, timeoutMs) {
    this.ensureConnected();
    
    const key = `timer:${timerId}`;
    const ttl = Math.ceil(timeoutMs / 1000);
    
    try {
      await this.client.setEx(key, ttl, 'active');
    } catch (error) {
      console.error('Error setting timer:', error);
    }
  }

  async getTimer(timerId) {
    this.ensureConnected();
    
    const key = `timer:${timerId}`;
    
    try {
      return await this.client.get(key);
    } catch (error) {
      console.error('Error getting timer:', error);
      return null;
    }
  }

  async deleteTimer(timerId) {
    this.ensureConnected();
    
    const key = `timer:${timerId}`;
    
    try {
      await this.client.del(key);
    } catch (error) {
      console.error('Error deleting timer:', error);
    }
  }

  // ===== ACTIVE CONNECTIONS TRACKING =====

  async addActiveConnection(socketId, sessionId) {
    this.ensureConnected();
    
    const key = 'active_connections';
    
    try {
      await this.client.hSet(key, socketId, sessionId);
    } catch (error) {
      console.error('Error adding active connection:', error);
    }
  }

  async removeActiveConnection(socketId) {
    this.ensureConnected();
    
    const key = 'active_connections';
    
    try {
      await this.client.hDel(key, socketId);
    } catch (error) {
      console.error('Error removing active connection:', error);
    }
  }

  async getActiveConnectionCount() {
    this.ensureConnected();
    
    const key = 'active_connections';
    
    try {
      return await this.client.hLen(key);
    } catch (error) {
      console.error('Error getting connection count:', error);
      return 0;
    }
  }

  async getActiveConnections() {
    this.ensureConnected();
    
    const key = 'active_connections';
    
    try {
      return await this.client.hGetAll(key);
    } catch (error) {
      console.error('Error getting active connections:', error);
      return {};
    }
  }

  async getSocketId(sessionId) {
    try {
      const session = await this.getSession(sessionId);
      return session?.socketId || null;
    } catch (error) {
      console.error('Error getting socket ID:', error);
      return null;
    }
  }

  // ===== STATS AND METRICS =====

  async incrementMetric(metricName) {
    this.ensureConnected();
    
    const key = `metric:${metricName}`;
    const today = new Date().toISOString().split('T')[0];
    
    try {
      await this.client.hIncrBy(key, today, 1);
    } catch (error) {
      console.error('Error incrementing metric:', error);
    }
  }

  async getMetric(metricName, date) {
    this.ensureConnected();
    
    const key = `metric:${metricName}`;
    const dateStr = date || new Date().toISOString().split('T')[0];
    
    try {
      const value = await this.client.hGet(key, dateStr);
      return parseInt(value || '0', 10);
    } catch (error) {
      console.error('Error getting metric:', error);
      return 0;
    }
  }

  async getAllMetrics(metricName) {
    this.ensureConnected();
    
    const key = `metric:${metricName}`;
    
    try {
      return await this.client.hGetAll(key);
    } catch (error) {
      console.error('Error getting all metrics:', error);
      return {};
    }
  }

  // ===== UTILITY METHODS =====

  async exists(key) {
    this.ensureConnected();
    
    try {
      return await this.client.exists(key);
    } catch (error) {
      console.error('Error checking existence:', error);
      return 0;
    }
  }

  async del(key) {
    this.ensureConnected();
    
    try {
      return await this.client.del(key);
    } catch (error) {
      console.error('Error deleting key:', error);
      return 0;
    }
  }

  async expire(key, seconds) {
    this.ensureConnected();
    
    try {
      return await this.client.expire(key, seconds);
    } catch (error) {
      console.error('Error setting expiration:', error);
      return false;
    }
  }

  async ttl(key) {
    this.ensureConnected();
    
    try {
      return await this.client.ttl(key);
    } catch (error) {
      console.error('Error getting TTL:', error);
      return -1;
    }
  }

  async keys(pattern) {
    this.ensureConnected();
    
    try {
      return await this.client.keys(pattern);
    } catch (error) {
      console.error('Error getting keys:', error);
      return [];
    }
  }

  async flushAll() {
    this.ensureConnected();
    
    try {
      return await this.client.flushAll();
    } catch (error) {
      console.error('Error flushing all:', error);
      return 'ERROR';
    }
  }

  // ===== HEALTH CHECK =====

  async healthCheck() {
    try {
      if (!this.connected) {
        return {
          connected: false,
          error: 'Not connected'
        };
      }

      const pong = await this.ping();
      const connections = await this.getActiveConnectionCount();
      const queueSize = await this.getQueueSize();
      
      return {
        connected: pong,
        activeConnections: connections,
        queueSize: queueSize,
        reconnecting: this.reconnecting
      };
    } catch (error) {
      return {
        connected: false,
        error: error.message
      };
    }
  }
}

module.exports = RedisService;