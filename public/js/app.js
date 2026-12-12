// app.js - Shared authentication, API helper, sidebar navigation, login, and dashboard logic

const TOKEN_KEY = 'lms_token';
const USERNAME_KEY = 'lms_username';

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

function getUsername() {
  return localStorage.getItem(USERNAME_KEY) || 'Admin';
}

function saveSession(token, username) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USERNAME_KEY, username);
}

function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USERNAME_KEY);
}

// Safely escape HTML characters before inserting text into table cells
function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Show a success or error alert message at the top of the page
function showAlert(message, type = 'success') {
  const alertBox = document.getElementById('alertBox');
  if (!alertBox) return;

  alertBox.textContent = message;
  alertBox.className = `alert show ${type === 'error' ? 'alert-error' : 'alert-success'}`;

  // Scroll up slightly so the user always sees the message
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function hideAlert() {
  const alertBox = document.getElementById('alertBox');
  if (!alertBox) return;
  alertBox.className = 'alert';
  alertBox.textContent = '';
}

// Helper function for making authenticated JSON API requests
async function apiRequest(url, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  const token = getToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(url, {
    ...options,
    headers
  });

  const data = await response.json().catch(() => ({}));

  if (response.status === 401 && document.body.dataset.page !== 'login') {
    clearSession();
    window.location.href = '/login.html';
    throw new Error(data.error || 'Session expired.');
  }

  if (!response.ok) {
    throw new Error(data.error || 'Something went wrong.');
  }

  return data;
}

// Setup mobile sidebar drawer toggle
function setupSidebar() {
  const menuToggle = document.getElementById('menuToggle');
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebarBackdrop');

  if (menuToggle && sidebar && backdrop) {
    menuToggle.addEventListener('click', () => {
      sidebar.classList.toggle('open');
      backdrop.classList.toggle('open');
    });

    backdrop.addEventListener('click', () => {
      sidebar.classList.remove('open');
      backdrop.classList.remove('open');
    });
  }
}

// Setup logout button
function setupLogout() {
  const logoutBtn = document.getElementById('logoutBtn');
  if (!logoutBtn) return;

  logoutBtn.addEventListener('click', async () => {
    try {
      await apiRequest('/api/logout', { method: 'POST' });
    } catch (err) {
      // Ignore network errors during logout and clear local session anyway
    }
    clearSession();
    window.location.href = '/login.html';
  });
}

// Handle login page form submission
function initLoginPage() {
  const existingToken = getToken();
  if (existingToken) {
    // Verify if token is still valid before redirecting
    fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${existingToken}` }
    })
      .then((res) => {
        if (res.ok) {
          window.location.href = '/index.html';
        } else {
          clearSession();
        }
      })
      .catch(() => {});
  }

  const loginForm = document.getElementById('loginForm');
  const loginBtn = document.getElementById('loginBtn');

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert();

    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value.trim();

    if (!username || !password) {
      showAlert('Please enter both username and password.', 'error');
      return;
    }

    loginBtn.disabled = true;
    loginBtn.textContent = 'Logging in...';

    try {
      const result = await apiRequest('/api/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });

      saveSession(result.token, result.username);
      window.location.href = '/index.html';
    } catch (err) {
      showAlert(err.message, 'error');
      loginBtn.disabled = false;
      loginBtn.textContent = 'Login';
    }
  });
}

// Verify admin login on protected pages
async function verifyAuth() {
  const token = getToken();
  if (!token) {
    window.location.href = '/login.html';
    return false;
  }

  try {
    const user = await apiRequest('/api/auth/me');
    const adminBadge = document.getElementById('adminBadge');
    if (adminBadge) {
      adminBadge.textContent = `Logged in: ${user.username || getUsername()}`;
    }
    return true;
  } catch (err) {
    clearSession();
    window.location.href = '/login.html';
    return false;
  }
}

// Load dashboard statistics and recent issues
async function loadDashboard() {
  try {
    const data = await apiRequest('/api/dashboard');

    document.getElementById('totalBooks').textContent = data.totalBooks;
    document.getElementById('totalTitles').textContent = `${data.totalTitles} distinct book titles`;
    document.getElementById('availableBooks').textContent = data.availableBooks;
    document.getElementById('issuedBooks').textContent = data.issuedBooks;
    document.getElementById('totalStudents').textContent = data.totalStudents;

    const tbody = document.getElementById('recentIssuesBody');
    if (!data.recentIssues || data.recentIssues.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-row">No book issue records found yet.</td></tr>';
      return;
    }

    tbody.innerHTML = data.recentIssues
      .map((item) => {
        const badgeClass = item.status === 'Returned' ? 'badge-returned' : 'badge-issued';
        return `
          <tr>
            <td>${escapeHtml(item.student_name)} (${escapeHtml(item.student_id)})</td>
            <td>${escapeHtml(item.book_title)} (${escapeHtml(item.book_id)})</td>
            <td>${escapeHtml(item.issue_date)}</td>
            <td>${escapeHtml(item.due_date)}</td>
            <td><span class="badge ${badgeClass}">${escapeHtml(item.status)}</span></td>
          </tr>
        `;
      })
      .join('');
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

// Initialize page behavior on load
document.addEventListener('DOMContentLoaded', async () => {
  const page = document.body.dataset.page;

  if (page === 'login') {
    initLoginPage();
    return;
  }

  setupSidebar();
  setupLogout();

  const ok = await verifyAuth();
  if (!ok) return;

  if (page === 'dashboard') {
    await loadDashboard();
  }
});
