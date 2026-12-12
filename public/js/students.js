// students.js - Handles adding, listing, searching, editing, and deleting students

let currentStudents = [];

// Load all students from backend (with optional search text)
async function loadStudents(searchTerm = '') {
  const tbody = document.getElementById('studentsTableBody');
  try {
    const query = searchTerm ? `?search=${encodeURIComponent(searchTerm)}` : '';
    const students = await apiRequest(`/api/students${query}`);
    currentStudents = students;

    if (students.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-row">No students found.</td></tr>';
      return;
    }

    tbody.innerHTML = students
      .map((student) => {
        return `
          <tr>
            <td><strong>${escapeHtml(student.student_id)}</strong></td>
            <td>${escapeHtml(student.name)}</td>
            <td>${escapeHtml(student.department)}</td>
            <td>${escapeHtml(student.email)}</td>
            <td>
              <div class="action-buttons">
                <button type="button" class="btn btn-secondary btn-sm" onclick="startEditStudent(${student.id})">Edit</button>
                <button type="button" class="btn btn-danger btn-sm" onclick="deleteStudent(${student.id}, '${escapeHtml(student.name)}')">Delete</button>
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

// Populate the form to edit a selected student
function startEditStudent(id) {
  const student = currentStudents.find((item) => item.id === id);
  if (!student) return;

  hideAlert();
  document.getElementById('editStudentDbId').value = student.id;
  document.getElementById('studentId').value = student.student_id;
  document.getElementById('studentName').value = student.name;
  document.getElementById('department').value = student.department;
  document.getElementById('email').value = student.email;

  document.getElementById('studentFormTitle').textContent = `Edit Student (${student.student_id})`;
  document.getElementById('saveStudentBtn').textContent = 'Update Student';
  document.getElementById('cancelStudentEditBtn').style.display = 'inline-flex';

  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Reset form back to "Add Student" mode
function resetStudentForm() {
  document.getElementById('studentForm').reset();
  document.getElementById('editStudentDbId').value = '';
  document.getElementById('studentFormTitle').textContent = 'Add New Student';
  document.getElementById('saveStudentBtn').textContent = 'Add Student';
  document.getElementById('cancelStudentEditBtn').style.display = 'none';
}

// Delete a student after confirmation
async function deleteStudent(id, name) {
  if (!confirm(`Are you sure you want to delete student "${name}"?`)) {
    return;
  }

  hideAlert();
  try {
    const result = await apiRequest(`/api/students/${id}`, { method: 'DELETE' });
    showAlert(result.message, 'success');

    if (Number(document.getElementById('editStudentDbId').value) === id) {
      resetStudentForm();
    }

    const searchValue = document.getElementById('studentSearchInput').value.trim();
    await loadStudents(searchValue);
  } catch (err) {
    showAlert(err.message, 'error');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  if (document.body.dataset.page !== 'students') return;

  const studentForm = document.getElementById('studentForm');
  const cancelBtn = document.getElementById('cancelStudentEditBtn');
  const searchInput = document.getElementById('studentSearchInput');
  const clearSearchBtn = document.getElementById('clearStudentSearchBtn');

  if (getToken()) {
    loadStudents();
  }

  // Handle Add / Update student form submit
  studentForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert();

    const editId = document.getElementById('editStudentDbId').value;
    const payload = {
      student_id: document.getElementById('studentId').value.trim(),
      name: document.getElementById('studentName').value.trim(),
      department: document.getElementById('department').value.trim(),
      email: document.getElementById('email').value.trim()
    };

    if (!payload.student_id || !payload.name || !payload.department || !payload.email) {
      showAlert('Please fill in all required student fields.', 'error');
      return;
    }

    try {
      let result;
      if (editId) {
        result = await apiRequest(`/api/students/${editId}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
      } else {
        result = await apiRequest('/api/students', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
      }

      showAlert(result.message, 'success');
      resetStudentForm();
      await loadStudents(searchInput.value.trim());
    } catch (err) {
      showAlert(err.message, 'error');
    }
  });

  cancelBtn.addEventListener('click', () => {
    hideAlert();
    resetStudentForm();
  });

  searchInput.addEventListener('input', () => {
    loadStudents(searchInput.value.trim());
  });

  clearSearchBtn.addEventListener('click', () => {
    searchInput.value = '';
    loadStudents('');
  });
});
