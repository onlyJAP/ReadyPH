const express = require('express');
const db = require('../db');
const { requireRole } = require('../middleware/auth');
const { getKitItems, levelFor, computeScore, recommendationsFor } = require('../utils/scoring');
const { logHouseholdChange, logPlanChange, logAssessmentSubmitted } = require('../utils/audit');

const router = express.Router();
router.use(requireRole('resident'));

function getHousehold(userId) {
  return db.prepare('SELECT * FROM households WHERE user_id = ?').get(userId);
}
function getAssessment(householdId) {
  let a = db.prepare('SELECT * FROM assessments WHERE household_id = ?').get(householdId);
  if (!a) {
    db.prepare(`INSERT INTO assessments (household_id, status) VALUES (?, 'not_started')`).run(householdId);
    a = db.prepare('SELECT * FROM assessments WHERE household_id = ?').get(householdId);
  }
  return a;
}

router.get('/', (req, res) => {
  const household = getHousehold(req.session.user.id);
  const assessment = getAssessment(household.id);
  res.render('resident/dashboard', {
    user: req.session.user,
    household,
    assessment,
    level: levelFor(assessment.score),
  });
});

router.get('/survey/household', (req, res) => {
  const household = getHousehold(req.session.user.id);
  res.render('resident/survey-household', { user: req.session.user, household });
});

router.post('/survey/household', (req, res) => {
  const before = getHousehold(req.session.user.id);
  const { household_code, head_of_household, address, barangay, num_members, contact_number, vulnerable_members } =
    req.body;
  db.prepare(
    `UPDATE households SET household_code=?, head_of_household=?, address=?, barangay=?, num_members=?, contact_number=?, vulnerable_members=?, updated_at=datetime('now') WHERE user_id=?`
  ).run(household_code, head_of_household, address, barangay, num_members, contact_number, vulnerable_members, req.session.user.id);
  logHouseholdChange(before.id, req.session.user.id, before, req.body);
  res.redirect('/resident/survey/plan');
});

router.get('/survey/plan', (req, res) => {
  const household = getHousehold(req.session.user.id);
  const assessment = getAssessment(household.id);
  res.render('resident/survey-plan', { user: req.session.user, assessment });
});

router.post('/survey/plan', (req, res) => {
  const household = getHousehold(req.session.user.id);
  const before = getAssessment(household.id);
  const { has_emergency_plan, evacuation_location, meeting_place, emergency_contact } = req.body;
  db.prepare(
    `UPDATE assessments SET has_emergency_plan=?, evacuation_location=?, meeting_place=?, emergency_contact=?, status='in_progress', updated_at=datetime('now') WHERE household_id=?`
  ).run(has_emergency_plan, evacuation_location, meeting_place, emergency_contact, household.id);
  logPlanChange(household.id, req.session.user.id, before, req.body);
  res.redirect('/resident/survey/kit');
});

router.get('/survey/kit', (req, res) => {
  const household = getHousehold(req.session.user.id);
  const assessment = getAssessment(household.id);
  let selectedKit = [];
  try {
    selectedKit = JSON.parse(assessment.kit_items || '[]');
  } catch (e) {}
  res.render('resident/survey-kit', { user: req.session.user, kitItems: getKitItems(), selectedKit });
});

router.post('/survey/kit', (req, res) => {
  const household = getHousehold(req.session.user.id);
  let kit = req.body.kit_items || [];
  if (typeof kit === 'string') kit = [kit];

  const assessment = getAssessment(household.id);
  const updated = { ...assessment, kit_items: JSON.stringify(kit) };
  const score = computeScore(updated);

  db.prepare(
    `UPDATE assessments SET kit_items=?, score=?, status='completed', submitted_at=datetime('now'), updated_at=datetime('now') WHERE household_id=?`
  ).run(JSON.stringify(kit), score, household.id);

  logAssessmentSubmitted(household.id, req.session.user.id, score, kit.length, getKitItems().length);

  req.flash('success', 'Assessment submitted! Your preparedness score has been updated.');
  res.redirect('/resident');
});

router.get('/recommendations', (req, res) => {
  const household = getHousehold(req.session.user.id);
  const assessment = getAssessment(household.id);
  res.render('resident/recommendations', {
    user: req.session.user,
    assessment,
    level: levelFor(assessment.score),
    recs: recommendationsFor(assessment),
  });
});

router.get('/profile', (req, res) => {
  const household = getHousehold(req.session.user.id);
  res.render('resident/profile', { user: req.session.user, household });
});

router.post('/profile', (req, res) => {
  const before = getHousehold(req.session.user.id);
  const { household_code, head_of_household, address, barangay, num_members, contact_number, vulnerable_members } =
    req.body;
  db.prepare(
    `UPDATE households SET household_code=?, head_of_household=?, address=?, barangay=?, num_members=?, contact_number=?, vulnerable_members=?, updated_at=datetime('now') WHERE user_id=?`
  ).run(household_code, head_of_household, address, barangay, num_members, contact_number, vulnerable_members, req.session.user.id);
  logHouseholdChange(before.id, req.session.user.id, before, req.body);
  req.flash('success', 'Household information updated.');
  res.redirect('/resident/profile');
});

module.exports = router;
