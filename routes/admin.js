const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { requireRole } = require('../middleware/auth');
const { getKitItems, LEVELS, levelFor, recommendationsFor } = require('../utils/scoring');
const { getHouseholdHistory, getRecentActivity } = require('../utils/audit');

const router = express.Router();
router.use(requireRole('staff', 'admin'));

function allHouseholdsWithAssessment() {
  return db
    .prepare(
      `SELECT h.*, a.score as score, a.status as status, a.id as assessment_id
       FROM households h LEFT JOIN assessments a ON a.household_id = h.id`
    )
    .all()
    .map((h) => ({ ...h, score: h.score || 0, status: h.status || 'not_started' }));
}

function levelBreakdownFor(households) {
  const total = households.length || 1;
  return LEVELS.filter((l) => l.signal > 0 || households.some((h) => h.score === 0)).map((lv) => {
    const count = households.filter((h) => levelFor(h.score).signal === lv.signal).length;
    return { ...lv, count, pct: Math.round((count / total) * 100) };
  });
}

router.get('/', (req, res) => {
  const households = allHouseholdsWithAssessment();
  const completed = households.filter((h) => h.status === 'completed');
  const avgScore = completed.length
    ? Math.round(completed.reduce((s, h) => s + h.score, 0) / completed.length)
    : 0;
  const needsAssistance = households.filter((h) => h.status === 'completed' && h.score <= 40).length;

  const barangayMap = {};
  households.forEach((h) => {
    if (!h.barangay) return;
    if (!barangayMap[h.barangay]) barangayMap[h.barangay] = [];
    barangayMap[h.barangay].push(h.score);
  });
  const byBarangay = Object.entries(barangayMap).map(([barangay, scores]) => ({
    barangay,
    count: scores.length,
    avg: Math.round(scores.reduce((a, b) => a + b, 0) / scores.length),
  }));

  const priorityHouseholds = households
    .filter((h) => h.status === 'completed' && h.score <= 40)
    .sort((a, b) => a.score - b.score)
    .slice(0, 8);

  res.render('admin/dashboard', {
    user: req.session.user,
    stats: { totalHouseholds: households.length, completed: completed.length, avgScore, needsAssistance },
    byBarangay,
    levelBreakdown: levelBreakdownFor(households),
    priorityHouseholds,
    recentActivity: getRecentActivity(10),
  });
});

router.get('/households', (req, res) => {
  let households = allHouseholdsWithAssessment();
  const { q, barangay, status, level } = req.query;

  if (q) {
    const needle = q.toLowerCase();
    households = households.filter(
      (h) =>
        (h.household_code || '').toLowerCase().includes(needle) ||
        (h.head_of_household || '').toLowerCase().includes(needle) ||
        (h.address || '').toLowerCase().includes(needle)
    );
  }
  if (barangay) households = households.filter((h) => h.barangay === barangay);
  if (status) households = households.filter((h) => h.status === status);
  if (level) {
    const ranges = { low: [0, 40], fair: [41, 60], good: [61, 80], high: [81, 100] };
    const [min, max] = ranges[level] || [0, 100];
    households = households.filter((h) => h.score >= min && h.score <= max);
  }

  households = households.map((h) => ({ ...h, levelColor: levelFor(h.score).color }));

  const barangays = [...new Set(allHouseholdsWithAssessment().map((h) => h.barangay).filter(Boolean))].sort();

  res.render('admin/households', {
    user: req.session.user,
    households,
    barangays,
    query: req.query,
  });
});

router.get('/households/:id', (req, res) => {
  const household = db.prepare('SELECT * FROM households WHERE id = ?').get(req.params.id);
  if (!household) {
    req.flash('error', 'Household not found.');
    return res.redirect('/admin/households');
  }
  let assessment = db.prepare('SELECT * FROM assessments WHERE household_id = ?').get(household.id);
  if (!assessment) assessment = { score: 0, status: 'not_started', kit_items: '[]' };

  let selectedKit = [];
  try {
    selectedKit = JSON.parse(assessment.kit_items || '[]');
  } catch (e) {}

  res.render('admin/household-detail', {
    user: req.session.user,
    household,
    assessment,
    level: levelFor(assessment.score || 0),
    kitItems: getKitItems(),
    selectedKit,
    recs: recommendationsFor(assessment),
    history: getHouseholdHistory(household.id),
  });
});

router.get('/reports', (req, res) => {
  const households = allHouseholdsWithAssessment();
  const completed = households.filter((h) => h.status === 'completed');
  const avgScore = completed.length
    ? Math.round(completed.reduce((s, h) => s + h.score, 0) / completed.length)
    : 0;
  const completionRate = households.length ? Math.round((completed.length / households.length) * 100) : 0;

  res.render('admin/reports', {
    user: req.session.user,
    summary: { totalHouseholds: households.length, completionRate, avgScore },
    levelBreakdown: levelBreakdownFor(households),
  });
});

router.get('/reports/export.csv', (req, res) => {
  const households = allHouseholdsWithAssessment();
  const rows = [
    ['Household ID', 'Head of Household', 'Barangay', 'Members', 'Contact', 'Status', 'Score', 'Preparedness Level'],
  ];
  households.forEach((h) => {
    rows.push([
      h.household_code,
      h.head_of_household,
      h.barangay,
      h.num_members,
      h.contact_number,
      h.status,
      h.score,
      levelFor(h.score).label,
    ]);
  });
  const csv = rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="readyph-preparedness-report.csv"');
  res.send(csv);
});

// Admin-only user management
router.get('/users', requireRole('admin'), (req, res) => {
  const users = db.prepare('SELECT id, username, full_name, role FROM users ORDER BY role, full_name').all();
  res.render('admin/users', { user: req.session.user, users });
});

router.post('/users', requireRole('admin'), (req, res) => {
  const { full_name, username, password, role } = req.body;
  if (!['staff', 'admin'].includes(role)) {
    req.flash('error', 'Invalid role.');
    return res.redirect('/admin/users');
  }
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    req.flash('error', 'That username is already taken.');
    return res.redirect('/admin/users');
  }
  const hash = bcrypt.hashSync(password, 10);
  db.prepare('INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)').run(
    username,
    hash,
    full_name,
    role
  );
  req.flash('success', `Account created for ${full_name}.`);
  res.redirect('/admin/users');
});

router.post('/users/:id/delete', requireRole('admin'), (req, res) => {
  if (Number(req.params.id) === req.session.user.id) {
    req.flash('error', "You can't remove your own account.");
    return res.redirect('/admin/users');
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
  req.flash('success', 'Account removed.');
  res.redirect('/admin/users');
});

router.get('/users/:id/edit', requireRole('admin'), (req, res) => {
  const editUser = db.prepare('SELECT id, username, full_name, role FROM users WHERE id = ?').get(req.params.id);
  if (!editUser) {
    req.flash('error', 'Account not found.');
    return res.redirect('/admin/users');
  }
  res.render('admin/user-edit', { user: req.session.user, editUser });
});

router.post('/users/:id/edit', requireRole('admin'), (req, res) => {
  const editUser = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!editUser) {
    req.flash('error', 'Account not found.');
    return res.redirect('/admin/users');
  }

  const { full_name, username, password, role } = req.body;
  if (!full_name || !username) {
    req.flash('error', 'Name and username are required.');
    return res.redirect(`/admin/users/${req.params.id}/edit`);
  }
  const usernameTaken = db.prepare('SELECT id FROM users WHERE username = ? AND id != ?').get(username, req.params.id);
  if (usernameTaken) {
    req.flash('error', 'That username is already taken.');
    return res.redirect(`/admin/users/${req.params.id}/edit`);
  }

  // Residents keep the resident role; only staff/admin roles are editable here.
  let newRole = editUser.role;
  if (editUser.role !== 'resident' && ['staff', 'admin'].includes(role)) {
    if (Number(req.params.id) === req.session.user.id && role !== editUser.role) {
      req.flash('error', "You can't change your own role.");
      return res.redirect(`/admin/users/${req.params.id}/edit`);
    }
    newRole = role;
  }

  if (password && password.trim()) {
    if (password.length < 6) {
      req.flash('error', 'Password must be at least 6 characters.');
      return res.redirect(`/admin/users/${req.params.id}/edit`);
    }
    const hash = bcrypt.hashSync(password, 10);
    db.prepare('UPDATE users SET full_name=?, username=?, role=?, password_hash=? WHERE id=?').run(
      full_name,
      username,
      newRole,
      hash,
      req.params.id
    );
  } else {
    db.prepare('UPDATE users SET full_name=?, username=?, role=? WHERE id=?').run(
      full_name,
      username,
      newRole,
      req.params.id
    );
  }

  if (Number(req.params.id) === req.session.user.id) {
    req.session.user.full_name = full_name;
    req.session.user.username = username;
  }

  req.flash('success', `Account for ${full_name} updated.`);
  res.redirect('/admin/users');
});

// Admin-managed survey/checklist configuration
router.get('/survey', requireRole('admin'), (req, res) => {
  const items = db.prepare('SELECT * FROM kit_items ORDER BY sort_order, id').all();
  res.render('admin/survey', { user: req.session.user, items });
});

router.post('/survey/items', requireRole('admin'), (req, res) => {
  const label = (req.body.label || '').trim();
  if (!label) {
    req.flash('error', 'Checklist item text is required.');
    return res.redirect('/admin/survey');
  }
  const existing = db.prepare('SELECT id FROM kit_items WHERE label = ?').get(label);
  if (existing) {
    req.flash('error', 'That checklist item already exists.');
    return res.redirect('/admin/survey');
  }
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), -1) m FROM kit_items').get().m;
  db.prepare('INSERT INTO kit_items (label, sort_order) VALUES (?, ?)').run(label, maxOrder + 1);
  req.flash('success', `Added "${label}" to the emergency kit checklist.`);
  res.redirect('/admin/survey');
});

router.post('/survey/items/:id/toggle', requireRole('admin'), (req, res) => {
  const item = db.prepare('SELECT * FROM kit_items WHERE id = ?').get(req.params.id);
  if (!item) {
    req.flash('error', 'Checklist item not found.');
    return res.redirect('/admin/survey');
  }
  db.prepare('UPDATE kit_items SET active = ? WHERE id = ?').run(item.active ? 0 : 1, item.id);
  req.flash('success', `"${item.label}" is now ${item.active ? 'hidden from' : 'shown on'} the survey.`);
  res.redirect('/admin/survey');
});

router.post('/survey/items/:id/move', requireRole('admin'), (req, res) => {
  const items = db.prepare('SELECT * FROM kit_items ORDER BY sort_order, id').all();
  const idx = items.findIndex((i) => i.id === Number(req.params.id));
  if (idx === -1) return res.redirect('/admin/survey');
  const swapWith = req.body.dir === 'up' ? idx - 1 : idx + 1;
  if (swapWith < 0 || swapWith >= items.length) return res.redirect('/admin/survey');
  const a = items[idx];
  const b = items[swapWith];
  db.prepare('UPDATE kit_items SET sort_order = ? WHERE id = ?').run(b.sort_order, a.id);
  db.prepare('UPDATE kit_items SET sort_order = ? WHERE id = ?').run(a.sort_order, b.id);
  res.redirect('/admin/survey');
});

router.post('/survey/items/:id/delete', requireRole('admin'), (req, res) => {
  const item = db.prepare('SELECT * FROM kit_items WHERE id = ?').get(req.params.id);
  db.prepare('DELETE FROM kit_items WHERE id = ?').run(req.params.id);
  if (item) req.flash('success', `Removed "${item.label}" from the checklist.`);
  res.redirect('/admin/survey');
});

module.exports = router;
