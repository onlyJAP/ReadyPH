const db = require('../db');

const FIELD_LABELS = {
  household_code: 'Household ID',
  head_of_household: 'Head of household',
  address: 'Address',
  barangay: 'Barangay',
  num_members: 'Family members',
  contact_number: 'Contact number',
  vulnerable_members: 'Vulnerable members',
  has_emergency_plan: 'Has emergency plan',
  evacuation_location: 'Evacuation location',
  meeting_place: 'Meeting place',
  emergency_contact: 'Emergency contact',
};

function normalize(v) {
  return v === null || v === undefined || v === '' ? '(blank)' : String(v);
}

function diffFields(before, after, fields) {
  const changes = {};
  fields.forEach((f) => {
    const from = normalize(before ? before[f] : undefined);
    const to = normalize(after ? after[f] : undefined);
    if (from !== to) changes[f] = { from, to };
  });
  return changes;
}

function summarize(changes) {
  return Object.entries(changes)
    .map(([field, { from, to }]) => `${FIELD_LABELS[field] || field}: "${from}" → "${to}"`)
    .join('; ');
}

function logChange({ householdId, actorUserId, action, details }) {
  if (!details) return;
  db.prepare(
    `INSERT INTO audit_log (household_id, actor_user_id, action, details) VALUES (?, ?, ?, ?)`
  ).run(householdId, actorUserId || null, action, details);
}

// Logs a diff of the household record. `before` is the row as it was prior to the
// update; pass null/undefined for a brand-new household (e.g. at registration).
function logHouseholdChange(householdId, actorUserId, before, after) {
  const fields = [
    'household_code',
    'head_of_household',
    'address',
    'barangay',
    'num_members',
    'contact_number',
    'vulnerable_members',
  ];
  const isNew = !before || (!before.head_of_household && !before.address);
  const changes = diffFields(before, after, fields);
  if (!Object.keys(changes).length) return;
  logChange({
    householdId,
    actorUserId,
    action: isNew ? 'household_created' : 'household_updated',
    details: summarize(changes),
  });
}

function logPlanChange(householdId, actorUserId, before, after) {
  const fields = ['has_emergency_plan', 'evacuation_location', 'meeting_place', 'emergency_contact'];
  const changes = diffFields(before, after, fields);
  if (!Object.keys(changes).length) return;
  logChange({ householdId, actorUserId, action: 'plan_updated', details: summarize(changes) });
}

function logAssessmentSubmitted(householdId, actorUserId, score, kitCount, totalKit) {
  logChange({
    householdId,
    actorUserId,
    action: 'assessment_submitted',
    details: `Preparedness score: ${score}/100 (${kitCount}/${totalKit} kit items checked).`,
  });
}

function getHouseholdHistory(householdId) {
  return db
    .prepare(
      `SELECT al.*, u.full_name as actor_name, u.role as actor_role
       FROM audit_log al
       LEFT JOIN users u ON u.id = al.actor_user_id
       WHERE al.household_id = ?
       ORDER BY al.created_at DESC, al.id DESC`
    )
    .all(householdId);
}

function getRecentActivity(limit) {
  return db
    .prepare(
      `SELECT al.*, u.full_name as actor_name, u.role as actor_role, h.household_code, h.barangay
       FROM audit_log al
       LEFT JOIN users u ON u.id = al.actor_user_id
       LEFT JOIN households h ON h.id = al.household_id
       ORDER BY al.created_at DESC, al.id DESC
       LIMIT ?`
    )
    .all(limit || 10);
}

module.exports = {
  logHouseholdChange,
  logPlanChange,
  logAssessmentSubmitted,
  getHouseholdHistory,
  getRecentActivity,
};
