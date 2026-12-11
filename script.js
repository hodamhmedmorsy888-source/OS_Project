// ===== Setup =====
const STORAGE_KEY = 'taskManager.tasks';
const THEME_KEY = 'taskManager.theme';
const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

let tasks = loadTasks();
let filter = 'all';
let searchText = '';
let sortBy = 'manual';
let editingId = null;
let undoSnapshot = null;
let toastTimer = null;
let dragId = null;
let selectedDue = '';
let calMonth = new Date();

const $ = (id) => document.getElementById(id);
const form = $('taskForm');
const list = $('taskList');

// ===== Storage =====
function loadTasks() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
  } catch {
    return [];
  }
}

function saveTasks() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
}

// ===== Helpers =====
function toISO(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function todayStr() {
  return toISO(new Date());
}

function isOverdue(task) {
  return !task.done && task.due && task.due < todayStr();
}

function escapeHTML(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function formatDue(due) {
  if (!due) return '';
  const diff = Math.round((new Date(due) - new Date(todayStr())) / 86400000);
  if (diff === 0) return 'Due today';
  if (diff === 1) return 'Due tomorrow';
  if (diff === -1) return '1 day overdue';
  if (diff < 0) return `${-diff} days overdue`;
  return 'Due ' + new Date(due + 'T00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// ===== Custom date picker =====
function setDue(value) {
  selectedDue = value;
  $('dateLabel').textContent = value
    ? new Date(value + 'T00:00').toLocaleDateString('en-GB', {
        weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'
      })
    : 'No due date';
  $('dateBtn').classList.toggle('has-date', Boolean(value));
}

function renderCalendar() {
  const year = calMonth.getFullYear();
  const month = calMonth.getMonth();
  $('calTitle').textContent = `${MONTHS[month]} ${year}`;

  const firstDay = (new Date(year, month, 1).getDay() + 6) % 7; // week starts Monday
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const today = todayStr();

  let html = '<span></span>'.repeat(firstDay);
  for (let day = 1; day <= daysInMonth; day++) {
    const iso = toISO(new Date(year, month, day));
    const classes = [];
    if (iso === today) classes.push('today');
    if (iso === selectedDue) classes.push('selected');
    html += `<button type="button" class="${classes.join(' ')}" data-date="${iso}">${day}</button>`;
  }
  $('calDates').innerHTML = html;
}

function closeCalendar() {
  $('calendar').classList.add('hidden');
}

$('dateBtn').addEventListener('click', () => {
  const calendar = $('calendar');
  if (calendar.classList.contains('hidden')) {
    const base = selectedDue ? new Date(selectedDue + 'T00:00') : new Date();
    calMonth = new Date(base.getFullYear(), base.getMonth(), 1);
    renderCalendar();
  }
  calendar.classList.toggle('hidden');
});

$('prevMonth').addEventListener('click', () => {
  calMonth.setMonth(calMonth.getMonth() - 1);
  renderCalendar();
});

$('nextMonth').addEventListener('click', () => {
  calMonth.setMonth(calMonth.getMonth() + 1);
  renderCalendar();
});

$('calDates').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-date]');
  if (!btn) return;
  setDue(btn.dataset.date);
  closeCalendar();
});

$('calQuick').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-quick]');
  if (!btn) return;
  if (btn.dataset.quick === 'clear') {
    setDue('');
  } else {
    const d = new Date();
    d.setDate(d.getDate() + Number(btn.dataset.quick));
    setDue(toISO(d));
  }
  closeCalendar();
});

// close the calendar when clicking anywhere outside it
document.addEventListener('click', (e) => {
  if (!$('datePicker').contains(e.target)) closeCalendar();
});

// ===== Filtering & sorting =====
function getVisibleTasks() {
  const q = searchText.toLowerCase();

  let result = tasks.filter((t) => {
    if (filter === 'active' && t.done) return false;
    if (filter === 'done' && !t.done) return false;
    if (filter === 'overdue' && !isOverdue(t)) return false;
    if (!q) return true;
    return (
      t.title.toLowerCase().includes(q) ||
      (t.desc || '').toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q)
    );
  });

  if (sortBy === 'due') {
    result = [...result].sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  } else if (sortBy === 'priority') {
    result = [...result].sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
  } else if (sortBy === 'newest') {
    result = [...result].sort((a, b) => b.created - a.created);
  }
  return result;
}

// ===== Rendering =====
function render() {
  const visible = getVisibleTasks();
  const canDrag = sortBy === 'manual';

  list.innerHTML = visible.map((t) => `
    <li class="task p-${t.priority} ${t.done ? 'done' : ''} ${isOverdue(t) ? 'overdue' : ''}"
        data-id="${t.id}" draggable="${canDrag}">
      <button class="check" data-action="toggle" aria-label="Mark as ${t.done ? 'not done' : 'done'}">
        ${t.done ? '✓' : ''}
      </button>
      <div class="body">
        <p class="t-title">${escapeHTML(t.title)}</p>
        ${t.desc ? `<p class="t-desc">${escapeHTML(t.desc)}</p>` : ''}
        <div class="meta">
          <span>${escapeHTML(t.category)}</span>
          <span class="prio">${t.priority}</span>
          ${t.due ? `<span class="due">${formatDue(t.due)}</span>` : ''}
        </div>
      </div>
      <div class="actions">
        <button class="icon-btn small" data-action="edit" aria-label="Edit task">✏️</button>
        <button class="icon-btn small" data-action="delete" aria-label="Delete task">🗑️</button>
      </div>
    </li>
  `).join('');

  $('empty').classList.toggle('hidden', visible.length > 0);
  updateStats();
}

function updateStats() {
  const total = tasks.length;
  const done = tasks.filter((t) => t.done).length;
  const overdue = tasks.filter(isOverdue).length;
  const pct = total ? Math.round((done / total) * 100) : 0;

  $('statTotal').textContent = total;
  $('statActive').textContent = total - done;
  $('statDone').textContent = done;
  $('statOverdue').textContent = overdue;
  $('progressText').textContent = `${done} of ${total} done`;
  $('progressPct').textContent = pct + '%';
  $('progressFill').style.width = pct + '%';
}

// ===== Add / Edit =====
function resetForm() {
  form.reset();
  $('priority').value = 'medium';
  setDue('');
  closeCalendar();
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const title = $('title').value.trim();
  if (!title) return;

  const data = {
    title,
    desc: $('desc').value.trim(),
    priority: $('priority').value,
    category: $('category').value,
    due: selectedDue
  };

  if (editingId) {
    const task = tasks.find((t) => t.id === editingId);
    if (task) Object.assign(task, data);
    showToast('Task updated');
    stopEditing();
  } else {
    tasks.unshift({ id: makeId(), done: false, created: Date.now(), ...data });
    resetForm();
  }

  saveTasks();
  render();
  $('title').focus();
});

function startEditing(task) {
  editingId = task.id;
  $('title').value = task.title;
  $('desc').value = task.desc || '';
  $('priority').value = task.priority;
  $('category').value = task.category;
  setDue(task.due || '');
  $('submitBtn').textContent = 'Save changes';
  $('cancelEdit').classList.remove('hidden');
  form.classList.add('editing');
  form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('title').focus();
}

function stopEditing() {
  editingId = null;
  resetForm();
  $('submitBtn').textContent = 'Add task';
  $('cancelEdit').classList.add('hidden');
  form.classList.remove('editing');
}

$('cancelEdit').addEventListener('click', stopEditing);

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('calendar').classList.contains('hidden')) closeCalendar();
  else if (editingId) stopEditing();
});

// ===== Task actions (toggle / edit / delete) =====
list.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;

  const id = btn.closest('.task').dataset.id;
  const task = tasks.find((t) => t.id === id);
  if (!task) return;

  const action = btn.dataset.action;

  if (action === 'toggle') {
    task.done = !task.done;
  } else if (action === 'edit') {
    startEditing(task);
    return;
  } else if (action === 'delete') {
    undoSnapshot = tasks.slice();
    tasks = tasks.filter((t) => t.id !== id);
    if (editingId === id) stopEditing();
    showToast('Task deleted', true);
  }

  saveTasks();
  render();
});

$('clearDone').addEventListener('click', () => {
  const doneCount = tasks.filter((t) => t.done).length;
  if (!doneCount) return showToast('No completed tasks to clear');
  undoSnapshot = tasks.slice();
  tasks = tasks.filter((t) => !t.done);
  saveTasks();
  render();
  showToast(`Cleared ${doneCount} completed task${doneCount > 1 ? 's' : ''}`, true);
});

// ===== Toast + Undo =====
function showToast(message, withUndo = false) {
  $('toastMsg').textContent = message;
  $('undoBtn').classList.toggle('hidden', !withUndo);
  $('toast').classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.add('hidden'), 4000);
}

$('undoBtn').addEventListener('click', () => {
  if (!undoSnapshot) return;
  tasks = undoSnapshot;
  undoSnapshot = null;
  saveTasks();
  render();
  $('toast').classList.add('hidden');
});

// ===== Filters, search, sort =====
$('filters').addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  document.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
  chip.classList.add('active');
  filter = chip.dataset.filter;
  render();
});

$('search').addEventListener('input', (e) => {
  searchText = e.target.value.trim();
  render();
});

$('sort').addEventListener('change', (e) => {
  sortBy = e.target.value;
  render();
});

// ===== Drag & drop reordering =====
list.addEventListener('dragstart', (e) => {
  const li = e.target.closest('.task');
  if (!li) return;
  dragId = li.dataset.id;
  li.classList.add('dragging');
});

list.addEventListener('dragend', () => {
  dragId = null;
  document.querySelectorAll('.task').forEach((li) => li.classList.remove('dragging', 'drag-over'));
});

list.addEventListener('dragover', (e) => {
  if (!dragId) return;
  e.preventDefault();
  const target = e.target.closest('.task');
  document.querySelectorAll('.drag-over').forEach((li) => li.classList.remove('drag-over'));
  if (target && target.dataset.id !== dragId) target.classList.add('drag-over');
});

list.addEventListener('drop', (e) => {
  e.preventDefault();
  const target = e.target.closest('.task');
  if (!target || !dragId || target.dataset.id === dragId) return;

  const fromIndex = tasks.findIndex((t) => t.id === dragId);
  const [moved] = tasks.splice(fromIndex, 1);
  const toIndex = tasks.findIndex((t) => t.id === target.dataset.id);
  tasks.splice(toIndex, 0, moved);

  saveTasks();
  render();
});

// ===== Theme =====
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('themeBtn').textContent = theme === 'dark' ? '☀️' : '🌙';
}

$('themeBtn').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem(THEME_KEY, next);
  applyTheme(next);
});

// ===== Init =====
const savedTheme = localStorage.getItem(THEME_KEY);
applyTheme(savedTheme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));

$('today').textContent = new Date().toLocaleDateString('en-GB', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
});

setDue('');
render();