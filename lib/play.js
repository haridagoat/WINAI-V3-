// factors[], risk_flags[] and the PLAY decision for one prop (PLAN.md items 3 and the shared schema). Pure.
//
// Built only from what the app already computes: the readable signal facts (public/signals.js collectSignals: each favors 'over', 'under' or is
// a reliability 'risk', with a weight 0-1) and the projection's drivers[] (real stat-unit deltas from lib/projection.js). Nothing new is guessed.
//
// PLAY = the called side has at least `minStrong` strong factors (weight >= strongWeight), no high-severity risk flag, and expected value at the
// real price of at least `minEv`. The numbers live in model_params.json (play) and were chosen on the first half of the graded sample; see MODEL.md.

const DEFAULT_RULE = { minStrong: 2, strongWeight: 0.5, minEv: -0.04, maxHighRisk: 0, countIds: null };   // countIds null = every signal fact counts

// signal fact id -> risk flag (id, how heavy a fact makes it high severity)
const RISK_OF = {
  minstab: { id: 'minutes_volatile', label: 'Unstable minutes', highAt: 0.6 },
  sample: { id: 'thin_sample', label: 'Small sample', highAt: 2 },
  market: { id: 'far_from_line', label: 'Far from the market', highAt: 0.6 },
  bigedge: { id: 'edge_too_large', label: 'Edge looks too large', highAt: 0.6 },
  swing: { id: 'wide_swings', label: 'Wide swings', highAt: 2 },
  history: { id: 'away_from_form', label: 'Projection away from recent form', highAt: 2 },
  coverage: { id: 'missing_data', label: 'Missing data feeds', highAt: 2, low: true },
};
// side-specific facts that, when they point AGAINST the call, are also worth flagging
const AGAINST_FLAG = { b2b: { id: 'back_to_back', label: 'Back-to-back' }, script: { id: 'blowout_risk', label: 'Blowout risk' } };

const r2 = x => Math.round(x * 100) / 100;

// factors[]: signal facts favoring a side, plus the projection drivers (value in stat units). favors is the side the factor pushes toward.
function factorsFrom({ facts = [], drivers = [], minWeight = 0.12 } = {}) {
  const out = [];
  for (const f of facts) {
    if ((f.favors === 'over' || f.favors === 'under') && f.w >= minWeight) out.push({ id: f.id, label: f.title, favors: f.favors, weight: r2(f.w), value: null, source: 'signal' });
  }
  for (const d of drivers) {
    if (!d || typeof d.value !== 'number' || Math.abs(d.value) < 0.1) continue;
    const id = 'drv_' + String(d.label || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    out.push({ id, label: d.label, favors: d.value > 0 ? 'over' : 'under', weight: null, value: d.value, source: 'driver' });
  }
  return out;
}

function riskFlagsFrom({ facts = [], side = null, bookCount = null, minutesStability = null } = {}) {
  const flags = new Map();
  const put = (id, label, severity) => { const order = { low: 0, medium: 1, high: 2 }; const cur = flags.get(id); if (!cur || order[severity] > order[cur.severity]) flags.set(id, { id, label, severity }); };
  for (const f of facts) {
    if (f.favors === 'risk' && RISK_OF[f.id] && f.w >= 0.12) { const m = RISK_OF[f.id]; put(m.id, m.label, m.low ? 'low' : f.w >= m.highAt ? 'high' : 'medium'); }
    if (side && AGAINST_FLAG[f.id] && f.favors && f.favors !== side && f.favors !== 'risk' && f.w >= 0.12) put(AGAINST_FLAG[f.id].id, AGAINST_FLAG[f.id].label, f.w >= 0.6 ? 'high' : 'medium');
  }
  if (minutesStability === 'VOLATILE') put('minutes_volatile', 'Unstable minutes', 'medium');
  if (bookCount === 0) put('no_market', 'No sportsbook line', 'high');
  else if (bookCount != null && bookCount < 3) put('low_book_count', `Only ${bookCount} book${bookCount === 1 ? '' : 's'} posting`, 'medium');
  return [...flags.values()];
}

// { play, reason } for the called side.
function decidePlay({ side, factors = [], riskFlags = [], ev = null }, rule = DEFAULT_RULE) {
  const R = { ...DEFAULT_RULE, ...(rule || {}) };
  if (side !== 'over' && side !== 'under') return { play: false, reason: 'No side called.' };
  const counts = f => !Array.isArray(R.countIds) || R.countIds.includes(f.id);
  const strong = factors.filter(f => f.source === 'signal' && f.favors === side && f.weight >= R.strongWeight && counts(f));
  const high = riskFlags.filter(f => f.severity === 'high');
  if (!(typeof ev === 'number' && isFinite(ev))) return { play: false, reason: 'No price to judge.' };
  if (high.length > R.maxHighRisk) return { play: false, reason: `Risk: ${high.map(f => f.label.toLowerCase()).join(', ')}.` };
  if (strong.length < R.minStrong) return { play: false, reason: `${strong.length} strong factor${strong.length === 1 ? '' : 's'} for ${side.toUpperCase()}; a PLAY needs ${R.minStrong}.` };
  if (ev < R.minEv) return { play: false, reason: `Expected value ${(ev * 100).toFixed(1)}% at the best price is under the ${(R.minEv * 100).toFixed(1)}% bar.` };
  return { play: true, reason: `${strong.length} strong factors for ${side.toUpperCase()} (${strong.map(f => f.label.toLowerCase()).join(', ')}), EV ${(ev * 100).toFixed(1)}%.` };
}

// Everything the NBA pick row adds (PLAN.md schema): factors[], risk_flags[], play, playReason. `signals` is collectSignals' full output.
function pickFields({ signals, drivers = [], side, ev, bookCount = null, minutesStability = null, rule }) {
  const facts = (signals && signals.facts) || [];
  const factors = factorsFrom({ facts, drivers });
  const risk_flags = riskFlagsFrom({ facts, side, bookCount, minutesStability });
  const d = decidePlay({ side, factors, riskFlags: risk_flags, ev }, rule);
  return { factors, risk_flags, play: d.play, playReason: d.reason };
}

// Confidence v3 (NBA): the called side's stated chance of winning, 0-100. On the replay this was the best-calibrated option (Brier 0.248 on the
// check half; adding the signal agreement or the old reliability score did not improve it), where the old 25-97 score scored worse than a coin flip.
const CONFIDENCE_V3 = 3;
function confidenceFromChance(p) {
  const x = Number(p);
  return isFinite(x) && x > 0 && x < 1 ? Math.round(x * 100) : null;
}

module.exports = { factorsFrom, riskFlagsFrom, decidePlay, pickFields, confidenceFromChance, CONFIDENCE_V3, DEFAULT_RULE, RISK_OF };
