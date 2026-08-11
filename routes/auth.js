const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const router = express.Router();

router.get('/login', (req, res) => {
  if (req.session.user) return res.redirect(req.session.user.role === 'resident' ? '/resident' : '/admin');
  res.render('auth/login');
});

router.post('/login', (req, res) => {
  const { username, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!user || !bcrypt.compareSync(password || '', user.password_hash)) {
    req.flash('error', 'Invalid username or password.');
    return res.redirect('/login');
  }
  req.session.user = { id: user.id, username: user.username, full_name: user.full_name, role: user.role };
  res.redirect(user.role === 'resident' ? '/resident' : '/admin');
});

router.get('/register', (req, res) => {
  if (req.session.user) return res.redirect('/');
  res.render('auth/register');
});

router.post('/register', (req, res) => {
  const { full_name, username, password, barangay } = req.body;
  if (!full_name || !username || !password || !barangay) {
    req.flash('error', 'Please fill out all fields.');
    return res.redirect('/register');
  }
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    req.flash('error', 'That username is already taken.');
    return res.redirect('/register');
  }
  const hash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare('INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)')
    .run(username, hash, full_name, 'resident');

  const code = 'HH-' + String(info.lastInsertRowid).padStart(4, '0');
  const hh = db
    .prepare(
      'INSERT INTO households (user_id, household_code, head_of_household, barangay) VALUES (?, ?, ?, ?)'
    )
    .run(info.lastInsertRowid, code, full_name, barangay);
  db.prepare(`INSERT INTO assessments (household_id, status) VALUES (?, 'not_started')`).run(
    hh.lastInsertRowid
  );

  req.flash('success', 'Account created! You can now log in.');
  res.redirect('/login');
});

router.get('/logout', (req, res) => {
  req.session.destroy(() => res.redirect('/login'));
});

module.exports = router;
