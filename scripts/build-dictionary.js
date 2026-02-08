
const https = require('https');
const fs = require('fs');
const path = require('path');
const DatabaseService = require('../server/services/database.service');
const WordService = require('../server/services/word.service');

const WORD_LIST_URL = 'https://raw.githubusercontent.com/first20hours/google-10000-english/master/google-10000-english-usa.txt';
const WORD_LIST_PATH = path.join(__dirname, '../data/words.txt');
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '../data/touchblue.db');

async function downloadWordList() {
  console.log('📥 Downloading word frequency list...');
  
  const dataDir = path.dirname(WORD_LIST_PATH);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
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

function loadWordList() {
  console.log('📖 Loading word list...');
  
  const content = fs.readFileSync(WORD_LIST_PATH, 'utf8');
  
  // FIXED: Accept words starting from length 1
  let words = content
    .split('\n')
    .map(w => w.trim().toLowerCase())
    .filter(w => w.length >= 1 && w.length <= 20)  // ✅ Include 1-2 letter words
    .filter(w => /^[a-z]+$/.test(w));

  // Add critical short words at the front
  const criticalWords = [
    'i', 'a', 'to', 'in', 'it', 'is', 'my', 'me', 'we', 'us',
    'he', 'she', 'do', 'go', 'no', 'so', 'am', 'an', 'as', 'at',
    'be', 'by', 'if', 'of', 'on', 'or', 'up', 'ok', 'oh', 'hi'
  ];
  
  // Ensure critical words are at top (highest rank)
  criticalWords.reverse().forEach(word => {
    const idx = words.indexOf(word);
    if (idx > -1) {
      words.splice(idx, 1);
    }
    words.unshift(word);
  });

  console.log(`  ✓ Loaded ${words.length} words`);
  console.log(`  ✓ Short words (1-2 chars): ${words.filter(w => w.length <= 2).length}`);
  
  return words.map((word, index) => ({
    word,
    rank: index + 1
  }));
}

async function buildDictionary() {
  console.log('\n🔨 Building dictionary...\n');

  const db = new DatabaseService(DB_PATH);
  const wordService = new WordService(db);

  if (!fs.existsSync(WORD_LIST_PATH)) {
    await downloadWordList();
  }

  const words = loadWordList();
  const stats = wordService.buildDictionary(words);

  console.log('\n✅ Dictionary built successfully!');
  console.log(`\nStats:`);
  console.log(`  - Total words: ${stats.wordCount}`);
  console.log(`  - Total prefixes: ${stats.prefixCount}`);

  // Test short word lookups
  console.log('\n🧪 Testing short words:');
  const testWords = ['i', 'a', 'to', 'in', 'it'];
  testWords.forEach(w => {
    const sug = wordService.getSuggestions(w);
    console.log(`  "${w}" → [${sug.slice(0, 5).join(', ')}]`);
  });

  db.close();
}

buildDictionary().catch((error) => {
  console.error('❌ Failed:', error);
  process.exit(1);
});s