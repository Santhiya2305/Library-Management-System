// server.js - Main Express backend server for the Library Management System

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { run, get, all, withTransaction, initializeDatabase } = require('./database');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';

// Middleware to parse JSON request bodies
app.use(express.json());

// Serve static frontend files from the "public" directory
app.use(express.static(path.join(__dirname, 'public')));

// Simple health check route for Render deployment monitoring
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Helper to get today's date in YYYY-MM-DD format
function getTodayDate() {
  return new Date().toISOString().split('T')[0];
}

// Authentication middleware for protected API routes
async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (!token) {
      return res.status(401).json({ error: 'Unauthorized. Please log in first.' });
    }

    const session = await get('SELECT username FROM sessions WHERE token = ?', [token]);
    if (!session) {
      return res.status(401).json({ error: 'Session expired. Please log in again.' });
    }

    req.user = session;
    next();
  } catch (err) {
    console.error('Auth error:', err);
    res.status(500).json({ error: 'Authentication check failed.' });
  }
}

// ==================== AUTH ROUTES ====================

// Admin login
app.post('/api/login', async (req, res) => {
  try {
    const username = (req.body.username || '').trim();
    const password = (req.body.password || '').trim();

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const admin = await get(
      'SELECT id, username FROM admins WHERE username = ? AND password = ?',
      [username, password]
    );

    if (!admin) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const token = crypto.randomBytes(24).toString('hex');
    await run(
      'INSERT INTO sessions (token, username, created_at) VALUES (?, ?, ?)',
      [token, admin.username, new Date().toISOString()]
    );

    res.json({
      message: 'Login successful.',
      token,
      username: admin.username
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Failed to log in.' });
  }
});

// Admin logout
app.post('/api/logout', async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (token) {
      await run('DELETE FROM sessions WHERE token = ?', [token]);
    }

    res.json({ message: 'Logged out successfully.' });
  } catch (err) {
    console.error('Logout error:', err);
    res.status(500).json({ error: 'Failed to log out.' });
  }
});

// Check current logged-in admin
app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ username: req.user.username });
});

// ==================== DASHBOARD ROUTE ====================

app.get('/api/dashboard', requireAuth, async (req, res) => {
  try {
    const bookStats = await get(
      `SELECT
         COUNT(*) AS totalTitles,
         COALESCE(SUM(quantity), 0) AS totalBooks,
         COALESCE(SUM(available_quantity), 0) AS availableBooks
       FROM books`
    );

    const issueStats = await get(
      `SELECT COUNT(*) AS issuedBooks FROM issues WHERE status = 'Issued'`
    );

    const studentStats = await get(
      `SELECT COUNT(*) AS totalStudents FROM students`
    );

    const recentIssues = await all(
      `SELECT
         issues.id,
         issues.issue_date,
         issues.due_date,
         issues.return_date,
         issues.status,
         students.student_id,
         students.name AS student_name,
         books.book_id,
         books.title AS book_title
       FROM issues
       JOIN students ON issues.student_db_id = students.id
       JOIN books ON issues.book_db_id = books.id
       ORDER BY issues.id DESC
       LIMIT 5`
    );

    res.json({
      totalTitles: bookStats.totalTitles,
      totalBooks: bookStats.totalBooks,
      availableBooks: bookStats.availableBooks,
      issuedBooks: issueStats.issuedBooks,
      totalStudents: studentStats.totalStudents,
      recentIssues
    });
  } catch (err) {
    console.error('Dashboard error:', err);
    res.status(500).json({ error: 'Failed to load dashboard statistics.' });
  }
});

// ==================== BOOK ROUTES ====================

// Get all books (with optional search by title, author, or book_id)
app.get('/api/books', requireAuth, async (req, res) => {
  try {
    const search = (req.query.search || '').trim();
    let books;

    if (search) {
      const pattern = `%${search}%`;
      books = await all(
        `SELECT * FROM books
         WHERE title LIKE ? OR author LIKE ? OR book_id LIKE ?
         ORDER BY id DESC`,
        [pattern, pattern, pattern]
      );
    } else {
      books = await all('SELECT * FROM books ORDER BY id DESC');
    }

    res.json(books);
  } catch (err) {
    console.error('Get books error:', err);
    res.status(500).json({ error: 'Failed to load books.' });
  }
});

// Add a new book
app.post('/api/books', requireAuth, async (req, res) => {
  try {
    const bookId = (req.body.book_id || '').trim();
    const title = (req.body.title || '').trim();
    const author = (req.body.author || '').trim();
    const category = (req.body.category || '').trim();
    const quantity = Number(req.body.quantity);

    if (!bookId || !title || !author || !category) {
      return res.status(400).json({ error: 'Book ID, title, author, and category are required.' });
    }

    if (!Number.isInteger(quantity) || quantity < 1) {
      return res.status(400).json({ error: 'Quantity must be a whole number of at least 1.' });
    }

    const existing = await get('SELECT id FROM books WHERE book_id = ?', [bookId]);
    if (existing) {
      return res.status(400).json({ error: `Book ID "${bookId}" already exists.` });
    }

    const result = await run(
      `INSERT INTO books (book_id, title, author, category, quantity, available_quantity)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [bookId, title, author, category, quantity, quantity]
    );

    const createdBook = await get('SELECT * FROM books WHERE id = ?', [result.lastID]);
    res.status(201).json({ message: 'Book added successfully.', book: createdBook });
  } catch (err) {
    console.error('Add book error:', err);
    res.status(500).json({ error: 'Failed to add book.' });
  }
});

// Update an existing book
app.put('/api/books/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const bookId = (req.body.book_id || '').trim();
    const title = (req.body.title || '').trim();
    const author = (req.body.author || '').trim();
    const category = (req.body.category || '').trim();
    const newQuantity = Number(req.body.quantity);

    if (!bookId || !title || !author || !category) {
      return res.status(400).json({ error: 'Book ID, title, author, and category are required.' });
    }

    if (!Number.isInteger(newQuantity) || newQuantity < 1) {
      return res.status(400).json({ error: 'Quantity must be a whole number of at least 1.' });
    }

    const existingBook = await get('SELECT * FROM books WHERE id = ?', [id]);
    if (!existingBook) {
      return res.status(404).json({ error: 'Book not found.' });
    }

    // Check if another book already uses the same book_id
    const duplicate = await get('SELECT id FROM books WHERE book_id = ? AND id != ?', [bookId, id]);
    if (duplicate) {
      return res.status(400).json({ error: `Book ID "${bookId}" is already used by another book.` });
    }

    // Make sure total quantity is not set below the number of copies currently issued
    const currentlyIssued = existingBook.quantity - existingBook.available_quantity;
    if (newQuantity < currentlyIssued) {
      return res.status(400).json({
        error: `Cannot set quantity to ${newQuantity} because ${currentlyIssued} copy/copies are currently issued.`
      });
    }

    const newAvailable = newQuantity - currentlyIssued;

    await run(
      `UPDATE books
       SET book_id = ?, title = ?, author = ?, category = ?, quantity = ?, available_quantity = ?
       WHERE id = ?`,
      [bookId, title, author, category, newQuantity, newAvailable, id]
    );

    const updatedBook = await get('SELECT * FROM books WHERE id = ?', [id]);
    res.json({ message: 'Book updated successfully.', book: updatedBook });
  } catch (err) {
    console.error('Update book error:', err);
    res.status(500).json({ error: 'Failed to update book.' });
  }
});

// Delete a book
app.delete('/api/books/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const book = await get('SELECT * FROM books WHERE id = ?', [id]);
    if (!book) {
      return res.status(404).json({ error: 'Book not found.' });
    }

    const activeIssues = await get(
      `SELECT COUNT(*) AS count FROM issues WHERE book_db_id = ? AND status = 'Issued'`,
      [id]
    );

    if (activeIssues.count > 0) {
      return res.status(400).json({
        error: 'Cannot delete this book because some copies are currently issued to students.'
      });
    }

    // Remove past returned records for this book so foreign key constraint stays clean
    await run('DELETE FROM issues WHERE book_db_id = ?', [id]);
    await run('DELETE FROM books WHERE id = ?', [id]);

    res.json({ message: 'Book deleted successfully.' });
  } catch (err) {
    console.error('Delete book error:', err);
    res.status(500).json({ error: 'Failed to delete book.' });
  }
});

// ==================== STUDENT ROUTES ====================

// Get all students (with optional search)
app.get('/api/students', requireAuth, async (req, res) => {
  try {
    const search = (req.query.search || '').trim();
    let students;

    if (search) {
      const pattern = `%${search}%`;
      students = await all(
        `SELECT * FROM students
         WHERE name LIKE ? OR student_id LIKE ? OR department LIKE ? OR email LIKE ?
         ORDER BY id DESC`,
        [pattern, pattern, pattern, pattern]
      );
    } else {
      students = await all('SELECT * FROM students ORDER BY id DESC');
    }

    res.json(students);
  } catch (err) {
    console.error('Get students error:', err);
    res.status(500).json({ error: 'Failed to load students.' });
  }
});

// Add a new student
app.post('/api/students', requireAuth, async (req, res) => {
  try {
    const studentId = (req.body.student_id || '').trim();
    const name = (req.body.name || '').trim();
    const department = (req.body.department || '').trim();
    const email = (req.body.email || '').trim();

    if (!studentId || !name || !department || !email) {
      return res.status(400).json({ error: 'Student ID, name, department, and email are required.' });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const existing = await get('SELECT id FROM students WHERE student_id = ?', [studentId]);
    if (existing) {
      return res.status(400).json({ error: `Student ID "${studentId}" already exists.` });
    }

    const result = await run(
      'INSERT INTO students (student_id, name, department, email) VALUES (?, ?, ?, ?)',
      [studentId, name, department, email]
    );

    const createdStudent = await get('SELECT * FROM students WHERE id = ?', [result.lastID]);
    res.status(201).json({ message: 'Student added successfully.', student: createdStudent });
  } catch (err) {
    console.error('Add student error:', err);
    res.status(500).json({ error: 'Failed to add student.' });
  }
});

// Update an existing student
app.put('/api/students/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const studentId = (req.body.student_id || '').trim();
    const name = (req.body.name || '').trim();
    const department = (req.body.department || '').trim();
    const email = (req.body.email || '').trim();

    if (!studentId || !name || !department || !email) {
      return res.status(400).json({ error: 'Student ID, name, department, and email are required.' });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const existingStudent = await get('SELECT * FROM students WHERE id = ?', [id]);
    if (!existingStudent) {
      return res.status(404).json({ error: 'Student not found.' });
    }

    const duplicate = await get('SELECT id FROM students WHERE student_id = ? AND id != ?', [studentId, id]);
    if (duplicate) {
      return res.status(400).json({ error: `Student ID "${studentId}" is already used by another student.` });
    }

    await run(
      'UPDATE students SET student_id = ?, name = ?, department = ?, email = ? WHERE id = ?',
      [studentId, name, department, email, id]
    );

    const updatedStudent = await get('SELECT * FROM students WHERE id = ?', [id]);
    res.json({ message: 'Student updated successfully.', student: updatedStudent });
  } catch (err) {
    console.error('Update student error:', err);
    res.status(500).json({ error: 'Failed to update student.' });
  }
});

// Delete a student
app.delete('/api/students/:id', requireAuth, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const student = await get('SELECT * FROM students WHERE id = ?', [id]);
    if (!student) {
      return res.status(404).json({ error: 'Student not found.' });
    }

    const activeIssues = await get(
      `SELECT COUNT(*) AS count FROM issues WHERE student_db_id = ? AND status = 'Issued'`,
      [id]
    );

    if (activeIssues.count > 0) {
      return res.status(400).json({
        error: 'Cannot delete this student because they still have unreturned books.'
      });
    }

    await run('DELETE FROM issues WHERE student_db_id = ?', [id]);
    await run('DELETE FROM students WHERE id = ?', [id]);

    res.json({ message: 'Student deleted successfully.' });
  } catch (err) {
    console.error('Delete student error:', err);
    res.status(500).json({ error: 'Failed to delete student.' });
  }
});

// ==================== ISSUE & RETURN ROUTES ====================

// Get all issue records (optional ?status=Issued or ?status=Returned)
app.get('/api/issues', requireAuth, async (req, res) => {
  try {
    const status = (req.query.status || '').trim();
    let sql = `
      SELECT
        issues.id,
        issues.student_db_id,
        issues.book_db_id,
        issues.issue_date,
        issues.due_date,
        issues.return_date,
        issues.status,
        students.student_id,
        students.name AS student_name,
        students.department,
        books.book_id,
        books.title AS book_title,
        books.author AS book_author
      FROM issues
      JOIN students ON issues.student_db_id = students.id
      JOIN books ON issues.book_db_id = books.id
    `;
    const params = [];

    if (status === 'Issued' || status === 'Returned') {
      sql += ' WHERE issues.status = ?';
      params.push(status);
    }

    sql += ' ORDER BY CASE WHEN issues.status = \'Issued\' THEN 0 ELSE 1 END, issues.id DESC';

    const rows = await all(sql, params);
    res.json(rows);
  } catch (err) {
    console.error('Get issues error:', err);
    res.status(500).json({ error: 'Failed to load issue records.' });
  }
});

// Issue a book to a student
app.post('/api/issues', requireAuth, async (req, res) => {
  try {
    const studentDbId = Number(req.body.student_db_id);
    const bookDbId = Number(req.body.book_db_id);
    const issueDate = (req.body.issue_date || '').trim();
    const dueDate = (req.body.due_date || '').trim();

    if (!studentDbId || !bookDbId || !issueDate || !dueDate) {
      return res.status(400).json({ error: 'Student, book, issue date, and due date are required.' });
    }

    if (dueDate < issueDate) {
      return res.status(400).json({ error: 'Due date cannot be earlier than the issue date.' });
    }

    const result = await withTransaction(async () => {
      const student = await get('SELECT * FROM students WHERE id = ?', [studentDbId]);
      if (!student) {
        return { status: 404, body: { error: 'Selected student was not found.' } };
      }

      const book = await get('SELECT * FROM books WHERE id = ?', [bookDbId]);
      if (!book) {
        return { status: 404, body: { error: 'Selected book was not found.' } };
      }

      if (book.available_quantity < 1) {
        return {
          status: 400,
          body: { error: `No copies of "${book.title}" are currently available.` }
        };
      }

      let transactionStarted = false;
      try {
        await run('BEGIN TRANSACTION');
        transactionStarted = true;

        // Decrease available_quantity safely (only if available_quantity > 0)
        const updateResult = await run(
          `UPDATE books
           SET available_quantity = available_quantity - 1
           WHERE id = ? AND available_quantity > 0`,
          [bookDbId]
        );

        if (updateResult.changes === 0) {
          await run('ROLLBACK');
          transactionStarted = false;
          return { status: 400, body: { error: 'No copies are available for this book.' } };
        }

        const insertResult = await run(
          `INSERT INTO issues (student_db_id, book_db_id, issue_date, due_date, status)
           VALUES (?, ?, ?, ?, 'Issued')`,
          [studentDbId, bookDbId, issueDate, dueDate]
        );

        await run('COMMIT');
        transactionStarted = false;

        const newIssue = await get('SELECT * FROM issues WHERE id = ?', [insertResult.lastID]);
        return {
          status: 201,
          body: {
            message: `Book "${book.title}" issued to ${student.name} successfully.`,
            issue: newIssue
          }
        };
      } catch (err) {
        if (transactionStarted) {
          await run('ROLLBACK').catch(() => {});
        }
        throw err;
      }
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    console.error('Issue book error:', err);
    res.status(500).json({ error: 'Failed to issue book.' });
  }
});

// Return an issued book
app.post('/api/issues/:id/return', requireAuth, async (req, res) => {
  try {
    const issueId = Number(req.params.id);
    const returnDate = getTodayDate();

    const result = await withTransaction(async () => {
      const issue = await get('SELECT * FROM issues WHERE id = ?', [issueId]);

      if (!issue) {
        return { status: 404, body: { error: 'Issue record not found.' } };
      }

      // Prevent returning the same book twice
      if (issue.status === 'Returned') {
        return { status: 400, body: { error: 'This book has already been returned.' } };
      }

      let transactionStarted = false;
      try {
        await run('BEGIN TRANSACTION');
        transactionStarted = true;

        const updateIssue = await run(
          `UPDATE issues
           SET status = 'Returned', return_date = ?
           WHERE id = ? AND status = 'Issued'`,
          [returnDate, issueId]
        );

        if (updateIssue.changes === 0) {
          await run('ROLLBACK');
          transactionStarted = false;
          return { status: 400, body: { error: 'This book has already been returned.' } };
        }

        await run(
          `UPDATE books
           SET available_quantity = MIN(quantity, available_quantity + 1)
           WHERE id = ?`,
          [issue.book_db_id]
        );

        await run('COMMIT');
        transactionStarted = false;

        return {
          status: 200,
          body: { message: 'Book returned successfully.', return_date: returnDate }
        };
      } catch (err) {
        if (transactionStarted) {
          await run('ROLLBACK').catch(() => {});
        }
        throw err;
      }
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    console.error('Return book error:', err);
    res.status(500).json({ error: 'Failed to return book.' });
  }
});

// Initialize SQLite database and start Express server
initializeDatabase()
  .then(() => {
    app.listen(PORT, HOST, () => {
      console.log(`Library Management System running on http://${HOST}:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize database:', err);
    process.exit(1);
  });
