/**
 * Database Initialization Script
 * Sets up PostgreSQL database with schema and seed data
 */

const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const https = require('https');
require("dotenv").config();
// Configuration
const config = {
  host: process.env.POSTGRES_HOST || 'localhost',
  port: parseInt(process.env.POSTGRES_PORT) || 5432,
  database: process.env.POSTGRES_DB || 'touchblue',
  user: process.env.POSTGRES_USER || 'touchblue_user',
  password: process.env.POSTGRES_PASSWORD || 'your_password'
};

const SCHEMA_FILE = path.join(__dirname, 'schema.sql');
const QUESTIONS_FILE = path.join(__dirname, '../data/questions.json');
const WORD_LIST_URL = 'https://raw.githubusercontent.com/first20hours/google-10000-english/master/google-10000-english-usa.txt';
const WORD_LIST_PATH = path.join(__dirname, '../data/words.txt');

/**
 * Download word list
 */
async function downloadWordList() {
  console.log('📥 Downloading word list...');

  const dataDir = path.dirname(WORD_LIST_PATH);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  if (fs.existsSync(WORD_LIST_PATH)) {
    console.log('  ✓ Word list already exists');
    return;
  }

  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(WORD_LIST_PATH);
    
    https.get(WORD_LIST_URL, (response) => {
      response.pipe(file);
      
      file.on('finish', () => {
        file.close();
        console.log('  ✓ Downloaded');
        resolve();
      });
    }).on('error', (err) => {
      fs.unlink(WORD_LIST_PATH, () => {});
      reject(err);
    });
  });
}

/**
 * Load word list
 */
function loadWordList() {
  console.log('📖 Loading word list...');
  
  const content = fs.readFileSync(WORD_LIST_PATH, 'utf8');
  
  let words = content
    .split('\n')
    .map(w => w.trim().toLowerCase())
    .filter(w => w.length >= 1 && w.length <= 20)
    .filter(w => /^[a-z]+$/.test(w));

  // Add critical short words
  const criticalWords = [
    'i', 'a', 'to', 'in', 'it', 'is', 'my', 'me', 'we', 'us',
    'he', 'she', 'do', 'go', 'no', 'so', 'am', 'an', 'as', 'at',
    'be', 'by', 'if', 'of', 'on', 'or', 'up', 'ok', 'oh', 'hi'
  ];
  
  criticalWords.reverse().forEach(word => {
    const idx = words.indexOf(word);
    if (idx > -1) {
      words.splice(idx, 1);
    }
    words.unshift(word);
  });

  console.log(`  ✓ Loaded ${words.length} words`);
  
  return words.map((word, index) => ({
    word,
    rank: index + 1
  }));
}

/**
 * Load question seed data
 */
function loadQuestions() {
  console.log('📖 Loading questions...');

  if (!fs.existsSync(QUESTIONS_FILE)) {
    console.log('  ⚠️  No questions file found, creating empty questions');
    return [];
  }

  const content = fs.readFileSync(QUESTIONS_FILE, 'utf8');
  const questions = JSON.parse(content);
  
  console.log(`  ✓ Loaded ${questions.length} questions`);
  
  return questions;
}

/**
 * Initialize database schema
 */
async function initializeSchema(client) {
  console.log('\n🔨 Initializing schema...');

  const schema = fs.readFileSync(SCHEMA_FILE, 'utf8');
  
  await client.query(schema);
  
  console.log('  ✓ Schema created');
}

/**
 * Seed questions
 */
async function seedQuestions(client, questions) {
  if (questions.length === 0) return;

  console.log('\n📝 Seeding questions...');

  for (const q of questions) {
    await client.query(`
      INSERT INTO questions (text, category, tier_restriction, turn_number)
      VALUES ($1, $2, $3, $4)
    `, [
      q.text,
      q.category || 'general',
      q.tier || 'FREE',
      q.turnNumber || null
    ]);
  }

  // Initialize stats
  await client.query(`
    INSERT INTO question_stats (question_id)
    SELECT id FROM questions
    ON CONFLICT (question_id) DO NOTHING
  `);

  console.log(`  ✓ Seeded ${questions.length} questions`);
}

/**
 * Seed words
 */
async function seedWords(client, words) {
  console.log('\n📖 Seeding words...');

  // Insert in batches
  const batchSize = 1000;
  for (let i = 0; i < words.length; i += batchSize) {
    const batch = words.slice(i, i + batchSize);
    
    const values = batch.map((w) => 
      `('${w.word.replace(/'/g, "''")}', ${w.rank})`
    ).join(',');

    await client.query(`
      INSERT INTO words (word, frequency_rank)
      VALUES ${values}
      ON CONFLICT (word) DO NOTHING
    `);

    if ((i + batchSize) % 5000 === 0) {
      console.log(`  Inserted ${i + batchSize} words...`);
    }
  }

  console.log(`  ✓ Seeded ${words.length} words`);
}

/**
 * Build word suggestions
 */
async function buildWordSuggestions(client, words) {
  console.log('\n💾 Building word suggestions...');

  const suggestions = {};
  const MAX_SUGGESTIONS = 10;
  const MAX_PREFIX_LENGTH = 4;

  words.forEach(({ word }) => {
    for (let len = 1; len <= Math.min(MAX_PREFIX_LENGTH, word.length); len++) {
      const prefix = word.substring(0, len).toLowerCase();
      
      if (!suggestions[prefix]) {
        suggestions[prefix] = [];
      }
      
      if (suggestions[prefix].length < MAX_SUGGESTIONS) {
        if (!suggestions[prefix].includes(word)) {
          suggestions[prefix].push(word);
        }
      }
    }
  });

  // Insert in batches
  const entries = Object.entries(suggestions);
  const batchSize = 500;

  for (let i = 0; i < entries.length; i += batchSize) {
    const batch = entries.slice(i, i + batchSize);
    
    const values = batch.map(([prefix, suggs]) => 
      `('${prefix}', ARRAY[${suggs.map(s => `'${s.replace(/'/g, "''")}'`).join(',')}])`
    ).join(',');

    await client.query(`
      INSERT INTO word_suggestions (prefix, suggestions)
      VALUES ${values}
      ON CONFLICT (prefix) DO UPDATE
      SET suggestions = EXCLUDED.suggestions
    `);

    if ((i + batchSize) % 2500 === 0) {
      console.log(`  Inserted ${i + batchSize} prefixes...`);
    }
  }

  console.log(`  ✓ Built ${entries.length} suggestion entries`);
}

/**
 * Main initialization
 */
async function initialize() {
  console.log('🚀 Initializing TOUCHBLUE Database\n');
  console.log('Configuration:');
  console.log(`  Host: ${config.host}:${config.port}`);
  console.log(`  Database: ${config.database}`);
  console.log(`  User: ${config.user}\n`);

  const client = new Client(config);

  try {
    // Connect
    await client.connect();
    console.log('✓ Connected to PostgreSQL\n');

    // Initialize schema
    await initializeSchema(client);

    // Download and load word list
    await downloadWordList();
    const words = loadWordList();

    // Load questions
    const questions = loadQuestions();

    // Begin transaction
    await client.query('BEGIN');

    try {
      // Seed data
      await seedQuestions(client, questions);
      await seedWords(client, words);
      await buildWordSuggestions(client, words);

      await client.query('COMMIT');
      
      console.log('\n✅ Database initialization complete!\n');
      console.log('Summary:');
      console.log(`  Questions: ${questions.length}`);
      console.log(`  Words: ${words.length}`);
      console.log(`  Suggestions: ${Object.keys(suggestions || {}).length}`);
      console.log('\nYou can now start the application.');

    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }

  } catch (error) {
    console.error('\n❌ Initialization failed:', error.message);
    console.error(error);
    process.exit(1);

  } finally {
    await client.end();
  }
}

// Run if called directly
if (require.main === module) {
  initialize();
}

module.exports = { initialize };