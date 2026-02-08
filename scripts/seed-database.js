/**
 * Database Seeding Script
 * Populates the database with starter questions
 */

const { v4: uuidv4 } = require('uuid');
const path = require('path');
const DatabaseService = require('../server/services/database.service');

const dbPath = process.env.DB_PATH || path.join(__dirname, '../data/touchblue.db');
const db = new DatabaseService(dbPath);

// Starter questions organized by category
const STARTER_QUESTIONS = {
  icebreaker: [
    "What's something that made you smile today?",
    "Coffee, tea, or something else?",
    "What's your go-to comfort food?",
    "Morning person or night owl?",
    "Beach or mountains?",
    "Cats or dogs?",
    "What's your favorite season?",
    "If you could have any superpower for a day, which one?",
    "What's the last song you had on repeat?",
    "Pizza toppings - classic or adventurous?",
    "What's a small thing that brings you joy?",
    "Window or aisle seat?",
    "What's your morning routine like?",
    "Sweet or savory breakfast?",
    "What's your phone background right now?"
  ],

  playful: [
    "What's your signature dance move?",
    "If you were a flavor of ice cream, what would you be?",
    "What would your superhero name be?",
    "What's the weirdest food combination you actually enjoy?",
    "If you could only eat one cuisine forever, what would it be?",
    "What's your go-to karaoke song?",
    "If you were a cartoon character, who would you be?",
    "What's your most embarrassing autocorrect fail?",
    "If you could have dinner with any fictional character, who?",
    "What's the most random skill you have?",
    "What would your wrestling entrance music be?",
    "If you could be any animal for a day, what would you pick?",
    "What's your spirit emoji?",
    "If you had a theme song that played when you entered a room?",
    "What's the weirdest thing you've ever Googled?"
  ],

  creative: [
    "If you could live in any fictional world, which one?",
    "What's something you wish existed?",
    "If you could invent a holiday, what would it celebrate?",
    "What would your dream home look like?",
    "If you could have any job for just one day, what would it be?",
    "What's a movie or book plot twist you wish you'd written?",
    "If you could redesign the human body, what would you change?",
    "What's your million-dollar business idea?",
    "If you could add a new subject to schools, what would it be?",
    "What would you name your autobiography?",
    "If you could create a new color, what would you call it?",
    "What's an app you wish existed?",
    "If you could combine two animals, what would you create?",
    "What would your warning label say?",
    "If you could start a band, what genre and name?"
  ],

  deep: [
    "What's something you're looking forward to?",
    "What's a fear you've overcome?",
    "What's the best advice someone's given you?",
    "What makes you feel most alive?",
    "What's something you're proud of that others might not know about?",
    "What's a lesson you learned the hard way?",
    "If you could tell your younger self one thing, what would it be?",
    "What's something you want to be remembered for?",
    "What's a belief you used to have that you've changed your mind about?",
    "What does a perfect day look like to you?",
    "What's something you're currently learning?",
    "What motivates you to keep going on tough days?",
    "What's a compliment that stuck with you?",
    "What's something you've been meaning to do for yourself?",
    "What makes you feel understood?"
  ],

  weird: [
    "What conspiracy theory would you start?",
    "If animals could talk, which would be the rudest?",
    "What's the strangest dream you remember?",
    "If you were a ghost, who would you haunt and why?",
    "What's an irrational fear you have?",
    "If you could swap lives with anyone for a week, who?",
    "What's the weirdest thing in your search history?",
    "If you could communicate with one species, which one?",
    "What would be the worst superpower to actually have?",
    "If aliens visited Earth, what would confuse them most?",
    "What's a social norm you find bizarre?",
    "If you were reincarnated as an object, what would you want to be?",
    "What's the strangest compliment you've received?",
    "If you could delete one thing from existence, what?",
    "What's a shower thought that lives in your head rent-free?"
  ]
};

function seedDatabase() {
  console.log('🌱 Seeding database with starter questions...');

  let totalQuestions = 0;

  for (const [category, questions] of Object.entries(STARTER_QUESTIONS)) {
    console.log(`\n  📝 Adding ${category} questions...`);
    
    questions.forEach(text => {
      const questionId = uuidv4();
      db.createQuestion(questionId, text, category, false, null);
      totalQuestions++;
    });
    
    console.log(`     ✓ Added ${questions.length} ${category} questions`);
  }

  console.log(`\n✅ Database seeded with ${totalQuestions} questions!`);
  console.log('\nCategories:');
  Object.entries(STARTER_QUESTIONS).forEach(([category, questions]) => {
    console.log(`  - ${category}: ${questions.length} questions`);
  });
}

// Run seeding
try {
  seedDatabase();
  db.close();
  console.log('\n✨ Seeding complete!\n');
} catch (error) {
  console.error('❌ Seeding failed:', error);
  process.exit(1);
}