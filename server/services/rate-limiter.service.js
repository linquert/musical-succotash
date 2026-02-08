/**
 * Rate Limiting Service
 * Prevents spam and abuse
 */

class RateLimiter {
  constructor() {
    // Track actions per user/IP
    this.actionCounts = new Map();
    
    // Cleanup old entries every 5 minutes
    setInterval(() => this.cleanup(), 5 * 60 * 1000);
  }

  /**
   * Check if action is rate limited
   * @param {string} key - Identifier (sessionId, IP, etc.)
   * @param {string} action - Action name
   * @param {number} limit - Max actions allowed
   * @param {number} windowMs - Time window in milliseconds
   * @returns {boolean} - true if allowed, false if rate limited
   */
  checkLimit(key, action, limit = 10, windowMs = 60000) {
    const actionKey = `${key}:${action}`;
    const now = Date.now();
    
    if (!this.actionCounts.has(actionKey)) {
      this.actionCounts.set(actionKey, []);
    }
    
    const timestamps = this.actionCounts.get(actionKey);
    
    // Remove old timestamps outside the window
    const filtered = timestamps.filter(t => now - t < windowMs);
    
    if (filtered.length >= limit) {
      return false; // Rate limit exceeded
    }
    
    // Add current timestamp
    filtered.push(now);
    this.actionCounts.set(actionKey, filtered);
    
    return true;
  }

  /**
   * Get remaining actions
   */
  getRemaining(key, action, limit = 10, windowMs = 60000) {
    const actionKey = `${key}:${action}`;
    const now = Date.now();
    
    if (!this.actionCounts.has(actionKey)) {
      return limit;
    }
    
    const timestamps = this.actionCounts.get(actionKey);
    const filtered = timestamps.filter(t => now - t < windowMs);
    
    return Math.max(0, limit - filtered.length);
  }

  /**
   * Reset rate limit for key/action
   */
  reset(key, action) {
    const actionKey = `${key}:${action}`;
    this.actionCounts.delete(actionKey);
  }

  /**
   * Cleanup old entries
   */
  cleanup() {
    const now = Date.now();
    const maxAge = 10 * 60 * 1000; // 10 minutes
    
    for (const [key, timestamps] of this.actionCounts.entries()) {
      const filtered = timestamps.filter(t => now - t < maxAge);
      
      if (filtered.length === 0) {
        this.actionCounts.delete(key);
      } else {
        this.actionCounts.set(key, filtered);
      }
    }
  }

  /**
   * Express middleware factory
   */
  expressMiddleware(options = {}) {
    const {
      limit = 100,
      windowMs = 15 * 60 * 1000,
      message = 'Too many requests, please try again later',
      keyGenerator = (req) => req.ip
    } = options;

    return (req, res, next) => {
      const key = keyGenerator(req);
      const action = 'api_request';
      
      if (!this.checkLimit(key, action, limit, windowMs)) {
        return res.status(429).json({ error: message });
      }
      
      next();
    };
  }
}

module.exports = RateLimiter;