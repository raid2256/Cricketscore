/* ==========================================================================
   WORM & MANHATTAN CHARTS
   ========================================================================== */
function getPerOverStats(inn) {
  const overs = [];
  let cumRuns = 0;
  let current = { over: 1, runs: 0, wickets: 0, cumRuns: 0, wicketPoints: [] };
  let legalBalls = 0;

  (inn.allDeliveries || []).forEach(d => {
    const ev = parseDeliveryRuns(d);
    const overIdx = Math.floor(legalBalls / 6);
    while (overs.length < overIdx) {
      overs.push({ ...current });
      current = { over: overs.length + 1, runs: 0, wickets: 0, cumRuns, wicketPoints: [] };
    }
    current.runs += ev.runs;
    cumRuns += ev.runs;
    current.cumRuns = cumRuns;
    if (ev.isWicket) {
      current.wickets += 1;
      current.wicketPoints.push(cumRuns);
    }
    if (ev.isLegal) legalBalls += 1;
    if (ev.isLegal && legalBalls % 6 === 0) {
      overs.push({ ...current });
      current = { over: overs.length + 1, runs: 0, wickets: 0, cumRuns, wicketPoints: [] };
    }
  });

  if (current.runs > 0 || current.wickets > 0 || (legalBalls % 6 !== 0 && overs.length * 6 < legalBalls)) {
    overs.push({ ...current });
  }
  return overs;
}

function buildWormAndManhattanHTML(matchObj) {
  const t0Name = matchObj.teams[matchObj.innings[0].battingTeamIdx].name;
  const t1Name = matchObj.teams[matchObj.innings[1].battingTeamIdx].name;
  const ov0 = getPerOverStats(matchObj.innings[0]);
  const ov1 = getPerOverStats(matchObj.innings[1]);

  if (!ov0.length && !ov1.length) {
    return `<div class="winviz-chart-box"><p style="color:var(--text-muted);">Waiting for deliveries to generate Worm &amp; Manhattan charts...</p></div>`;
  }

  const maxOvers = Math.max(matchObj.oversPerInnings || 1, ov0.length, ov1.length);
  const maxCumRuns = Math.max(10, matchObj.innings[0].runs || 0, matchObj.innings[1].runs || 0);
  const maxOverRuns = Math.max(6, ...ov0.map(o => o.runs), ...ov1.map(o => o.runs));

  // WORM CHART SVG
  const W = 820, H = 250, padL = 44, padR = 20, padT = 22, padB = 34;
  const pW = W - padL - padR, pH = H - padT - padB;
  const wx = o => padL + (o / Math.max(1, maxOvers)) * pW;
  const wy = r => padT + (1 - r / maxCumRuns) * pH;

  const pts0 = `M ${wx(0).toFixed(1)},${wy(0).toFixed(1)} ` + ov0.map(o => `L ${wx(o.over).toFixed(1)},${wy(o.cumRuns).toFixed(1)}`).join(' ');
  const pts1 = `M ${wx(0).toFixed(1)},${wy(0).toFixed(1)} ` + ov1.map(o => `L ${wx(o.over).toFixed(1)},${wy(o.cumRuns).toFixed(1)}`).join(' ');

  const wktDots0 = ov0.flatMap(o => o.wicketPoints.map(r =>
    `<circle cx="${wx(o.over).toFixed(1)}" cy="${wy(r).toFixed(1)}" r="4" fill="#ef4444" stroke="#0f172a" stroke-width="1"><title>${escapeHtml(t0Name)} Wicket (Ov ${o.over}, ${r} runs)</title></circle>`
  )).join('');
  const wktDots1 = ov1.flatMap(o => o.wicketPoints.map(r =>
    `<circle cx="${wx(o.over).toFixed(1)}" cy="${wy(r).toFixed(1)}" r="4" fill="#fbbf24" stroke="#0f172a" stroke-width="1"><title>${escapeHtml(t1Name)} Wicket (Ov ${o.over}, ${r} runs)</title></circle>`
  )).join('');

  // MANHATTAN CHART SVG
  const MH = 230, mpH = MH - padT - padB;
  const groupW = pW / Math.max(1, maxOvers);
  const barW = Math.max(4, Math.min(18, (groupW - 6) / 2));
  const my = r => padT + (1 - r / maxOverRuns) * mpH;

  let manBars = '';
  for (let i = 1; i <= maxOvers; i++) {
    const o0 = ov0.find(x => x.over === i);
    const o1 = ov1.find(x => x.over === i);
    const gx = padL + (i - 1) * groupW + (groupW / 2);

    if (o0) {
      const h0 = Math.max(2, (o0.runs / maxOverRuns) * mpH);
      manBars += `<rect x="${(gx - barW - 1).toFixed(1)}" y="${(padT + mpH - h0).toFixed(1)}" width="${barW.toFixed(1)}" height="${h0.toFixed(1)}" rx="2" fill="#10b981"><title>${escapeHtml(t0Name)} Ov ${i}: ${o0.runs} runs, ${o0.wickets}w</title></rect>`;
      if (o0.wickets > 0) {
        manBars += `<circle cx="${(gx - barW / 2 - 1).toFixed(1)}" cy="${(padT + mpH - h0 - 6).toFixed(1)}" r="3.5" fill="#ef4444" />`;
      }
    }
    if (o1) {
      const h1 = Math.max(2, (o1.runs / maxOverRuns) * mpH);
      manBars += `<rect x="${(gx + 1).toFixed(1)}" y="${(padT + mpH - h1).toFixed(1)}" width="${barW.toFixed(1)}" height="${h1.toFixed(1)}" rx="2" fill="#3b82f6"><title>${escapeHtml(t1Name)} Ov ${i}: ${o1.runs} runs, ${o1.wickets}w</title></rect>`;
      if (o1.wickets > 0) {
        manBars += `<circle cx="${(gx + barW / 2 + 1).toFixed(1)}" cy="${(padT + mpH - h1 - 6).toFixed(1)}" r="3.5" fill="#fbbf24" />`;
      }
    }
    manBars += `<text x="${gx.toFixed(1)}" y="${MH - 12}" fill="#94a3b8" font-size="10" text-anchor="middle">${i}</text>`;
  }

  return `
    <div class="chart-grid">
      <div class="winviz-chart-box">
        <div class="winviz-legend">
          <div>
            <span style="font-weight:800; margin-right:1rem;">Worm Chart (Cumulative Runs)</span>
            <span style="margin-right:0.8rem;"><span class="winviz-dot" style="background:#10b981;"></span>${escapeHtml(t0Name)}</span>
            <span><span class="winviz-dot" style="background:#3b82f6;"></span>${escapeHtml(t1Name)}</span>
          </div>
          <span style="font-size:0.76rem; color:var(--text-muted);">Dots = Wickets</span>
        </div>
        <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;">
          <line x1="${padL}" y1="${wy(0)}" x2="${W - padR}" y2="${wy(0)}" stroke="#334155" stroke-width="1" />
          <line x1="${padL}" y1="${wy(maxCumRuns / 2)}" x2="${W - padR}" y2="${wy(maxCumRuns / 2)}" stroke="#1e293b" stroke-width="1" stroke-dasharray="3 3" />
          <line x1="${padL}" y1="${wy(maxCumRuns)}" x2="${W - padR}" y2="${wy(maxCumRuns)}" stroke="#334155" stroke-width="1" />
          <text x="${padL - 8}" y="${wy(0) + 4}" fill="#94a3b8" font-size="10" text-anchor="end">0</text>
          <text x="${padL - 8}" y="${wy(maxCumRuns / 2) + 4}" fill="#94a3b8" font-size="10" text-anchor="end">${Math.round(maxCumRuns / 2)}</text>
          <text x="${padL - 8}" y="${wy(maxCumRuns) + 4}" fill="#94a3b8" font-size="10" text-anchor="end">${maxCumRuns}</text>
          ${ov0.length ? `<path d="${pts0}" fill="none" stroke="#10b981" stroke-width="2.5" stroke-linejoin="round" />` : ''}
          ${ov1.length ? `<path d="${pts1}" fill="none" stroke="#3b82f6" stroke-width="2.5" stroke-linejoin="round" />` : ''}
          ${wktDots0}${wktDots1}
          <text x="${padL}" y="${H - 10}" fill="#94a3b8" font-size="10">0</text>
          <text x="${W - padR}" y="${H - 10}" fill="#94a3b8" font-size="10" text-anchor="end">Over ${maxOvers}</text>
        </svg>
      </div>

      <div class="winviz-chart-box">
        <div class="winviz-legend">
          <div>
            <span style="font-weight:800; margin-right:1rem;">Manhattan Chart (Runs Per Over)</span>
            <span style="margin-right:0.8rem;"><span class="winviz-dot" style="background:#10b981;"></span>${escapeHtml(t0Name)}</span>
            <span><span class="winviz-dot" style="background:#3b82f6;"></span>${escapeHtml(t1Name)}</span>
          </div>
          <span style="font-size:0.76rem; color:var(--text-muted);">Dots above bar = Wicket in over</span>
        </div>
        <svg viewBox="0 0 ${W} ${MH}" style="width:100%; height:auto; display:block;">
          <line x1="${padL}" y1="${my(0)}" x2="${W - padR}" y2="${my(0)}" stroke="#334155" stroke-width="1" />
          <line x1="${padL}" y1="${my(maxOverRuns)}" x2="${W - padR}" y2="${my(maxOverRuns)}" stroke="#1e293b" stroke-width="1" stroke-dasharray="3 3" />
          <text x="${padL - 8}" y="${my(0) + 4}" fill="#94a3b8" font-size="10" text-anchor="end">0</text>
          <text x="${padL - 8}" y="${my(maxOverRuns) + 4}" fill="#94a3b8" font-size="10" text-anchor="end">${maxOverRuns}</text>
          ${manBars}
        </svg>
      </div>
    </div>
  `;
}
