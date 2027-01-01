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

function buildWinVizChartHTML(matchObj) {
  const wv = buildMatchWinVizSeries(matchObj);
  const pts = wv.points;

  if (pts.length <= 1) {
    return `<div class="winviz-chart-box"><p style="color:var(--text-muted);">Waiting for deliveries to plot the WinViz graph...</p></div>`;
  }

  const W = 820;
  const H = 260;
  const padL = 42, padR = 18, padT = 22, padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxX = Math.max(1, pts.length - 1);

  const getX = i => padL + (i / maxX) * plotW;
  const getY = pct => padT + ((100 - pct) / 100) * plotH;

  const linePts = pts.map((p, i) => `${getX(i).toFixed(1)},${getY(p.team0Pct).toFixed(1)}`).join(' ');
  const areaPath = `M ${getX(0).toFixed(1)},${getY(50).toFixed(1)} ` +
    pts.map((p, i) => `L ${getX(i).toFixed(1)},${getY(p.team0Pct).toFixed(1)}`).join(' ') +
    ` L ${getX(pts.length - 1).toFixed(1)},${getY(50).toFixed(1)} Z`;

  const innBreakIdx = pts.findIndex(p => p.innIdx === 1);
  const breakLineHTML = innBreakIdx > 0
    ? `<line x1="${getX(innBreakIdx).toFixed(1)}" y1="${padT}" x2="${getX(innBreakIdx).toFixed(1)}" y2="${H - padB}" stroke="#f59e0b" stroke-width="1.5" stroke-dasharray="4 4" />
       <text x="${getX(innBreakIdx).toFixed(1)}" y="${padT - 6}" fill="#fbbf24" font-size="10" font-weight="700" text-anchor="middle">2nd Inn</text>`
    : '';

  const markerDotsHTML = pts.map((p, i) => {
    if (!p.isWicket && !p.isTurningPoint) return '';
    const fill = p.isWicket ? '#ef4444' : '#f59e0b';
    const r = p.isTurningPoint ? 4.8 : 3.8;
    const tpTag = p.isTurningPoint ? ` • Turning Point (±${p.swing}%)` : '';
    return `<circle cx="${getX(i).toFixed(1)}" cy="${getY(p.team0Pct).toFixed(1)}" r="${r}" fill="${fill}" stroke="#0f172a" stroke-width="1.2">
      <title>${escapeHtml(p.label)} (${escapeHtml(p.score)}) — ${escapeHtml(wv.team0Name)}: ${p.team0Pct}% | ${escapeHtml(p.note)}${escapeHtml(tpTag)}</title>
    </circle>`;
  }).join('');

  const summaryRows = [];
  for (let innIdx = 0; innIdx < 2; innIdx++) {
    const innPts = pts.filter((p, idx) => idx > 0 && p.innIdx === innIdx);
    if (!innPts.length) continue;
    const step = 6;
    for (let i = Math.min(step - 1, innPts.length - 1); i < innPts.length; i += step) {
      const p = innPts[i];
      summaryRows.push(p);
      if (i + step >= innPts.length && i !== innPts.length - 1) {
        summaryRows.push(innPts[innPts.length - 1]);
      }
    }
  }

  const rowsHTML = summaryRows.map(p => `
    <tr>
      <td><strong>${escapeHtml(p.label)}</strong></td>
      <td>${escapeHtml(p.score)}</td>
      <td class="num" style="color:#34d399; font-weight:700;">${p.team0Pct}%</td>
      <td class="num" style="color:#60a5fa; font-weight:700;">${100 - p.team0Pct}%</td>
    </tr>
  `).join('');

  return `
    <div class="winviz-chart-box">
      <div class="winviz-legend">
        <div>
          <span style="margin-right:1rem;"><span class="winviz-dot" style="background:#10b981;"></span>${escapeHtml(wv.team0Name)} (${wv.latestTeam0Pct}%)</span>
          <span style="margin-right:1rem;"><span class="winviz-dot" style="background:#3b82f6;"></span>${escapeHtml(wv.team1Name)} (${100 - wv.latestTeam0Pct}%)</span>
          <span><span class="winviz-dot" style="background:#ef4444;"></span>Wicket</span>
        </div>
        <span style="font-size:0.78rem; color:var(--text-muted);">Par: ${wv.parInfo.parTotal} (${wv.parInfo.parRPO.toFixed(1)} RPO)</span>
      </div>

      <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;">
        <line x1="${padL}" y1="${getY(100)}" x2="${W - padR}" y2="${getY(100)}" stroke="#334155" stroke-width="1" />
        <line x1="${padL}" y1="${getY(75)}" x2="${W - padR}" y2="${getY(75)}" stroke="#1e293b" stroke-width="1" stroke-dasharray="3 3" />
        <line x1="${padL}" y1="${getY(50)}" x2="${W - padR}" y2="${getY(50)}" stroke="#64748b" stroke-width="1.2" stroke-dasharray="5 5" />
        <line x1="${padL}" y1="${getY(25)}" x2="${W - padR}" y2="${getY(25)}" stroke="#1e293b" stroke-width="1" stroke-dasharray="3 3" />
        <line x1="${padL}" y1="${getY(0)}" x2="${W - padR}" y2="${getY(0)}" stroke="#334155" stroke-width="1" />

        <text x="${padL - 8}" y="${getY(100) + 4}" fill="#94a3b8" font-size="10" text-anchor="end">100%</text>
        <text x="${padL - 8}" y="${getY(75) + 4}" fill="#94a3b8" font-size="10" text-anchor="end">75%</text>
        <text x="${padL - 8}" y="${getY(50) + 4}" fill="#cbd5e1" font-size="10" font-weight="700" text-anchor="end">50%</text>
        <text x="${padL - 8}" y="${getY(25) + 4}" fill="#94a3b8" font-size="10" text-anchor="end">25%</text>
        <text x="${padL - 8}" y="${getY(0) + 4}" fill="#94a3b8" font-size="10" text-anchor="end">0%</text>

        <path d="${areaPath}" fill="rgba(16, 185, 129, 0.14)" />
        ${breakLineHTML}
        <polyline fill="none" stroke="#10b981" stroke-width="2.5" stroke-linejoin="round" points="${linePts}" />
        ${markerDotsHTML}

        <text x="${padL}" y="${H - 10}" fill="#94a3b8" font-size="10">0.0</text>
        <text x="${W - padR}" y="${H - 10}" fill="#94a3b8" font-size="10" text-anchor="end">End (${escapeHtml(pts[pts.length - 1].label)})</text>
      </svg>

      ${rowsHTML ? `
      <div class="table-wrap" style="margin-top:1rem;">
        <table>
          <thead>
            <tr>
              <th>Over</th>
              <th>Score</th>
              <th class="num">${escapeHtml(wv.team0Name)}</th>
              <th class="num">${escapeHtml(wv.team1Name)}</th>
            </tr>
          </thead>
          <tbody>${rowsHTML}</tbody>
        </table>
      </div>` : ''}
    </div>
  `;
}
