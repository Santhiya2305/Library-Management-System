// database.js - Sets up SQLite database connection, tables, and sample data

const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();

// Use DB_PATH env var if provided (helpful for Render Persistent Disks), otherwise local database/library.db
const dbPath = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.join(__dirname, 'database', 'library.db');
const dbFolder = path.dirname(dbPath);

// Ensure the database directory exists
if (!fs.existsSync(dbFolder)) {
  fs.mkdirSync(dbFolder, { recursive: true });
}

// Open SQLite database (creates library.db automatically if it does not exist)
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Error connecting to SQLite database:', err.message);
  } else {
    console.log('Connected to SQLite database at:', dbPath);
  }
});

// Wait up to 5 seconds if SQLite is briefly busy with another query
db.configure('busyTimeout', 5000);

// Simple queue to prevent overlapping BEGIN TRANSACTION calls on the shared connection
let transactionQueue = Promise.resolve();
function withTransaction(fn) {
  const next = transactionQueue.then(fn, fn);
  transactionQueue = next.catch(() => {});
  return next;
}

// Helper functions to use async/await cleanly with sqlite3
function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) {
        reject(err);
      } else {
        resolve({ lastID: this.lastID, changes: this.changes });
      }
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) {
        reject(err);
      } else {
        resolve(row);
      }
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) {
        reject(err);
      } else {
        resolve(rows);
      }
    });
  });
}

// Create tables and seed initial data if the database is brand new
async function initializeDatabase() {
  await run('PRAGMA foreign_keys = ON');

  // Admin accounts table
  await run(`
    CREATE TABLE IF NOT EXISTS admins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL
    )
  `);

  // Simple login sessions table so login persists across server restarts
  await run(`
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);

  // Books table
  await run(`
    CREATE TABLE IF NOT EXISTS books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity >= 0),
      available_quantity INTEGER NOT NULL CHECK(available_quantity >= 0)
    )
  `);

  // Students table
  await run(`
    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      department TEXT NOT NULL,
      email TEXT NOT NULL
    )
  `);

  // Book issue and return records table
  await run(`
    CREATE TABLE IF NOT EXISTS issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_db_id INTEGER NOT NULL,
      book_db_id INTEGER NOT NULL,
      issue_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      return_date TEXT,
      status TEXT NOT NULL DEFAULT 'Issued',
      FOREIGN KEY (student_db_id) REFERENCES students(id),
      FOREIGN KEY (book_db_id) REFERENCES books(id)
    )
  `);

  // Metadata table to ensure sample data is only inserted once
  await run(`
    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);

  // Insert default admin if not present
  const existingAdmin = await get('SELECT id FROM admins WHERE username = ?', ['admin']);
  if (!existingAdmin) {
    await run('INSERT INTO admins (username, password) VALUES (?, ?)', ['admin', 'admin123']);
  }

  // Insert sample books, students, and one sample issue record on first run
  const seeded = await get('SELECT value FROM app_meta WHERE key = ?', ['sample_seeded']);
  if (!seeded) {
    const sampleBooks = [
      ['BK101', 'Introduction to Algorithms', 'Thomas H. Cormen', 'Computer Science', 5, 4],
      ['BK102', 'Clean Code', 'Robert C. Martin', 'Software Engineering', 4, 4],
      ['BK103', 'Database System Concepts', 'Abraham Silberschatz', 'Databases', 6, 5],
      ['BK104', 'JavaScript: The Good Parts', 'Douglas Crockford', 'Web Development', 3, 3],
      ['BK105', 'Computer Networking', 'James F. Kurose', 'Networking', 4, 4]
    ];

    for (const book of sampleBooks) {
      await run(
        `INSERT OR IGNORE INTO books (book_id, title, author, category, quantity, available_quantity)
         VALUES (?, ?, ?, ?, ?, ?)`,
        book
      );
    }

    const sampleStudents = [
      ['STU201', 'Aarav Sharma', 'Information Technology', 'aarav.sharma@college.edu'],
      ['STU202', 'Priya Patel', 'Computer Science', 'priya.patel@college.edu'],
      ['STU203', 'Rohan Verma', 'Information Technology', 'rohan.verma@college.edu'],
      ['STU204', 'Sneha Nair', 'Electronics', 'sneha.nair@college.edu']
    ];

    for (const student of sampleStudents) {
      await run(
        `INSERT OR IGNORE INTO students (student_id, name, department, email)
         VALUES (?, ?, ?, ?)`,
        student
      );
    }

    // Add 2 sample issued books matching the reduced available_quantity above (BK101 & BK103)
    const student1 = await get('SELECT id FROM students WHERE student_id = ?', ['STU201']);
    const student2 = await get('SELECT id FROM students WHERE student_id = ?', ['STU202']);
    const book1 = await get('SELECT id FROM books WHERE book_id = ?', ['BK101']);
    const book3 = await get('SELECT id FROM books WHERE book_id = ?', ['BK103']);

    const today = new Date();
    const formatDate = (d) => d.toISOString().split('T')[0];
    const issueDate = formatDate(today);
    const dueObj = new Date(today);
    dueObj.setDate(dueObj.getDate() + 14);
    const dueDate = formatDate(dueObj);

    if (student1 && book1) {
      await run(
        `INSERT INTO issues (student_db_id, book_db_id, issue_date, due_date, status)
         VALUES (?, ?, ?, ?, 'Issued')`,
        [student1.id, book1.id, issueDate, dueDate]
      );
    }
    if (student2 && book3) {
      await run(
        `INSERT INTO issues (student_db_id, book_db_id, issue_date, due_date, status)
         VALUES (?, ?, ?, ?, 'Issued')`,
        [student2.id, book3.id, issueDate, dueDate]
      );
    }

    await run('INSERT INTO app_meta (key, value) VALUES (?, ?)', ['sample_seeded', 'true']);
    console.log('Sample books, students, and issue records inserted.');
  }
}

module.exports = {
  db,
  run,
  get,
  all,
  withTransaction,
  initializeDatabase
};
