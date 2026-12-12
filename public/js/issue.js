// issue.js - Handles Book Issue page (issue.html) and Book Return page (returns.html)

// Helper to get YYYY-MM-DD date string with optional offset in days
function getDateString(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return date.toISOString().split('T')[0];
}

// ==================== ISSUE BOOK PAGE ====================

async function loadIssueDropdowns() {
  const studentSelect = document.getElementById('issueStudentSelect');
  const bookSelect = document.getElementById('issueBookSelect');

  try {
    const [students, books] = await Promise.all([
      apiRequest('/api/students'),
      apiRequest('/api/books')
    ]);

    studentSelect.innerHTML = '<option value="">-- Select Student --</option>';
    students.forEach((student) => {
      const option = document.createElement('option');
      option.value = student.id;
      option.textContent = `${student.name} (${student.student_id} - ${student.department})`;
      studentSelect.appendChild(option);
    });

    bookSelect.innerHTML = '<option value="">-- Select Book --</option>';
    books.forEach((book) => {
      const option = document.createElement('option');
      option.value = book.id;
      if (book.available_quantity < 1) {
        option.disabled = true;
        option.textContent = `${book.title} (${book.book_id}) - Out of stock (0 available)`;
      } else {
        option.textContent = `${book.title} (${book.book_id}) - ${book.available_quantity} available`;
      }
      bookSelect.appendChild(option);
    });
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

async function loadActiveIssuesTable() {
  const tbody = document.getElementById('activeIssuesTableBody');
  if (!tbody) return;

  try {
    const records = await apiRequest('/api/issues?status=Issued');
    if (records.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-row">No books are currently issued.</td></tr>';
      return;
    }

    tbody.innerHTML = records
      .map((item) => {
        return `
          <tr>
            <td><strong>${escapeHtml(item.student_id)}</strong></td>
            <td>${escapeHtml(item.student_name)}</td>
            <td><strong>${escapeHtml(item.book_id)}</strong></td>
            <td>${escapeHtml(item.book_title)}</td>
            <td>${escapeHtml(item.issue_date)}</td>
            <td>${escapeHtml(item.due_date)}</td>
            <td><span class="badge badge-issued">${escapeHtml(item.status)}</span></td>
          </tr>
        `;
      })
      .join('');
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

function initIssuePage() {
  const issueForm = document.getElementById('issueForm');
  const issueDateInput = document.getElementById('issueDate');
  const dueDateInput = document.getElementById('dueDate');

  // Set default dates: today and 14 days later
  issueDateInput.value = getDateString(0);
  dueDateInput.value = getDateString(14);

  if (getToken()) {
    loadIssueDropdowns();
    loadActiveIssuesTable();
  }

  issueForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert();

    const studentDbId = Number(document.getElementById('issueStudentSelect').value);
    const bookDbId = Number(document.getElementById('issueBookSelect').value);
    const issueDate = issueDateInput.value;
    const dueDate = dueDateInput.value;

    if (!studentDbId || !bookDbId || !issueDate || !dueDate) {
      showAlert('Please select a student, select a book, and enter both dates.', 'error');
      return;
    }

    if (dueDate < issueDate) {
      showAlert('Due date cannot be earlier than the issue date.', 'error');
      return;
    }

    const issueBtn = document.getElementById('issueBookBtn');
    issueBtn.disabled = true;
    issueBtn.textContent = 'Issuing...';

    try {
      const result = await apiRequest('/api/issues', {
        method: 'POST',
        body: JSON.stringify({
          student_db_id: studentDbId,
          book_db_id: bookDbId,
          issue_date: issueDate,
          due_date: dueDate
        })
      });

      showAlert(result.message, 'success');
      issueForm.reset();
      issueDateInput.value = getDateString(0);
      dueDateInput.value = getDateString(14);

      await loadIssueDropdowns();
      await loadActiveIssuesTable();
    } catch (err) {
      showAlert(err.message, 'error');
    } finally {
      issueBtn.disabled = false;
      issueBtn.textContent = 'Issue Book';
    }
  });
}

// ==================== RETURN BOOK PAGE ====================

async function loadReturnsTable() {
  const tbody = document.getElementById('returnsTableBody');
  const filterSelect = document.getElementById('issueStatusFilter');
  if (!tbody) return;

  try {
    const status = filterSelect ? filterSelect.value : '';
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    const records = await apiRequest(`/api/issues${query}`);

    if (records.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-row">No matching book issue records found.</td></tr>';
      return;
    }

    tbody.innerHTML = records
      .map((item) => {
        const isReturned = item.status === 'Returned';
        const badgeClass = isReturned ? 'badge-returned' : 'badge-issued';
        const actionCell = isReturned
          ? '<button type="button" class="btn btn-secondary btn-sm" disabled>Returned</button>'
          : `<button type="button" class="btn btn-success btn-sm" onclick="returnBook(${item.id}, '${escapeHtml(item.book_title)}')">Return Book</button>`;

        return `
          <tr>
            <td>${escapeHtml(item.student_name)} (${escapeHtml(item.student_id)})</td>
            <td>${escapeHtml(item.book_title)} (${escapeHtml(item.book_id)})</td>
            <td>${escapeHtml(item.issue_date)}</td>
            <td>${escapeHtml(item.due_date)}</td>
            <td>${item.return_date ? escapeHtml(item.return_date) : '-'}</td>
            <td><span class="badge ${badgeClass}">${escapeHtml(item.status)}</span></td>
            <td>${actionCell}</td>
          </tr>
        `;
      })
      .join('');
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

async function returnBook(issueId, bookTitle) {
  if (!confirm(`Confirm returning "${bookTitle}"?`)) {
    return;
  }

  hideAlert();
  try {
    const result = await apiRequest(`/api/issues/${issueId}/return`, {
      method: 'POST'
    });
    showAlert(result.message, 'success');
    await loadReturnsTable();
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

function initReturnsPage() {
  const filterSelect = document.getElementById('issueStatusFilter');

  if (getToken()) {
    loadReturnsTable();
  }

  if (filterSelect) {
    filterSelect.addEventListener('change', loadReturnsTable);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const page = document.body.dataset.page;
  if (page === 'issue') {
    initIssuePage();
  } else if (page === 'returns') {
    initReturnsPage();
  }
});
