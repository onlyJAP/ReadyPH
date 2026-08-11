const db = require('../db');

// The emergency-kit checklist is now managed by DRRMO admins (see /admin/survey)
// instead of being a hardcoded list, so it's read from the database each time.
function getKitItems() {
  return db
    .prepare('SELECT label FROM kit_items WHERE active = 1 ORDER BY sort_order, id')
    .all()
    .map((r) => r.label);
}

// Storm-signal-style preparedness levels, matching PAGASA's signal scale
// so residents recognize the metaphor from real typhoon bulletins.
const LEVELS = [
  { max: 20, signal: 0, label: 'No Signal — Not Started', color: '#8a8f98' },
  { max: 40, signal: 1, label: 'Signal No. 1 — Low Preparedness', color: '#F2C230' },
  { max: 60, signal: 2, label: 'Signal No. 2 — Fair Preparedness', color: '#F0902B' },
  { max: 80, signal: 3, label: 'Signal No. 3 — Good Preparedness', color: '#E2542B' },
  { max: 100, signal: 4, label: 'Signal No. 4 — Highly Prepared', color: '#7A1F3D' },
];

function levelFor(score) {
  return LEVELS.find((l) => score <= l.max) || LEVELS[LEVELS.length - 1];
}

function computeScore(assessment) {
  const planFields = [
    assessment.has_emergency_plan === 'Yes',
    !!assessment.evacuation_location,
    !!assessment.meeting_place,
    !!assessment.emergency_contact,
  ];
  const planScore = (planFields.filter(Boolean).length / planFields.length) * 50;

  let kitItems = [];
  try {
    kitItems = JSON.parse(assessment.kit_items || '[]');
  } catch (e) {
    kitItems = [];
  }
  const activeKitItems = getKitItems();
  const matchedKitItems = kitItems.filter((i) => activeKitItems.includes(i));
  const kitScore = activeKitItems.length ? (matchedKitItems.length / activeKitItems.length) * 50 : 50;

  return Math.round(planScore + kitScore);
}

function recommendationsFor(assessment) {
  const recs = [];
  if (assessment.has_emergency_plan !== 'Yes') {
    recs.push('Create a household emergency plan with your family.');
  }
  if (!assessment.evacuation_location) {
    recs.push('Identify your nearest evacuation center or safe location.');
  }
  if (!assessment.meeting_place) {
    recs.push('Agree on a family meeting place in case members get separated.');
  }
  if (!assessment.emergency_contact) {
    recs.push('Add an emergency contact number that can be reached during a disaster.');
  }
  let kitItems = [];
  try {
    kitItems = JSON.parse(assessment.kit_items || '[]');
  } catch (e) {
    kitItems = [];
  }
  const missingKit = getKitItems().filter((i) => !kitItems.includes(i));
  if (missingKit.length) {
    recs.push(`Add these items to your emergency kit: ${missingKit.join(', ')}.`);
  }
  if (!recs.length) {
    recs.push('Great job! Your household is well prepared. Review your plan every few months.');
  }
  return recs;
}

module.exports = { getKitItems, LEVELS, levelFor, computeScore, recommendationsFor };
