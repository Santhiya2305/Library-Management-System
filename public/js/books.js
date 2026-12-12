// books.js - Handles adding, listing, searching, editing, and deleting books

let currentBooks = [];

// Load all books from backend (with optional search text)
async function loadBooks(searchTerm = '') {
  const tbody = document.getElementById('booksTableBody');
  try {
    const query = searchTerm ? `?search=${encodeURIComponent(searchTerm)}` : '';
    const books = await apiRequest(`/api/books${query}`);
    currentBooks = books;

    if (books.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-row">No books found.</td></tr>';
      return;
    }

    tbody.innerHTML = books
      .map((book) => {
        const availClass = book.available_quantity > 0 ? 'badge-available' : 'badge-empty';
        return `
          <tr>
            <td><strong>${escapeHtml(book.book_id)}</strong></td>
            <td>${escapeHtml(book.title)}</td>
            <td>${escapeHtml(book.author)}</td>
            <td>${escapeHtml(book.category)}</td>
            <td>${book.quantity}</td>
            <td><span class="badge ${availClass}">${book.available_quantity}</span></td>
            <td>
              <div class="action-buttons">
                <button type="button" class="btn btn-secondary btn-sm" onclick="startEditBook(${book.id})">Edit</button>
                <button type="button" class="btn btn-danger btn-sm" onclick="deleteBook(${book.id}, '${escapeHtml(book.title)}')">Delete</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

// Populate the form to edit a selected book
function startEditBook(id) {
  const book = currentBooks.find((item) => item.id === id);
  if (!book) return;

  hideAlert();
  document.getElementById('editBookDbId').value = book.id;
  document.getElementById('bookId').value = book.book_id;
  document.getElementById('title').value = book.title;
  document.getElementById('author').value = book.author;
  document.getElementById('category').value = book.category;
  document.getElementById('quantity').value = book.quantity;

  document.getElementById('bookFormTitle').textContent = `Edit Book (${book.book_id})`;
  document.getElementById('saveBookBtn').textContent = 'Update Book';
  document.getElementById('cancelBookEditBtn').style.display = 'inline-flex';

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Reset form back to "Add Book" mode
function resetBookForm() {
  document.getElementById('bookForm').reset();
  document.getElementById('editBookDbId').value = '';
  document.getElementById('quantity').value = 1;
  document.getElementById('bookFormTitle').textContent = 'Add New Book';
  document.getElementById('saveBookBtn').textContent = 'Add Book';
  document.getElementById('cancelBookEditBtn').style.display = 'none';
}

// Delete a book after confirmation
async function deleteBook(id, title) {
  if (!confirm(`Are you sure you want to delete "${title}"?`)) {
    return;
  }

  hideAlert();
  try {
    const result = await apiRequest(`/api/books/${id}`, { method: 'DELETE' });
    showAlert(result.message, 'success');

    // If user was editing the deleted book, reset the form
    if (Number(document.getElementById('editBookDbId').value) === id) {
      resetBookForm();
    }

    const searchValue = document.getElementById('bookSearchInput').value.trim();
    await loadBooks(searchValue);
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (document.body.dataset.page !== 'books') return;

  const bookForm = document.getElementById('bookForm');
  const cancelBtn = document.getElementById('cancelBookEditBtn');
  const searchInput = document.getElementById('bookSearchInput');
  const clearSearchBtn = document.getElementById('clearBookSearchBtn');

  // Initial load after auth token is verified
  if (getToken()) {
    loadBooks();
  }

  // Handle Add / Update form submit
  bookForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert();

    const editId = document.getElementById('editBookDbId').value;
    const payload = {
      book_id: document.getElementById('bookId').value.trim(),
      title: document.getElementById('title').value.trim(),
      author: document.getElementById('author').value.trim(),
      category: document.getElementById('category').value.trim(),
      quantity: Number(document.getElementById('quantity').value)
    };

    if (!payload.book_id || !payload.title || !payload.author || !payload.category) {
      showAlert('Please fill in all required book fields.', 'error');
      return;
    }

    if (!Number.isInteger(payload.quantity) || payload.quantity < 1) {
      showAlert('Quantity must be a whole number of at least 1.', 'error');
      return;
    }

    try {
      let result;
      if (editId) {
        result = await apiRequest(`/api/books/${editId}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
      } else {
        result = await apiRequest('/api/books', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
      }

      showAlert(result.message, 'success');
      resetBookForm();
      await loadBooks(searchInput.value.trim());
    } catch (err) {
      showAlert(err.message, 'error');
    }
  });

  cancelBtn.addEventListener('click', () => {
    hideAlert();
    resetBookForm();
  });

  // Search books by title or author as the user types
  searchInput.addEventListener('input', () => {
    loadBooks(searchInput.value.trim());
  });

  clearSearchBtn.addEventListener('click', () => {
    searchInput.value = '';
    loadBooks('');
  });
});
