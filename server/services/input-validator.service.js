/**
 * Input Validation & Sanitization Service
 * Protects against XSS, injection, and abuse
 */

const validator = require('validator');

class InputValidator {
  constructor() {
    // Optional: Add profanity filter if needed
    // this.profanityFilter = new Filter();
  }

  /**
   * Sanitize text input (remove HTML/scripts)
   */
  sanitizeText(text) {
    if (!text) return '';
    
    // Convert to string
    text = String(text);
    
    // Remove HTML tags and escape special chars
    let clean = validator.escape(text);
    
    // Remove any script tags that might have slipped through
    clean = clean.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
    
    // Trim whitespace
    clean = clean.trim();
    
    return clean;
  }

  /**
   * Validate and sanitize response text
   */
  validateResponse(text) {
    // Check if empty
    if (!text || text.trim().length === 0) {
      throw new Error('Response cannot be empty');
    }
    
    // Sanitize
    const clean = this.sanitizeText(text);
    
    // Check length after sanitization
    if (clean.length === 0) {
      throw new Error('Response cannot be empty');
    }
    
    if (clean.length > 500) {
      throw new Error('Response too long (500 characters max)');
    }
    
    // Optional: Check for profanity
    // if (this.profanityFilter && this.profanityFilter.isProfane(clean)) {
    //   throw new Error('Please keep it friendly');
    // }
    
    return clean;
  }

  /**
   * Validate question text
   */
  validateQuestion(text) {
    const clean = this.sanitizeText(text);
    
    if (clean.length === 0) {
      throw new Error('Question cannot be empty');
    }
    
    if (clean.length > 200) {
      throw new Error('Question too long (200 characters max)');
    }
    
    // Ensure it's a question
    if (!clean.includes('?')) {
      return clean + '?';
    }
    
    return clean;
  }

  /**
   * Validate email
   */
  validateEmail(email) {
    if (!validator.isEmail(email)) {
      throw new Error('Invalid email address');
    }
    
    return validator.normalizeEmail(email);
  }

  /**
   * Validate pseudo name
   */
  validatePseudoName(name) {
    const clean = this.sanitizeText(name);
    
    if (clean.length < 3 || clean.length > 20) {
      throw new Error('Name must be 3-20 characters');
    }
    
    // Only allow letters, numbers, and basic punctuation
    if (!/^[a-zA-Z0-9\s\-_]+$/.test(clean)) {
      throw new Error('Name contains invalid characters');
    }
    
    return clean;
  }

  /**
   * Validate UUID
   */
  validateUUID(id) {
    if (!validator.isUUID(id)) {
      throw new Error('Invalid ID format');
    }
    
    return id;
  }

  /**
   * Validate integer
   */
  validateInteger(value, min = null, max = null) {
    const num = parseInt(value);
    
    if (isNaN(num)) {
      throw new Error('Must be a number');
    }
    
    if (min !== null && num < min) {
      throw new Error(`Must be at least ${min}`);
    }
    
    if (max !== null && num > max) {
      throw new Error(`Must be at most ${max}`);
    }
    
    return num;
  }
}

module.exports = InputValidator;