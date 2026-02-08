/**
 * Word Repository
 * All word dictionary operations
 */
class WordRepository {
  constructor(postgres) {
    this.db = postgres;
  }

  /**
   * Insert a word
   */
  async insertWord(word, rank = null) {
    const query = `
      INSERT INTO words (word, frequency_rank, length)
      VALUES ($1, $2, $3)
      ON CONFLICT (word) DO NOTHING
      RETURNING *
    `;

    const result = await this.db.query(query, [
      word.toLowerCase(),
      rank,
      word.length
    ]);

    return result.rows[0] || null;
  }

  /**
   * Insert word suggestions for a prefix
   */
  async insertSuggestions(prefix, suggestions) {
    const query = `
      INSERT INTO word_suggestions (prefix, suggestions)
      VALUES ($1, $2)
      ON CONFLICT (prefix) DO UPDATE SET
        suggestions = $2,
        updated_at = CURRENT_TIMESTAMP
      RETURNING *
    `;

    const result = await this.db.query(query, [
      prefix.toLowerCase(),
      JSON.stringify(suggestions)
    ]);

    return result.rows[0];
  }

  /**
   * Get word suggestions for a prefix
   */
  async getSuggestions(prefix) {
    const normalizedPrefix = prefix.toLowerCase();

    const query = `
      SELECT suggestions FROM word_suggestions
      WHERE prefix = $1
    `;

    const result = await this.db.query(query, [normalizedPrefix]);

    if (result.rows.length > 0) {
      return JSON.parse(result.rows[0].suggestions);
    }

    // Fallback: query words directly
    const fallbackQuery = `
      SELECT word FROM words
      WHERE word LIKE $1
      ORDER BY frequency_rank ASC NULLS LAST, length ASC
      LIMIT 10
    `;

    const fallbackResult = await this.db.query(fallbackQuery, [normalizedPrefix + '%']);
    return fallbackResult.rows.map(row => row.word);
  }

  /**
   * Check if word exists
   */
  async wordExists(word) {
    const query = `
      SELECT EXISTS(SELECT 1 FROM words WHERE word = $1) as exists
    `;

    const result = await this.db.query(query, [word.toLowerCase()]);
    return result.rows[0].exists;
  }

  /**
   * Build dictionary from word list
   */
  async buildDictionary(words) {
    console.log('  📖 Building dictionary...');
    
    // Clear existing data
    await this.db.query('TRUNCATE TABLE words CASCADE');
    await this.db.query('TRUNCATE TABLE word_suggestions CASCADE');

    console.log('  ✓ Cleared existing dictionary');

    // Insert words in batches
    const batchSize = 1000;
    let wordCount = 0;

    for (let i = 0; i < words.length; i += batchSize) {
      const batch = words.slice(i, i + batchSize);
      
      const values = batch.map((word, idx) => {
        const rank = i + idx + 1;
        return `('${word.toLowerCase().replace(/'/g, "''")}', ${rank}, ${word.length})`;
      }).join(',');

      const query = `
        INSERT INTO words (word, frequency_rank, length)
        VALUES ${values}
        ON CONFLICT (word) DO NOTHING
      `;

      await this.db.query(query);
      wordCount += batch.length;

      if (wordCount % 10000 === 0) {
        console.log(`  ✓ Inserted ${wordCount} words...`);
      }
    }

    console.log(`  ✓ Inserted ${wordCount} words total`);

    // Build prefix suggestions
    console.log('  📝 Building prefix suggestions...');
    
    const prefixes = new Set();
    
    // Generate 1-letter and 2-letter prefixes
    for (const word of words.slice(0, 10000)) { // Use top 10k words
      const lower = word.toLowerCase();
      if (lower.length >= 1) prefixes.add(lower.substring(0, 1));
      if (lower.length >= 2) prefixes.add(lower.substring(0, 2));
      if (lower.length >= 3) prefixes.add(lower.substring(0, 3));
    }

    let prefixCount = 0;

    for (const prefix of prefixes) {
      const suggestions = await this.getSuggestions(prefix);
      
      if (suggestions.length > 0) {
        await this.insertSuggestions(prefix, suggestions);
        prefixCount++;

        if (prefixCount % 100 === 0) {
          console.log(`  ✓ Built ${prefixCount} prefixes...`);
        }
      }
    }

    console.log(`  ✓ Built ${prefixCount} prefix suggestions`);

    return {
      wordCount,
      prefixCount
    };
  }

  /**
   * Get word count
   */
  async getWordCount() {
    const query = 'SELECT COUNT(*) as count FROM words';
    const result = await this.db.query(query);
    return parseInt(result.rows[0].count, 10);
  }

  /**
   * Get suggestion count
   */
  async getSuggestionCount() {
    const query = 'SELECT COUNT(*) as count FROM word_suggestions';
    const result = await this.db.query(query);
    return parseInt(result.rows[0].count, 10);
  }

  /**
   * Get random words
   */
  async getRandomWords(count = 10) {
    const query = `
      SELECT word FROM words
      ORDER BY RANDOM()
      LIMIT $1
    `;

    const result = await this.db.query(query, [count]);
    return result.rows.map(row => row.word);
  }

  /**
   * Search words
   */
  async search(pattern, limit = 20) {
    const query = `
      SELECT word, frequency_rank FROM words
      WHERE word LIKE $1
      ORDER BY frequency_rank ASC NULLS LAST
      LIMIT $2
    `;

    const result = await this.db.query(query, [pattern + '%', limit]);
    return result.rows;
  }
}

module.exports = WordRepository;