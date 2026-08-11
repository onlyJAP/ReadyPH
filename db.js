const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');

const db = new Database(path.join(__dirname, 'data', 'readyph.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','staff','resident')),
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS households (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  household_code TEXT UNIQUE,
  head_of_household TEXT,
  address TEXT,
  barangay TEXT,
  num_members INTEGER,
  contact_number TEXT,
  vulnerable_members TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS assessments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER REFERENCES households(id) ON DELETE CASCADE,
  has_emergency_plan TEXT,
  evacuation_location TEXT,
  meeting_place TEXT,
  emergency_contact TEXT,
  kit_items TEXT DEFAULT '[]',
  score INTEGER DEFAULT 0,
  status TEXT DEFAULT 'not_started' CHECK(status IN ('not_started','in_progress','completed')),
  submitted_at TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  message TEXT,
  is_read INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS kit_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT UNIQUE NOT NULL,
  sort_order INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER REFERENCES households(id) ON DELETE CASCADE,
  actor_user_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  details TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
`);

// Seed the default emergency-kit checklist (admin-editable from then on)
const kitItemCount = db.prepare('SELECT COUNT(*) c FROM kit_items').get().c;
if (kitItemCount === 0) {
  const defaultKitItems = [
    'Drinking Water',
    'Canned Food',
    'First Aid Kit',
    'Flashlight',
    'Batteries',
    'Whistle',
    'Radio',
    'Face Masks',
    'Important Documents',
  ];
  const insertKitItem = db.prepare('INSERT INTO kit_items (label, sort_order) VALUES (?, ?)');
  defaultKitItems.forEach((label, i) => insertKitItem.run(label, i));
}

// Seed default admin + staff + a demo resident if empty
const userCount = db.prepare('SELECT COUNT(*) c FROM users').get().c;
if (userCount === 0) {
  const insertUser = db.prepare(
    'INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)'
  );
  const hash = (pw) => bcrypt.hashSync(pw, 10);

  insertUser.run('admin', hash('admin123'), 'DRRMO Administrator', 'admin');
  insertUser.run('staff1', hash('staff123'), 'Juan Dela Cruz', 'staff');
  const resInfo = insertUser.run('resident1', hash('resident123'), 'Maria Santos', 'resident');

  const insertHousehold = db.prepare(`
    INSERT INTO households (user_id, household_code, head_of_household, address, barangay, num_members, contact_number)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const hh = insertHousehold.run(
    resInfo.lastInsertRowid,
    'HH-0001',
    'Maria Santos',
    '123 Rizal St.',
    'Barangay San Isidro',
    4,
    '09171234567'
  );

  db.prepare(`INSERT INTO assessments (household_id, status) VALUES (?, 'not_started')`).run(
    hh.lastInsertRowid
  );
}

module.exports = db;
