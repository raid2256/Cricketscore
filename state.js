/* ==========================================================================
   STATE & STORAGE MANAGEMENT
   ========================================================================== */
const STORAGE_KEY = 'backyard_cricket_scorer_v1';

const DEFAULT_TEAMS = [
  {
    name: 'Backyard All-Stars',
    players: [
      'Liam Smith', 'Noah Wilson', 'Jack Taylor', 'Oliver Brown',
      'Lucas Jones', 'Ethan Williams', 'Mason Davis', 'Logan Miller',
      'Jacob Moore', 'Caleb Anderson', 'Hunter Thomas'
    ]
  },
  {
    name: 'Cul-de-Sac Kings',
    players: [
      'Aiden Clark', 'Sam Walker', 'Ryan Hall', 'Dylan Young',
      'Nathan King', 'Tyler Wright', 'Owen Scott', 'Henry Green',
      'Leo Adams', 'Max Baker', 'Charlie Hill'
    ]
  }
];

let appState = {
  teams: JSON.parse(JSON.stringify(DEFAULT_TEAMS)),
  currentMatch: null,
  history: []
};

let pendingExtraType = null;
let selectedScorecardInnings = 0;
let selectedLiveSubTab = 'scorecard';
let selectedHistoryMatchIdx = null;
let selectedHistoryDetailTab = 'scorecard';
let selectedCommFilter = 'all';
let bulkQueue = [];

function mergeSharedDataIntoState() {
  let updated = false;

  if (typeof SHARED_TEAMS !== 'undefined' && Array.isArray(SHARED_TEAMS) && SHARED_TEAMS.length === 2) {
    const hasLocalStorage = Boolean(localStorage.getItem(STORAGE_KEY));
    if (!hasLocalStorage) {
      appState.teams = JSON.parse(JSON.stringify(SHARED_TEAMS));
      updated = true;
    }
  }

  if (typeof SHARED_MATCHES !== 'undefined' && Array.isArray(SHARED_MATCHES) && SHARED_MATCHES.length > 0) {
    const existingIds = new Set(appState.history.map(m => m && m.id).filter(Boolean));
    SHARED_MATCHES.forEach(matchObj => {
      if (!matchObj) return;
      if (matchObj.id && existingIds.has(matchObj.id)) return;
      appState.history.push(JSON.parse(JSON.stringify(matchObj)));
      if (matchObj.id) existingIds.add(matchObj.id);
      updated = true;
    });
  }

  return updated;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.teams) && parsed.teams.length === 2) {
        appState.teams = parsed.teams;
      }
      if (parsed && parsed.currentMatch) {
        appState.currentMatch = parsed.currentMatch;
      }
      if (parsed && Array.isArray(parsed.history)) {
        appState.history = parsed.history;
      }
    }
  } catch (e) {
    console.error('Failed to load state from localStorage:', e);
  }

  if (mergeSharedDataIntoState()) {
    saveState();
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
  } catch (e) {
    showToast('Error saving to localStorage!');
  }
}

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => {
    el.style.display = 'none';
  }, 2800);
}

function isAnyModalOpen() {
  return document.querySelectorAll('.modal-backdrop.open').length > 0;
}

/* ==========================================================================
   WINVIZ ENGINE (DYNAMIC LOG-LINEAR PAR + 10-WICKET CALIBRATED)
   ========================================================================== */
function getWinVizDynamicPar(oversPerInnings) {
  const ovTarget = Math.max(1, oversPerInnings || 10);

  // Filter valid 1st-innings samples (exclude mislabeled outliers where legalBalls > oversPerInnings * 6)
  const samples = [];
  appState.history.forEach((m, idx) => {
    const inn0 = m && m.innings && m.innings[0];
    const fmtOvers = m && m.oversPerInnings;
    if (!inn0 || !fmtOvers || inn0.legalBalls < 6) return;
    if (inn0.legalBalls > fmtOvers * 6) return;

    const rpo = inn0.runs / Math.max(0.5, inn0.legalBalls / 6);
    if (!isFinite(rpo) || rpo < 1.5 || rpo > 20) return;

    const weight = Math.pow(0.95, idx);
    samples.push({ overs: fmtOvers, lnO: Math.log(fmtOvers), rpo, weight });
  });

  // Fallback gentle curve only when fewer than 3 valid matches exist
  let parRPO = Math.max(4.5, Math.min(11.0, 9.8 - 1.45 * Math.log(ovTarget)));
  let source = 'default curve';

  if (samples.length >= 3) {
    // Weighted log-linear regression: RPO = a - b * ln(overs)
    let sumW = 0, sumX = 0, sumY = 0, sumXX = 0, sumXY = 0;
    samples.forEach(s => {
      sumW += s.weight;
      sumX += s.weight * s.lnO;
      sumY += s.weight * s.rpo;
      sumXX += s.weight * s.lnO * s.lnO;
      sumXY += s.weight * s.lnO * s.rpo;
    });

    const meanX = sumX / sumW;
    const meanY = sumY / sumW;
    const denom = sumXX - (sumW * meanX * meanX);

    let curveRPO = meanY;
    if (denom > 0.05) {
      let slope = (sumXY - sumW * meanX * meanY) / denom;
      // Clamp slope so scoring rate gently decays or stays flat as match lengthens
      slope = Math.max(-3.0, Math.min(0.25, slope));
      const intercept = meanY - slope * meanX;
      curveRPO = intercept + slope * Math.log(ovTarget);
    }

    // Check if we also have exact-format games to gently blend in
    const sameFormat = samples.filter(s => s.overs === ovTarget);
    if (sameFormat.length >= 2) {
      const sfW = sameFormat.reduce((s, x) => s + x.weight, 0);
      const sfAvg = sameFormat.reduce((s, x) => s + x.weight * x.rpo, 0) / sfW;
      const trustWeight = 4.0;
      parRPO = (curveRPO * trustWeight + sfAvg * sameFormat.length) / (trustWeight + sameFormat.length);
      source = `dynamic curve (${samples.length} games, ${sameFormat.length} at ${ovTarget} ov)`;
    } else {
      parRPO = curveRPO;
      source = `dynamic curve (${samples.length} games)`;
    }
  } else if (samples.length > 0) {
    const wSum = samples.reduce((s, x) => s + x.weight, 0);
    const avg = samples.reduce((s, x) => s + x.weight * x.rpo, 0) / wSum;
    parRPO = (parRPO * 2 + avg * samples.length) / (2 + samples.length);
    source = `blended (${samples.length} game${samples.length === 1 ? '' : 's'})`;
  }

  parRPO = Math.max(3.8, Math.min(13.5, parRPO));
  return { parRPO, parTotal: Math.round(parRPO * ovTarget), source };
}

function getMarginWeightedH2HNudge(matchObj) {
  if (!appState.history.length || !matchObj || !matchObj.innings) return 0;

  const team0Name = matchObj.teams[matchObj.innings[0].battingTeamIdx].name;
  const team1Name = matchObj.teams[matchObj.innings[1].battingTeamIdx].name;

  let weightedEdge = 0;
  let totalWeight = 0;

  appState.history.forEach((m, idx) => {
    if (m.id === matchObj.id || !m.innings || m.innings.length < 2) return;
    const aName = m.teams[m.innings[0].battingTeamIdx].name;
    const bName = m.teams[m.innings[1].battingTeamIdx].name;

    const isSamePair =
      (aName === team0Name && bName === team1Name) ||
      (aName === team1Name && bName === team0Name);
    if (!isSamePair) return;

    const rA = m.innings[0].runs || 0;
    const rB = m.innings[1].runs || 0;
    const margin = Math.abs(rA - rB);
    const recency = Math.pow(0.93, idx);

    let marginFactor = 0.08;
    if (margin === 0) marginFactor = 0;
    else if (margin <= 3) marginFactor = 0.15;
    else if (margin <= 8) marginFactor = 0.45;
    else marginFactor = Math.min(1.0, margin / 18);

    const w = recency * marginFactor;
    if (w <= 0) return;

    const winnerName = rA > rB ? aName : (rB > rA ? bName : null);
    if (winnerName === team0Name) weightedEdge += w;
    else if (winnerName === team1Name) weightedEdge -= w;
    totalWeight += w;
  });

  if (totalWeight <= 0) return 0;
  const norm = weightedEdge / (totalWeight + 2.5);
  return Math.max(-0.14, Math.min(0.14, norm * 0.16));
}

function getPlayerCareerNudge(matchObj, innIdx, batterName, bowlerName) {
  if (!appState.history.length || !batterName || !bowlerName) return 0;

  let batRuns = 0, batBalls = 0;
  let bowlRuns = 0, bowlBalls = 0;

  appState.history.forEach(m => {
    if (m.id === matchObj.id) return;
    (m.innings || []).forEach(inn => {
      const b = inn.battingStats && inn.battingStats[batterName];
      if (b && b.status !== 'DNB') {
        batRuns += b.runs || 0;
        batBalls += b.balls || 0;
      }
      const bw = inn.bowlingStats && inn.bowlingStats[bowlerName];
      if (bw && (bw.legalBalls > 0 || bw.runs > 0 || bw.wickets > 0)) {
        bowlRuns += bw.runs || 0;
        bowlBalls += bw.legalBalls || 0;
      }
    });
  });

  let batRating = 0;
  if (batBalls >= 12) {
    const sr = (batRuns / batBalls) * 100;
    batRating = Math.max(-1, Math.min(1, (sr - 120) / 85));
  }

  let bowlRating = 0;
  if (bowlBalls >= 12) {
    const econ = bowlRuns / (bowlBalls / 6);
    bowlRating = Math.max(-1, Math.min(1, (7.5 - econ) / 4.5));
  }

  return (batRating - bowlRating) * 0.08;
}

function getWicketResource(wicketsLost) {
  const wktsInHand = Math.max(0, Math.min(10, 10 - wicketsLost));
  const table = [0.00, 0.16, 0.30, 0.43, 0.55, 0.66, 0.76, 0.84, 0.91, 0.96, 1.00];
  return table[wktsInHand];
}

function parseDeliveryRuns(d) {
  if (!d || !d.desc) return { runs: 0, isWicket: false, isLegal: true, isBoundary: false };
  const desc = d.desc;
  const isWicket = desc.startsWith('WICKET') || d.cls === 'wicket';
  let isLegal = true;
  if (desc.startsWith('Wide') || desc.startsWith('No Ball')) isLegal = false;

  let runs = 0;
  if (isWicket) {
    const plusMatch = desc.match(/\+(\d+)\s*run/);
    if (plusMatch) runs = parseInt(plusMatch[1], 10);
  } else if (desc.startsWith('Wide') || desc.startsWith('No Ball')) {
    const m = desc.match(/\((\d+)\s*run/);
    if (m) runs = parseInt(m[1], 10);
  } else {
    const m = desc.match(/^(\d+)/);
    if (m) runs = parseInt(m[1], 10);
  }
  const isBoundary = !isWicket && (runs === 4 || runs === 6);
  return { runs, isWicket, isLegal, isBoundary };
}

function computeWinProbFromState({
  innIdx, runs, wickets, legalBalls, maxLegalBalls, target,
  recentDeliveries, parInfo, matchObj, strikerName, bowlerName,
  h2hPriorTeam0, partnershipBalls, partnershipRuns, batterBallsMap,
  boundaryRuns, consecDots
}) {
  if (innIdx === 1 && target !== null) {
    if (runs >= target) return 100;
    if (legalBalls >= maxLegalBalls || wickets >= 10) {
      if (runs === target - 1) return 50;
      return 0;
    }
  }

  const ballsLeft = Math.max(0, maxLegalBalls - legalBalls);
  const ovDone = legalBalls / 6;
  const totalOvers = maxLegalBalls / 6;
  const wktRes = getWicketResource(wickets);
  const progress = Math.min(1, legalBalls / Math.max(1, maxLegalBalls));

  const recent = (recentDeliveries || []).slice(-9);
  let momScore = 0;
  if (recent.length > 0) {
    let recRuns = 0, recWkts = 0;
    recent.forEach(ev => {
      recRuns += ev.runs;
      if (ev.isWicket) recWkts += 1;
    });
    const recRPO = (recRuns / recent.length) * 6;
    momScore = ((recRPO - parInfo.parRPO) / 6) * 0.25 - (recWkts * 0.20);
    momScore = Math.max(-0.52, Math.min(0.52, momScore));
  }

  const dotPressure = consecDots >= 3 ? Math.min(0.18, (consecDots - 2) * 0.045) : 0;
  const strikerBalls = (batterBallsMap && strikerName) ? (batterBallsMap[strikerName] || 0) : 0;
  const setBatterBonus = strikerBalls >= 12 ? Math.min(0.12, (strikerBalls - 10) * 0.008) : 0;
  const partnershipBonus = partnershipBalls >= 15 ? Math.min(0.12, (partnershipBalls - 12) * 0.005) : 0;

  const bShare = runs >= 12 ? (boundaryRuns / runs) : 0.35;
  const intentBonus = runs >= 12 ? Math.max(-0.04, Math.min(0.10, (bShare - 0.30) * 0.20)) : 0;

  const tailRisk = (wickets >= 7 && ballsLeft > 12)
    ? ((wickets - 6) * 0.14 * Math.min(1, ballsLeft / 36))
    : 0;

  const damping = Math.min(1, 0.32 + (legalBalls / 6) * 0.68);
  const careerNudge = getPlayerCareerNudge(matchObj, innIdx, strikerName, bowlerName);
  const overallProgress = innIdx === 0 ? progress * 0.5 : (0.5 + progress * 0.5);
  const h2hFade = Math.max(0, 1 - overallProgress * 1.4);
  const h2hForBatting = (innIdx === 0 ? h2hPriorTeam0 : -h2hPriorTeam0) * h2hFade;

  let z = 0;

  if (innIdx === 0) {
    const crr = ovDone > 0 ? runs / ovDone : parInfo.parRPO;
    const blendFrac = Math.min(1, progress / 0.40);
    const blendedRate = (crr * blendFrac) + (parInfo.parRPO * (1 - blendFrac));

    const wktsInHand = Math.max(0, 10 - wickets);
    const accelBoost = (wktsInHand >= 6 && progress >= 0.25)
      ? 1 + ((wktsInHand - 4) * 0.065 * Math.min(1, (progress - 0.20) / 0.45))
      : 1;

    const projRemaining = (ballsLeft / 6) * blendedRate * accelBoost * (0.45 + 0.55 * wktRes);
    const projectedFinal = runs + projRemaining;

    const parDiff = (projectedFinal - parInfo.parTotal) / Math.max(12, parInfo.parTotal * 0.28);
    z = (parDiff * 1.15) + momScore + setBatterBonus + partnershipBonus + intentBonus - dotPressure - tailRisk + careerNudge + h2hForBatting;
  } else {
    const runsNeeded = Math.max(0, target - runs);
    if (ballsLeft === 0) {
      return runsNeeded === 0 ? 100 : (runsNeeded === 1 ? 50 : 0);
    }
    const rrr = (runsNeeded / ballsLeft) * 6;
    const targetParRPO = target / Math.max(1, totalOvers);
    const refRate = (parInfo.parRPO * 0.42) + (targetParRPO * 0.58);

    const ratePressure = (refRate - rrr) / Math.max(2.2, refRate * 0.40);
    const wktBonus = (wktRes - 0.55) * 1.85;

    const clutchFactor = ballsLeft <= 12 ? 1.25 : 1.0;
    const closeFinishBoost = (ballsLeft <= 18 && runsNeeded <= 14) ? (14 - runsNeeded) * 0.07 : 0;

    z = ((ratePressure * 1.25) * clutchFactor) + wktBonus + closeFinishBoost + momScore + setBatterBonus + partnershipBonus + intentBonus - dotPressure - tailRisk + careerNudge + h2hForBatting;
  }

  z *= damping;
  const prob = (1 / (1 + Math.exp(-z))) * 100;
  return Math.max(2, Math.min(98, Math.round(prob)));
}

function buildMatchWinVizSeries(matchObj) {
  const maxLegalBalls = matchObj.oversPerInnings * 6;
  const parInfo = getWinVizDynamicPar(matchObj.oversPerInnings);
  const h2hPriorTeam0 = getMarginWeightedH2HNudge(matchObj);

  const batFirstTeamIdx = matchObj.innings[0].battingTeamIdx;
  const team0Name = matchObj.teams[batFirstTeamIdx].name;
  const team1Name = matchObj.teams[matchObj.innings[1].battingTeamIdx].name;

  const startPct = Math.max(46, Math.min(54, Math.round((1 / (1 + Math.exp(-h2hPriorTeam0))) * 100)));

  const points = [{
    label: '0.0',
    xIdx: 0,
    team0Pct: startPct,
    isWicket: false,
    innIdx: 0,
    score: '0/0',
    note: 'Start of match',
    swing: 0
  }];

  let lastMomText = 'Even';
  let xCounter = 0;

  for (let innIdx = 0; innIdx < 2; innIdx++) {
    const inn = matchObj.innings[innIdx];
    const deliveries = inn.allDeliveries || [];
    const target = innIdx === 1 ? matchObj.innings[0].runs + 1 : null;

    let r = 0, w = 0, legal = 0;
    let boundaryRuns = 0, consecDots = 0;
    let partnershipBalls = 0, partnershipRuns = 0;
    const batterBallsMap = {};
    const parsedRecent = [];

    deliveries.forEach(d => {
      const ev = parseDeliveryRuns(d);
      r += ev.runs;
      if (ev.isBoundary) boundaryRuns += ev.runs;
      if (ev.isWicket) {
        w += 1;
        partnershipBalls = 0;
        partnershipRuns = 0;
        consecDots = 0;
      } else {
        if (ev.isLegal) {
          partnershipBalls += 1;
          if (d.batter) batterBallsMap[d.batter] = (batterBallsMap[d.batter] || 0) + 1;
        }
        partnershipRuns += ev.runs;
        consecDots = (ev.isLegal && ev.runs === 0) ? (consecDots + 1) : 0;
      }
      if (ev.isLegal) legal += 1;
      parsedRecent.push(ev);

      xCounter += 1;
      const battingTeamPct = computeWinProbFromState({
        innIdx,
        runs: r,
        wickets: w,
        legalBalls: legal,
        maxLegalBalls,
        target,
        recentDeliveries: parsedRecent,
        parInfo,
        matchObj,
        strikerName: d.batter,
        bowlerName: d.bowler,
        h2hPriorTeam0,
        partnershipBalls,
        partnershipRuns,
        batterBallsMap,
        boundaryRuns,
        consecDots
      });

      const team0Pct = innIdx === 0 ? battingTeamPct : (100 - battingTeamPct);
      const prevPct = points[points.length - 1].team0Pct;
      const ovLabel = `${innIdx === 0 ? 'I1' : 'I2'} ${formatOvers(legal)}`;

      points.push({
        label: ovLabel,
        xIdx: xCounter,
        team0Pct,
        isWicket: ev.isWicket,
        innIdx,
        score: `${r}/${w}`,
        note: d.desc || '',
        swing: Math.abs(team0Pct - prevPct)
      });
    });

    if (innIdx === matchObj.currentInningsIndex || (innIdx === 1 && deliveries.length > 0)) {
      const tail = parsedRecent.slice(-6);
      if (tail.length > 0) {
        const tRuns = tail.reduce((s, e) => s + e.runs, 0);
        const tWkts = tail.reduce((s, e) => s + (e.isWicket ? 1 : 0), 0);
        if (tWkts >= 2) lastMomText = `Bowling surge (${tWkts} wkts in last ${tail.length})`;
        else if (tRuns >= 12) lastMomText = `Batting surge (${tRuns} runs in last ${tail.length})`;
        else if (tRuns <= 3 && tail.length >= 4) lastMomText = `Tight spell (${tRuns} runs in last ${tail.length})`;
        else lastMomText = 'Balanced';
      }
    }
  }

  if (matchObj.result && points.length > 1) {
    const inn0 = matchObj.innings[0];
    const inn1 = matchObj.innings[1];
    if (inn0.runs > inn1.runs) points[points.length - 1].team0Pct = 100;
    else if (inn1.runs > inn0.runs) points[points.length - 1].team0Pct = 0;
    else points[points.length - 1].team0Pct = 50;
  }

  const sortedBySwing = points
    .filter((p, idx) => idx > 0 && p.swing >= 6)
    .sort((a, b) => b.swing - a.swing)
    .slice(0, 3);
  const turningSet = new Set(sortedBySwing.map(p => p.xIdx));
  points.forEach(p => { p.isTurningPoint = turningSet.has(p.xIdx); });

  return {
    team0Name,
    team1Name,
    parInfo,
    points,
    latestTeam0Pct: points[points.length - 1].team0Pct,
    momentumText: lastMomText
  };
}

function renderLiveWinVizBar(m) {
  const wv = buildMatchWinVizSeries(m);
  const t0Pct = wv.latestTeam0Pct;
  const t1Pct = 100 - t0Pct;

  document.getElementById('winviz-team0-label').textContent = `${wv.team0Name}: ${t0Pct}%`;
  document.getElementById('winviz-team1-label').textContent = `${wv.team1Name}: ${t1Pct}%`;
  document.getElementById('winviz-seg-0').style.width = `${t0Pct}%`;
  document.getElementById('winviz-seg-1').style.width = `${t1Pct}%`;
  document.getElementById('winviz-par-info').textContent =
    `Dynamic Par: ${wv.parInfo.parTotal} (${wv.parInfo.parRPO.toFixed(1)} RPO • ${wv.parInfo.source})`;
  document.getElementById('winviz-momentum-info').textContent = `Momentum: ${wv.momentumText}`;
}

/* ==========================================================================
   LIVE COMMENTARY FEED (CONTEXT-AWARE BROADCAST ENGINE)
   ========================================================================== */
function setCommFilter(filter, context) {
  selectedCommFilter = filter;
  if (context === 'live') {
    renderLiveView();
  } else if (selectedHistoryMatchIdx !== null) {
    viewMatchDetail(selectedHistoryMatchIdx, 'commentary');
  }
}

function commHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0);
}

function commPick(arr, seed, offset = 0) {
  return arr[(seed + offset * 37) % arr.length];
}

function detectBowlerStyle(name) {
  const n = (name || '').toLowerCase();
  if (/spin|turn|leg|offie|wrist|flight|twirl/.test(n)) return 'spin';
  if (/pace|bumrah|starc|cummins|fast|express|bolt|boult|shaheen|bouncer|quick|seam/.test(n)) return 'pace';
  return 'medium';
}

function getDeliveryTypePhrase(style, seed) {
  const spin = [
    'Flighted delivery',
    'Tossed-up leg-break',
    'Flat dart',
    'Dipping arm ball',
    'Looping off-break',
    'Fuller slider',
    'Slow, tempting one'
  ];
  const pace = [
    'Sharp yorker',
    'Hard-length ball',
    'Short bouncer',
    'Deceptive slower ball',
    'Full outswinger',
    'Nipping seam delivery',
    'Wide cutter'
  ];
  const medium = [
    'Good length ball',
    'Back-of-a-length delivery',
    'Full delivery',
    'Straight one',
    'Gentle cutter',
    'Tidy line just outside off'
  ];
  if (style === 'spin') return commPick(spin, seed, 1);
  if (style === 'pace') return commPick(pace, seed, 1);
  return commPick(medium, seed, 1);
}

function generateBallCommentaryText(d, ev, ctx) {
  const { bowler, batter, desc } = d;
  const { runs, isWicket } = ev;
  const seed = commHash(`${ctx.matchId}|${ctx.inningsIdx}|${ctx.ballIdx}|${d.over}|${batter}|${bowler}`);
  const roll = (seed % 1000) / 1000;
  const style = detectBowlerStyle(bowler);
  const ballType = getDeliveryTypePhrase(style, seed);

  if (!isWicket && desc && (desc.startsWith('Wide') || desc.startsWith('No Ball'))) {
    if (desc.startsWith('Wide')) {
      return commPick([
        `${bowler} strays down the leg side and concedes a wide to ${batter}.`,
        `Too wide outside off from ${bowler} — umpire stretches the arms.`,
        `Extra run gifted as ${bowler} misses the line slightly.`
      ], seed, 2);
    }
    return commPick([
      `Overstepping from ${bowler}! No ball called.`,
      `${bowler} pushes the crease too far — free run for ${batter}.`,
      `No ball signalled against ${bowler}. Extra delivery to come.`
    ], seed, 2);
  }
  if (!isWicket && desc && (desc.includes(' LB') || desc.includes(' B'))) {
    return commPick([
      `Sneaks past the bat of ${batter} and they scamper through for ${runs}.`,
      `Off the pad/past the keeper — quick ${runs} taken.`,
      `Good awareness by ${batter} to pinch ${runs} extra${runs === 1 ? '' : 's'}.`
    ], seed, 2);
  }

  if (isWicket) {
    const scoreTag = `${batter} departs for ${ctx.batterRuns} (${ctx.batterBalls}).`;
    const lower = (desc || '').toLowerCase();
    if (lower.includes('run out')) {
      return commPick([
        `Direct hit or sharp throw and ${batter} is short of the crease! ${scoreTag}`,
        `Mix-up in the middle — ${batter} is run out! ${scoreTag}`,
        `Brisk fielding breaks the partnership! ${scoreTag}`
      ], seed, 3);
    }
    if (lower.includes('lbw')) {
      return commPick([
        `${ballType} from ${bowler} traps ${batter} right in front — LBW! ${scoreTag}`,
        `Dead plumb! ${bowler} appeals and the finger goes up. ${scoreTag}`,
        `${batter} plays across the line and pays the price. ${scoreTag}`
      ], seed, 3);
    }
    if (lower.includes('c ')) {
      return commPick([
        `${ballType} from ${bowler}, ${batter} holes out and the catch is safely held! ${scoreTag}`,
        `Spliced into the air off ${bowler} and straight to the fielder! ${scoreTag}`,
        `Smart bowling from ${bowler} draws the false shot from ${batter}. ${scoreTag}`
      ], seed, 3);
    }
    if (lower.includes('st ')) {
      return commPick([
        `Out of the crease and beaten in flight by ${bowler} — stumped! ${scoreTag}`,
        `Quick glovework finishes ${batter} off ${bowler}. ${scoreTag}`
      ], seed, 3);
    }
    return commPick([
      `Cleaned up! ${ballType} from ${bowler} crashes into the stumps. ${scoreTag}`,
      `Through the gate! ${bowler} knocks ${batter} over. ${scoreTag}`,
      `Timber! ${batter} misses a straight one from ${bowler}. ${scoreTag}`
    ], seed, 3);
  }

  let base = '';
  const canDrop = ctx.ballsSinceDrop >= 18;
  const canMissRO = ctx.ballsSinceMissedRO >= 24;

  if (canDrop && roll < 0.025 && [0, 1, 2, 4].includes(runs)) {
    ctx.onDrop();
    base = commPick([
      `In the air off ${bowler}... DROPPED! Tough running chance put down as ${batter} escapes.`,
      `${ballType} from ${bowler}, thick edge — and it's grassed! Costly miss with ${batter} reprieved.`,
      `High catch goes up... put down in the deep! ${batter} breathes a sigh of relief.`
    ], seed, 4);
  } else if (canMissRO && roll >= 0.025 && roll < 0.038 && (runs === 1 || runs === 2)) {
    ctx.onMissedRO();
    base = commPick([
      `Quick single and a shy at the stumps... JUST misses! ${batter} dives home safely.`,
      `Tense run-out chance off ${bowler} — fumble in the infield lets ${batter} sneak through.`,
      `Direct hit would have had ${batter} out, but the throw whistles past the pegs.`
    ], seed, 4);
  } else if (roll >= 0.038 && roll < 0.11 && [0, 1, 2, 4].includes(runs)) {
    base = commPick([
      `${ballType} from ${bowler}, ${batter} splices it in the air... lands safely short of mid-on.`,
      `Skied into the gap off ${bowler} — falls safely between two fielders.`,
      `Mistimed loft from ${batter}, but there's nobody underneath it.`,
      `Leading edge balloons up off ${bowler} and drops safely in no-man's land.`
    ], seed, 5);
  } else if (runs === 6) {
    base = commPick([
      `${ballType} from ${bowler}, and ${batter} launches it clean over the rope for SIX!`,
      `Right out of the middle! ${batter} sends ${bowler} high and handsome for a maximum.`,
      `Swings through the line and clears the boundary comfortably — SIX off ${bowler}!`,
      `${batter} picks the length early from ${bowler} and muscles it into the distance.`,
      `No stopping that one — towering SIX from ${batter} off ${bowler}!`
    ], seed, 6);
  } else if (runs === 4) {
    base = commPick([
      `${ballType} from ${bowler}, ${batter} drives cleanly through the covers for FOUR.`,
      `Cracking cut shot from ${batter} — races away to the fence off ${bowler}.`,
      `Flicked off the pads with lovely timing by ${batter} for FOUR.`,
      `${bowler} gives a hint of width and ${batter} punishes it past point.`,
      `Short and pulled hard by ${batter} — bounces once and over the rope for FOUR.`,
      `Back-foot punch through the gap from ${batter}, effortless boundary.`
    ], seed, 7);
  } else if (runs === 0) {
    if (roll < 0.22) {
      base = commPick([
        `${ballType} from ${bowler} beats the outside edge of ${batter}! Close call.`,
        `Sharp bounce from ${bowler} whistles past ${batter}'s bat.`,
        `Inside edge onto the pad — ${bowler} keeps asking tough questions.`
      ], seed, 8);
    } else {
      base = commPick([
        `${ballType} from ${bowler}, solidly defended back down the pitch by ${batter}.`,
        `Tidy dot ball from ${bowler}. ${batter} can't pierce the ring.`,
        `${batter} watches closely and leaves/blocks safely off ${bowler}.`,
        `Right on the money from ${bowler}, no run on offer.`
      ], seed, 8);
    }
  } else if (runs === 1) {
    base = commPick([
      `${ballType} from ${bowler}, tucked neatly into square leg by ${batter} for a single.`,
      `Dropped into space with soft hands — easy single for ${batter}.`,
      `Nudged past mid-wicket by ${batter} to rotate the strike off ${bowler}.`,
      `Driven down the ground to long-on for a smart single.`,
      `Late dab behind point from ${batter}, picks up one off ${bowler}.`
    ], seed, 9);
  } else if (runs === 2) {
    base = commPick([
      `${ballType} from ${bowler}, clipped wide of deep square — comfortable two for ${batter}.`,
      `Pushed into the gap and good running yields a couple for ${batter}.`,
      `Worked off the hips by ${batter}; they hustle back for a second.`,
      `Driven firmly into the deep, easy two off ${bowler}.`
    ], seed, 10);
  } else if (runs === 3) {
    base = commPick([
      `Super placement by ${batter} off ${bowler} — three well-run runs.`,
      `Splits the outfielders cleanly; ${batter} comes back for the third.`,
      `Timed into the long boundary, chased down just before the rope for three.`
    ], seed, 11);
  } else {
    base = `${ballType} from ${bowler}: ${desc}`;
  }

  const notes = [];
  if (runs >= 4 && ctx.prevWasBoundary) {
    notes.push(`Back-to-back boundaries!`);
  } else if (runs >= 4 && ctx.prevConsecDots >= 3) {
    notes.push(`Breaks the shackles after ${ctx.prevConsecDots} straight dots.`);
  } else if (runs === 0 && ctx.consecDots >= 3) {
    notes.push(`That's ${ctx.consecDots} straight dot balls — pressure building on ${batter}.`);
  } else if (runs === 0 && ctx.consecDots === 2) {
    notes.push(`Two dots in a row.`);
  }

  if (ctx.crossedMilestone) {
    notes.push(`${batter} moves past ${ctx.crossedMilestone} (${ctx.batterRuns} off ${ctx.batterBalls})!`);
  } else if (ctx.batterBalls === 1) {
    notes.push(`${batter} faces their first ball.`);
  }

  if (ctx.inningsIdx === 1 && ctx.target !== null && ctx.ballsLeft > 0 && ctx.ballsLeft <= 24) {
    const needed = Math.max(0, ctx.target - ctx.cumRuns);
    if (needed > 0 && (isWicket || runs >= 4 || ctx.ballsLeft <= 12)) {
      notes.push(`${needed} needed off ${ctx.ballsLeft} ball${ctx.ballsLeft === 1 ? '' : 's'}.`);
    }
  } else if (ctx.inningsIdx === 0 && ctx.ballsLeft > 0 && ctx.ballsLeft <= 12 && runs >= 4) {
    notes.push(`Strong finish in the death overs.`);
  }

  return notes.length ? `${base} ${notes.join(' ')}` : base;
}

function buildCommentaryHTML(matchObj, inningsIdx, context = 'history') {
  const inn = matchObj.innings[inningsIdx];
  const batTeamName = matchObj.teams[inn.battingTeamIdx].name;
  const deliveries = inn.allDeliveries || [];

  if (!deliveries.length) {
    return `<p style="color:var(--text-muted); padding:0.75rem 0;">No commentary available for ${escapeHtml(batTeamName)} yet.</p>`;
  }

  const wv = buildMatchWinVizSeries(matchObj);
  const innWvPoints = wv.points.filter(p => p.innIdx === inningsIdx && p.xIdx > 0);
  const maxLegalBalls = (matchObj.oversPerInnings || 10) * 6;
  const target = inningsIdx === 1 ? (matchObj.innings[0].runs + 1) : null;

  const items = [];
  let legalBalls = 0;
  let cumRuns = 0;
  let cumWkts = 0;
  let overRuns = 0;
  let overWkts = 0;
  let consecDots = 0;
  let prevWasBoundary = false;
  let ballsSinceDrop = 99;
  let ballsSinceMissedRO = 99;
  const batterStatsLive = {};

  deliveries.forEach((d, idx) => {
    const ev = parseDeliveryRuns(d);
    const prevConsecDots = consecDots;

    cumRuns += ev.runs;
    overRuns += ev.runs;
    if (ev.isWicket) {
      cumWkts += 1;
      overWkts += 1;
      consecDots = 0;
    } else {
      consecDots = (ev.isLegal && ev.runs === 0) ? (consecDots + 1) : 0;
    }
    if (ev.isLegal) legalBalls += 1;

    if (!batterStatsLive[d.batter]) {
      batterStatsLive[d.batter] = { runs: 0, balls: 0 };
    }
    const prevBatRuns = batterStatsLive[d.batter].runs;
    const isExtraPen = d.desc && (d.desc.startsWith('Wide') || d.desc.startsWith('No Ball'));
    if (!isExtraPen) {
      batterStatsLive[d.batter].runs += ev.runs;
    }
    if (ev.isLegal || (d.desc && d.desc.startsWith('No Ball'))) {
      batterStatsLive[d.batter].balls += 1;
    }
    const newBatRuns = batterStatsLive[d.batter].runs;
    const newBatBalls = batterStatsLive[d.batter].balls;

    let crossedMilestone = null;
    for (const ms of [75, 50, 25, 20, 10]) {
      if (prevBatRuns < ms && newBatRuns >= ms) {
        crossedMilestone = ms;
        break;
      }
    }

    const wvPt = innWvPoints[idx];
    const isTP = wvPt && wvPt.isTurningPoint;
    const isBoundary = ev.runs === 4 || ev.runs === 6;

    const pillText = d.pill || inferPillFromDesc(d.desc);
    const pillCls = d.cls !== undefined ? d.cls : inferClassFromDesc(d.desc);

    let cardCls = '';
    if (ev.isWicket) cardCls = 'comm-wicket';
    else if (ev.runs === 6) cardCls = 'comm-six';
    else if (ev.runs === 4) cardCls = 'comm-boundary';

    let headline = `${d.bowler} to ${d.batter}`;
    if (ev.isWicket) headline += ` — WICKET!`;
    else if (ev.runs === 6) headline += ` — SIX!`;
    else if (ev.runs === 4) headline += ` — FOUR!`;

    const bodyText = generateBallCommentaryText(d, ev, {
      matchId: matchObj.id || 'm',
      inningsIdx,
      ballIdx: idx,
      consecDots,
      prevConsecDots,
      prevWasBoundary,
      batterRuns: newBatRuns,
      batterBalls: newBatBalls,
      crossedMilestone,
      cumRuns,
      target,
      ballsLeft: Math.max(0, maxLegalBalls - legalBalls),
      ballsSinceDrop,
      ballsSinceMissedRO,
      onDrop: () => { ballsSinceDrop = 0; },
      onMissedRO: () => { ballsSinceMissedRO = 0; }
    });

    ballsSinceDrop += 1;
    ballsSinceMissedRO += 1;
    prevWasBoundary = isBoundary;

    items.push({
      type: 'ball',
      isWicket: ev.isWicket,
      isBoundary,
      isOver: false,
      html: `
        <div class="comm-card ${cardCls}">
          <div class="comm-left">
            <span class="comm-over-num">${escapeHtml(d.over || '')}</span>
            <span class="ball-pill ${pillCls}" style="min-width:1.85rem; height:1.85rem; font-size:0.75rem;">${escapeHtml(pillText)}</span>
          </div>
          <div class="comm-body">
            <div class="comm-headline">
              <span>${escapeHtml(headline)}</span>
              ${isTP ? `<span class="comm-tp-badge">Turning Point ±${wvPt.swing}%</span>` : ''}
            </div>
            <div class="comm-text">${escapeHtml(bodyText)}</div>
          </div>
        </div>
      `
    });

    const isEndOfOver = (ev.isLegal && legalBalls % 6 === 0) || idx === deliveries.length - 1;
    if (isEndOfOver && legalBalls > 0) {
      const overNum = Math.ceil(legalBalls / 6);
      const team0Pct = wvPt ? wvPt.team0Pct : 50;
      const batPct = inningsIdx === 0 ? team0Pct : (100 - team0Pct);
      items.push({
        type: 'over',
        isWicket: false,
        isBoundary: false,
        isOver: true,
        html: `
          <div class="comm-over-card">
            <div>
              <div class="comm-over-title">End of Over ${overNum} — ${escapeHtml(batTeamName)}: ${cumRuns}/${cumWkts}</div>
              <div class="comm-over-sub">${overRuns} run${overRuns === 1 ? '' : 's'}, ${overWkts} wicket${overWkts === 1 ? '' : 's'} in this over • Bowler: ${escapeHtml(d.bowler)}</div>
            </div>
            <div style="font-size:0.8rem; font-weight:700; color:var(--text);">
              WinViz: ${escapeHtml(batTeamName)} ${batPct}%
            </div>
          </div>
        `
      });
      overRuns = 0;
      overWkts = 0;
    }
  });

  const filtered = items.filter(it => {
    if (selectedCommFilter === 'wickets') return it.isWicket;
    if (selectedCommFilter === 'boundaries') return it.isBoundary;
    if (selectedCommFilter === 'overs') return it.isOver;
    return true;
  }).reverse();

  return `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem; margin-bottom:0.7rem;">
      <strong style="color:var(--primary);">${escapeHtml(batTeamName)} — Live Commentary</strong>
      <div class="comm-filters" style="margin-bottom:0;">
        <button class="btn btn-xs ${selectedCommFilter === 'all' ? 'btn-primary' : ''}" onclick="setCommFilter('all', '${context}')">All</button>
        <button class="btn btn-xs ${selectedCommFilter === 'wickets' ? 'btn-danger' : ''}" onclick="setCommFilter('wickets', '${context}')">Wickets</button>
        <button class="btn btn-xs ${selectedCommFilter === 'boundaries' ? 'btn-secondary' : ''}" onclick="setCommFilter('boundaries', '${context}')">Boundaries</button>
        <button class="btn btn-xs ${selectedCommFilter === 'overs' ? 'btn-warning' : ''}" onclick="setCommFilter('overs', '${context}')">End of Over</button>
      </div>
    </div>
    <div class="comm-feed">
      ${filtered.length ? filtered.map(f => f.html).join('') : `<p style="color:var(--text-muted); padding:0.75rem 0;">No events match this filter.</p>`}
    </div>
  `;
}

/* ==========================================================================
   PLAYER OF THE MATCH (MVP) ENGINE
   ========================================================================== */
function calculateMVP(matchObj) {
  const scores = {};
  const addPlayer = (name, teamName) => {
    if (!scores[name]) {
      scores[name] = { name, teamName, pts: 0, runs: 0, balls: 0, wickets: 0, bowlRuns: 0 };
    }
    return scores[name];
  };

  (matchObj.innings || []).forEach(inn => {
    const batTeamName = matchObj.teams[inn.battingTeamIdx].name;
    const bowlTeamName = matchObj.teams[inn.bowlingTeamIdx].name;

    Object.values(inn.battingStats || {}).forEach(b => {
      if (b.status === 'DNB') return;
      const rec = addPlayer(b.name, batTeamName);
      rec.runs += b.runs || 0;
      rec.balls += b.balls || 0;
      rec.pts += (b.runs || 0) * 1.0 + (b.fours || 0) * 1.2 + (b.sixes || 0) * 2.2;
      if (b.balls >= 6 && (b.runs / b.balls) >= 1.5) rec.pts += 4;
    });

    Object.values(inn.bowlingStats || {}).forEach(bw => {
      if (bw.legalBalls <= 0 && bw.runs <= 0 && bw.wickets <= 0) return;
      const rec = addPlayer(bw.name, bowlTeamName);
      rec.wickets += bw.wickets || 0;
      rec.bowlRuns += bw.runs || 0;
      rec.pts += (bw.wickets || 0) * 18 + (bw.maidens || 0) * 8;
      if (bw.legalBalls >= 6) {
        const econ = bw.runs / (bw.legalBalls / 6);
        if (econ <= 5.0) rec.pts += 8;
        else if (econ <= 7.0) rec.pts += 4;
      }
    });
  });

  const sorted = Object.values(scores).sort((a, b) => b.pts - a.pts);
  if (!sorted.length) return null;
  const best = sorted[0];
  const parts = [];
  if (best.runs > 0 || best.balls > 0) parts.push(`${best.runs}(${best.balls})`);
  if (best.wickets > 0) parts.push(`${best.wickets}/${best.bowlRuns}`);
  return {
    name: best.name,
    teamName: best.teamName,
    pts: Math.round(best.pts),
    summary: parts.join(' & ')
  };
}

/* ==========================================================================
   SHARED DELIVERY & FORMATTING HELPERS
   ========================================================================== */
function inferPillFromDesc(desc) {
  if (!desc) return '•';
  if (desc.startsWith('WICKET')) return 'W';
  if (desc.startsWith('Wide')) return 'Wd';
  if (desc.startsWith('No Ball')) return 'NB';
  const m = desc.match(/^(\d+)/);
  if (m) return m[1] === '0' ? '•' : m[1];
  return '•';
}

function inferClassFromDesc(desc) {
  if (!desc) return '';
  if (desc.startsWith('WICKET')) return 'wicket';
  if (desc.startsWith('Wide') || desc.startsWith('No Ball') || desc.includes(' B') || desc.includes(' LB')) return 'extra';
  if (desc.startsWith('4')) return 'four';
  if (desc.startsWith('6')) return 'six';
  return '';
}

function formatOvers(legalBalls) {
  const overs = Math.floor(legalBalls / 6);
  const balls = legalBalls % 6;
  return `${overs}.${balls}`;
}

function formatBallNumber(legalBallCount) {
  const overIdx = Math.floor((legalBallCount - 1) / 6);
  const ballInOver = ((legalBallCount - 1) % 6) + 1;
  return `${overIdx}.${ballInOver}`;
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function syncFromMatchesJson() {
  try {
    const res = await fetch(`matches.json?v=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;

    const raw = await res.json();
    const payload = raw && raw.data ? raw.data : raw;
    if (!payload || typeof payload !== 'object') return;

    if (Array.isArray(payload.teams) && payload.teams.length > 0) {
      appState.teams = payload.teams;
    }

    if (Array.isArray(payload.history)) {
      appState.history = payload.history;
    }

    if (payload.currentMatch) {
      appState.currentMatch = payload.currentMatch;
    }

    if (typeof saveState === 'function') saveState();
    if (typeof renderSetupView === 'function') renderSetupView();
    if (typeof renderHistoryView === 'function') renderHistoryView();
    if (typeof renderScoreboard === 'function') renderScoreboard();
    if (typeof renderCareerStats === 'function') renderCareerStats();
  } catch (err) {
    console.error('Failed to load matches.json:', err);
  }
}

syncFromMatchesJson();
