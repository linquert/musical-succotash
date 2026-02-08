/**
 * Word Service (PostgreSQL Version)
 * Manages word suggestions with LRU caching
 */
const { LIMITS } = require('../../shared/constants');

class WordService {
  constructor(dbService) {
    this.db = dbService;
    
    // In-memory LRU cache
    this.cache = new Map();
    this.cacheMaxSize = 1000; // Store top 1000 prefixes
    this.cacheHits = 0;
    this.cacheMisses = 0;
  }

  /**
   * Get word suggestions for a prefix with LRU caching
   */
  async getSuggestions(fullText) {
    if (!fullText) return [];
    
    // Extract the active word being typed
    const tokens = fullText.trim().split(/\s+/);
    const activeWord = tokens[tokens.length - 1];
    
    // Sanitize: remove non-letters
    const normalizedPrefix = activeWord.toLowerCase().replace(/[^a-z]/g, '');
    
    if (normalizedPrefix.length === 0) {
      return [];
    }
    
    // Check cache first
    if (this.cache.has(normalizedPrefix)) {
      this.cacheHits++;
      
      // Move to end (LRU)
      const value = this.cache.get(normalizedPrefix);
      this.cache.delete(normalizedPrefix);
      this.cache.set(normalizedPrefix, value);
      
      return value;
    }
    
    // Cache miss - query database
    this.cacheMisses++;
    const suggestions = await this.db.getWordSuggestions(normalizedPrefix);
    
    // Add to cache
    this.addToCache(normalizedPrefix, suggestions);
    
    return suggestions;
  }

  /**
   * Add to LRU cache
   */
  addToCache(prefix, suggestions) {
    // If cache is full, remove oldest entry (first in map)
    if (this.cache.size >= this.cacheMaxSize) {
      const firstKey = this.cache.keys().next().value;
      this.cache.delete(firstKey);
    }
    
    this.cache.set(prefix, suggestions);
  }

  /**
   * Check if a word exists in dictionary
   */
  async wordExists(word) {
    return await this.db.wordExists(word.toLowerCase());
  }

  /**
   * Validate if word is reasonable for custom input
   */
  isReasonableCustomWord(word) {
    // Minimum 2 characters
    if (word.length < 2) return false;
    
    // Maximum 30 characters
    if (word.length > 30) return false;
    
    // Only letters
    if (!/^[a-z]+$/i.test(word)) return false;
    
    // Not all same character
    if (/^(.)\1+$/.test(word)) return false;
    
    // Not obvious keyboard mashing
    const keyboards = ['asdfgh', 'qwerty', 'zxcvbn', 'asdf', 'qwer'];
    if (keyboards.some(k => word.toLowerCase().includes(k))) return false;
    
    return true;
  }

  /**
   * Validate custom word on server side
   */
  async validateCustomWord(word) {
    const normalized = word.toLowerCase().trim();
    
    // Check if reasonable
    if (!this.isReasonableCustomWord(normalized)) {
      throw new Error('Word must be 2-30 letters only');
    }
    
    // Check if it's actually in dictionary (user may not know)
    const exists = await this.wordExists(normalized);
    
    return {
      valid: true,
      exists: exists,
      normalized: normalized,
      type: exists ? 'dictionary' : 'custom'
    };
  }

  /**
   * Build dictionary (admin function)
   */
  async buildDictionary(words) {
    console.log('📖 Building word dictionary...');
    
    const stats = await this.db.buildDictionary(words);
    
    // Clear cache after rebuild
    this.clearCache();
    
    // Warmup cache with common prefixes
    await this.warmupCache();
    
    console.log('✅ Dictionary built:');
    console.log(`  - ${stats.wordCount} words`);
    console.log(`  - ${stats.prefixCount} prefixes`);
    
    return stats;
  }

  /**
   * Get dictionary statistics
   */
  async getDictionaryStats() {
    const wordCount = await this.db.words.getWordCount();
    const suggestionCount = await this.db.words.getSuggestionCount();
    
    return {
      totalWords: wordCount,
      totalPrefixes: suggestionCount,
      cacheSize: this.cache.size,
      cacheHits: this.cacheHits,
      cacheMisses: this.cacheMisses,
      hitRate: this.cacheHits / Math.max(this.cacheHits + this.cacheMisses, 1)
    };
  }

  /**
   * Clear word cache
   */
  clearCache() {
    this.cache.clear();
    this.cacheHits = 0;
    this.cacheMisses = 0;
    console.log('✓ Word cache cleared');
  }

  /**
   * Warm up cache with common words
   */
  async warmupCache() {
    const common = [
      'i', 'a', 'to', 'in', 'it', 'is', 'my', 'the', 'and', 'you',
      'we', 'be', 'do', 'go', 'he', 'she', 'no', 'so', 'am', 'at',
      'of', 'on', 'or', 'up', 'by', 'if', 'me', 'us', 'ok', 'oh',
      'th', 'ha', 'li', 'lo', 're', 'co', 'wh', 'ca', 'bu', 'wo'
    ];
    
    let warmed = 0;
    
    for (const prefix of common) {
      const suggestions = await this.db.getWordSuggestions(prefix);
      if (suggestions.length > 0) {
        this.cache.set(prefix, suggestions);
        warmed++;
      }
    }
    
    console.log(`  ✓ Cached ${warmed} common word prefixes`);
  }

  /**
   * Get cache statistics
   */
  getCacheStats() {
    return {
      size: this.cache.size,
      maxSize: this.cacheMaxSize,
      hits: this.cacheHits,
      misses: this.cacheMisses,
      hitRate: (this.cacheHits / Math.max(this.cacheHits + this.cacheMisses, 1) * 100).toFixed(2) + '%'
    };
  }
}

module.exports = WordService;