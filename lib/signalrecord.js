// Does the "signals agree" score predict wins? Every auto-logged pick records how much of the plain evidence (hit rate, season average, defense,
// minutes ...) pointed the same way as the pick (public/signals.js, field `signals`). This reads the graded picks back, by that label.
// It reports; it changes nothing. Until a label has MIN_GRADED graded picks the answer is "not enough yet", because a few hundred picks cannot
// tell a real edge from luck (at 50% the win rate of 100 picks is routinely 40% to 60%).
const MIN_GRADED = 100;
const LABELS = ['agree', 'mixed', 'conflict', 'few'];

function agreementRecord(entries, { minGraded = MIN_GRADED } = {}) {
  const rows = (entries || []).filter(e => e && e.source === 'auto' && !e.superseded && (e.result === 'WIN' || e.result === 'LOSS'));
  const withScore = rows.filter(e => e.signals && LABELS.includes(e.signals.label));
  const by = {};
  for (const l of LABELS) by[l] = { graded: 0, wins: 0, winRate: null, enough: false };
  for (const e of withScore) { const b = by[e.signals.label]; b.graded++; if (e.result === 'WIN') b.wins++; }
  for (const l of LABELS) { const b = by[l]; b.winRate = b.graded ? Math.round((b.wins / b.graded) * 1000) / 10 : null; b.enough = b.graded >= minGraded; }
  return {
    gradedAutoPicks: rows.length, withScore: withScore.length, withoutScore: rows.length - withScore.length,
    byLabel: by,
    verdict: LABELS.filter(l => l !== 'few').every(l => by[l].enough) ? 'enough picks in each group to compare' : `not enough yet: each group needs ${minGraded} graded picks`,
  };
}

module.exports = { agreementRecord, MIN_GRADED, LABELS };
