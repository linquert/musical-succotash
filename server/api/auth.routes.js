/**
 * Authentication API Routes
 * Google OAuth endpoints
 */

const express = require('express');
const router = express.Router();
const passport = require('passport');

module.exports = (services) => {
  const { db, authService } = services;
if (!authService) {
      console.error("❌ AUTH ROUTES ERROR: authService is undefined!");
  }

  // Google OAuth - Start auth flow
  router.get('/google',
    passport.authenticate('google', { 
      scope: ['profile', 'email'],
      session: false 
    })
  );

  // Google OAuth - Callback
  router.get('/google/callback',
    passport.authenticate('google', { 
      session: false,
      failureRedirect: '/?error=auth_failed'
    }),
    (req, res) => {
      // Generate JWT
      const token = authService.generateJWT(req.user);
      
      // Redirect to client with token
      res.redirect(`/?token=${token}`);
    }
  );

  // Get current user info
  router.get('/me', (req, res, next) => {
    authService.authenticateJWT(req, res, next);
  }, async (req, res) => {
    try {
      const user = db.getUserById(req.user.userId);
      
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }
      
      const stats = db.getOrCreateUserStats(user.id);
      
      res.json({
        user: {
          id: user.id,
          email: user.email,
          pseudoName: user.pseudo_name,
          tier: user.tier,
          createdAt: user.created_at
        },
        stats: {
          totalConversations: stats.total_conversations,
          totalReveals: stats.total_reveals,
          totalQuestions: stats.total_questions_asked,
          longestConversation: stats.longest_conversation
        }
      });
      
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Logout (client-side token deletion)
  router.post('/logout', (req, res, next) => {
    authService.authenticateJWT(req, res, next);
  }, (req, res) => {
    res.json({ message: 'Logged out successfully' });
  });

  // Update user profile
  router.patch('/profile', (req, res, next) => {
    authService.authenticateJWT(req, res, next);
  }, (req, res) => {
    try {
      const { pseudoName } = req.body;
      
      if (pseudoName) {
        // Validate pseudo name
        if (pseudoName.length < 3 || pseudoName.length > 20) {
          return res.status(400).json({ error: 'Name must be 3-20 characters' });
        }
        
        db.db.prepare(`
          UPDATE users SET pseudo_name = ? WHERE id = ?
        `).run(pseudoName, req.user.userId);
      }
      
      res.json({ message: 'Profile updated' });
      
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  return router;
};