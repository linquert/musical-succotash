/**
 * REFINED Auth Service
 * Fixes: proper user creation, Google OAuth flow, session handling
 */
const passport = require('passport');
const { Strategy: GoogleStrategy } = require('passport-google-oauth20');
const { v4: uuidv4 } = require('uuid');

class AuthService {
  constructor(dbService, config) {
    this.db = dbService;
    this.config = config;
    this.isConfigured = false;
    this.setupPassport();
  }

  /**
   * Setup Passport with Google OAuth strategy
   */
  setupPassport() {
    // Check if Google OAuth is configured
    if (!this.config.oauth?.google?.clientId || !this.config.oauth?.google?.clientSecret) {
      console.log('  ⚠️ Google OAuth not configured (missing credentials)');
      return;
    }

    try {
      passport.use(new GoogleStrategy(
        {
          clientID: this.config.oauth.google.clientId,
          clientSecret: this.config.oauth.google.clientSecret,
          callbackURL: this.config.oauth.google.callbackURL
        },
        async (accessToken, refreshToken, profile, done) => {
          try {
            const user = await this.findOrCreateGoogleUser(profile);
            return done(null, user);
          } catch (error) {
            console.error('Google OAuth error:', error);
            return done(error, null);
          }
        }
      ));

      passport.serializeUser((user, done) => {
        done(null, user.id);
      });

      passport.deserializeUser(async (id, done) => {
        try {
          const user = await this.db.getUserById(id);
          done(null, user);
        } catch (error) {
          console.error('Deserialize user error:', error);
          done(error, null);
        }
      });

      this.isConfigured = true;
      console.log('  ✓ Google OAuth configured');
      
    } catch (error) {
      console.error('  ✗ Failed to configure Google OAuth:', error);
    }
  }

  /**
   * Find or create user from Google profile
   */
  async findOrCreateGoogleUser(profile) {
    try {
      // Check if user exists by Google ID
      let user = await this.db.users.findByGoogleId(profile.id);

      if (user) {
        // Update last login
        await this.db.users.update(user.id, {
          lastLoginAt: new Date()
        });
        
        console.log(`  ✓ Existing user logged in: ${user.id}`);
        return user;
      }

      // Check if user exists by email
      const email = profile.emails?.[0]?.value;
      
      if (email) {
        user = await this.db.users.findByEmail(email);
        
        if (user) {
          // Link Google account to existing user
          await this.db.users.update(user.id, {
            googleId: profile.id,
            lastLoginAt: new Date()
          });
          
          console.log(`  ✓ Linked Google account to existing user: ${user.id}`);
          return user;
        }
      }

      // Create new user
      const pseudoName = this.generatePseudoNameFromProfile(profile);
      const userId = uuidv4();
      
      user = await this.db.createUser({
        id: userId,
        googleId: profile.id,
        email: email || null,
        pseudoName: pseudoName,
        tier: 'FREE',
        createdAt: new Date(),
        lastLoginAt: new Date(),
        isActive: true
      });

      console.log(`  ✓ New user created: ${user.id}`);

      // Track analytics
      await this.db.trackEvent({
        userId: user.id,
        sessionId: null,
        eventType: 'user_registered',
        eventCategory: 'auth',
        eventData: {
          method: 'google',
          tier: 'FREE',
          email: email || 'no-email'
        }
      });

      return user;
      
    } catch (error) {
      console.error('Error in findOrCreateGoogleUser:', error);
      throw error;
    }
  }

  /**
   * Generate pseudo name from Google profile
   */
  generatePseudoNameFromProfile(profile) {
    const adjectives = ['Cool', 'Smart', 'Clever', 'Bright', 'Swift', 'Bold', 'Wise', 'Kind', 'Happy', 'Lucky'];
    const number = Math.floor(Math.random() * 1000);
    
    // Try to use first name from profile
    let baseName = 'User';
    
    if (profile.name?.givenName) {
      baseName = profile.name.givenName;
    } else if (profile.displayName) {
      // Use first word of display name
      baseName = profile.displayName.split(' ')[0];
    }
    
    // Clean the name (remove non-alphanumeric)
    baseName = baseName.replace(/[^a-zA-Z0-9]/g, '');
    
    // Limit length
    if (baseName.length > 15) {
      baseName = baseName.substring(0, 15);
    }
    
    const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
    
    return `${adj}${baseName}${number}`;
  }

  /**
   * Verify college email
   */
  async verifyCollegeEmail(userId, email) {
    try {
      // Common college email patterns
      const collegePatterns = [
        /\.edu$/i,
        /\.ac\./i,
        /college/i,
        /university/i,
        /\.edu\./i
      ];

      const isCollege = collegePatterns.some(pattern => pattern.test(email));

      if (isCollege) {
        await this.db.users.update(userId, {
          collegeVerified: true,
          tier: 'PAID' // Upgrade to PAID tier for college users
        });

        // Track analytics
        await this.db.trackEvent({
          userId,
          sessionId: null,
          eventType: 'college_verified',
          eventCategory: 'auth',
          eventData: { email }
        });

        console.log(`  ✓ College email verified for user ${userId}`);
        return true;
      }

      console.log(`  ✗ Email ${email} is not a college email`);
      return false;
      
    } catch (error) {
      console.error('Error verifying college email:', error);
      return false;
    }
  }

  /**
   * Upgrade user to premium
   */
  async upgradeToPremium(userId) {
    try {
      await this.db.users.update(userId, {
        tier: 'PREMIUM'
      });

      // Track analytics
      await this.db.trackEvent({
        userId,
        sessionId: null,
        eventType: 'tier_upgraded',
        eventCategory: 'billing',
        eventData: { newTier: 'PREMIUM' }
      });

      console.log(`  ✓ User ${userId} upgraded to PREMIUM`);
      
      return await this.db.getUserById(userId);
      
    } catch (error) {
      console.error('Error upgrading to premium:', error);
      throw error;
    }
  }

  /**
   * Create anonymous user
   */
  async createAnonymousUser() {
    try {
      const userId = uuidv4();
      const pseudoName = this.generatePseudoName();
      
      const user = await this.db.createUser({
        id: userId,
        googleId: null,
        email: null,
        pseudoName: pseudoName,
        tier: 'FREE',
        createdAt: new Date(),
        lastLoginAt: new Date(),
        isActive: true
      });

      console.log(`  ✓ Anonymous user created: ${user.id}`);

      // Track analytics
      await this.db.trackEvent({
        userId: user.id,
        sessionId: null,
        eventType: 'user_registered',
        eventCategory: 'auth',
        eventData: {
          method: 'anonymous',
          tier: 'FREE'
        }
      });

      return user;
      
    } catch (error) {
      console.error('Error creating anonymous user:', error);
      throw error;
    }
  }

  /**
   * Generate random pseudo name
   */
  generatePseudoName() {
    const adjectives = ['Cool', 'Smart', 'Clever', 'Bright', 'Swift', 'Bold', 'Wise', 'Kind', 'Happy', 'Lucky'];
    const nouns = ['Panda', 'Tiger', 'Eagle', 'Dolphin', 'Fox', 'Wolf', 'Bear', 'Lion', 'Owl', 'Hawk'];
    const number = Math.floor(Math.random() * 1000);
    
    const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
    const noun = nouns[Math.floor(Math.random() * nouns.length)];
    
    return `${adj}${noun}${number}`;
  }

  /**
   * Link anonymous user to Google account
   */
  async linkAnonymousToGoogle(anonymousUserId, googleProfile) {
    try {
      const email = googleProfile.emails?.[0]?.value;
      
      // Check if Google account already exists
      const existingGoogleUser = await this.db.users.findByGoogleId(googleProfile.id);
      
      if (existingGoogleUser) {
        // Google account already exists - can't link
        throw new Error('Google account already linked to another user');
      }
      
      // Update anonymous user with Google credentials
      await this.db.users.update(anonymousUserId, {
        googleId: googleProfile.id,
        email: email || null,
        lastLoginAt: new Date()
      });

      // Track analytics
      await this.db.trackEvent({
        userId: anonymousUserId,
        sessionId: null,
        eventType: 'account_linked',
        eventCategory: 'auth',
        eventData: {
          method: 'google',
          previousMethod: 'anonymous'
        }
      });

      console.log(`  ✓ Anonymous user ${anonymousUserId} linked to Google account`);
      
      return await this.db.getUserById(anonymousUserId);
      
    } catch (error) {
      console.error('Error linking anonymous to Google:', error);
      throw error;
    }
  }

  /**
   * Get auth middleware for Express
   */
  getAuthMiddleware() {
    if (!this.isConfigured) {
      return (req, res, next) => {
        res.status(503).json({ error: 'OAuth not configured' });
      };
    }
    
    return passport.authenticate('google', {
      scope: ['profile', 'email']
    });
  }

  /**
   * Get callback middleware for Express
   */
  getCallbackMiddleware(options = {}) {
    if (!this.isConfigured) {
      return (req, res, next) => {
        res.status(503).json({ error: 'OAuth not configured' });
      };
    }
    
    const defaultOptions = {
      failureRedirect: '/login?error=auth_failed',
      successRedirect: '/'
    };
    
    return passport.authenticate('google', {
      ...defaultOptions,
      ...options
    });
  }

  /**
   * Validate user tier and permissions
   */
  async validateUserAccess(userId, requiredTier) {
    try {
      const user = await this.db.getUserById(userId);
      
      if (!user) {
        return { valid: false, reason: 'User not found' };
      }
      
      if (!user.isActive) {
        return { valid: false, reason: 'User account is inactive' };
      }
      
      const tierHierarchy = { FREE: 0, PAID: 1, PREMIUM: 2 };
      const userTierLevel = tierHierarchy[user.tier] || 0;
      const requiredTierLevel = tierHierarchy[requiredTier] || 0;
      
      if (userTierLevel < requiredTierLevel) {
        return { 
          valid: false, 
          reason: `Requires ${requiredTier} tier`,
          currentTier: user.tier,
          requiredTier
        };
      }
      
      return { valid: true, user };
      
    } catch (error) {
      console.error('Error validating user access:', error);
      return { valid: false, reason: 'Validation error' };
    }
  }

  /**
   * Get user by session token (if implementing token-based auth)
   */
  async getUserByToken(token) {
    // This would be implemented if you add JWT or session tokens
    // For now, return null
    return null;
  }
}

module.exports = AuthService;