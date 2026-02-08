/**
 * API Routes
 * RESTful API endpoints
 */
const express = require('express');

function createApiRoutes(services) {
  const router = express.Router();
  const { db, redis, question, word, conversation, matchmaking } = services;

  // ===== QUESTIONS =====

  router.get('/questions/random', async (req, res) => {
    try {
      const { count = 3, category, tier = 'FREE' } = req.query;
      
      const questions = await question.recommendQuestions({
        turnCount: 0,
        tier,
        category
      });

      res.json({ questions });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  router.get('/questions/top', async (req, res) => {
    try {
      const { metric = 'selection_rate', limit = 50 } = req.query;
      
      const questions = await question.getTopQuestions(metric, parseInt(limit));

      res.json({ questions });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  router.get('/questions/search', async (req, res) => {
    try {
      const { q, limit = 50 } = req.query;
      
      if (!q) {
        return res.status(400).json({ error: 'Search query required' });
      }

      const questions = await question.searchQuestions(q, parseInt(limit));

      res.json({ questions });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  router.get('/system/stats', async (req, res) => {
    try {
      const dbStats = db.getStats();
      const redisHealth = await redis.healthCheck();

      res.json({
        database: dbStats,
        redis: redisHealth,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  return router;
}

module.exports = createApiRoutes;