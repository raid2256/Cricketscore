/* ==========================================================================
   MATCH HISTORY, RIVALRY CARD & LIFETIME CAREER STATS
   ========================================================================== */
function renderRivalryCard() {
  const card = document.getElementById('rivalry-card');
  if (!card) return;
  if (!appState.history.length) {
    card.style.display = 'none';
    return;
  }

  const t0Name = appState.teams[0].name;
  const t1Name = appState.teams[1].name;
  let t0Wins = 0, t1Wins = 0, ties = 0;
  const form = [];

  appState.history.forEach(m => {
    const aName = m.teams[m.innings[0].battingTeamIdx].name;
    const bName = m.teams[m.innings[1].battingTeamIdx].name;
    const r0 = m.innings[0].runs || 0;
    const r1 = m.innings[1].runs || 0;
    const isPair = (aName === t0Name && bName === t1Name) || (aName === t1Name && bName === t0Name);
    if (!isPair) return;

    if (r0 === r1) {
      ties += 1;
      form.push('T');
    } else {
      const winner = r0 > r1 ? aName : bName;
      if (winner === t0Name) { t0Wins += 1; form.push('W'); }
      else { t1Wins += 1; form.push('L'); }
    }
  });

  const total = t0Wins + t1Wins + ties;
  if (total === 0) {
    card.style.display = 'none';
    return;
  }

  const formPills = form.slice(0, 6).reverse().map(res => {
    const cls = res === 'W' ? 'win' : (res === 'L' ? 'loss' : 'tie');
    return `<span class="form-pill ${cls}" title="${escapeHtml(t0Name)} ${res === 'W' ? 'Win' : (res === 'L' ? 'Loss' : 'Tie')}">${res}</span>`;
  }).join('');

  card.style.display = 'block';
  card.innerHTML = `
    <div class="card-title" style="margin-bottom:0.5rem;">
      <span>Head-to-Head Rivalry: ${escapeHtml(t0Name)} vs ${escapeHtml(t1Name)}</span>
      <span style="font-size:0.78rem; color:var(--text-muted);">${total} Match${total === 1 ? '' : 'es'}</span>
    </div>
    <div class="rivalry-grid">
      <div class="rivalry-stat">
        <div class="rivalry-stat-label">${escapeHtml(t0Name)}</div>
        <div class="rivalry-stat-val" style="color:var(--primary);">${t0Wins}</div>
      </div>
      <div class="rivalry-stat">
        <div class="rivalry-stat-label">Ties</div>
        <div class="rivalry-stat-val" style="color:var(--text-muted);">${ties}</div>
      </div>
      <div class="rivalry-stat">
        <div class="rivalry-stat-label">${escapeHtml(t1Name)}</div>
        <div class="rivalry-stat-val" style="color:var(--secondary);">${t1Wins}</div>
      </div>
      <div class="rivalry-stat">
        <div class="rivalry-stat-label">Recent Form (${escapeHtml(t0Name)})</div>
        <div class="rivalry-stat-val"><span class="form-pills">${formPills}</span></div>
      </div>
    </div>
  `;
}

function renderHistoryView() {
  renderRivalryCard();
  const countEl = document.getElementById('history-count');
  const listEl = document.getElementById('history-list');
  countEl.textContent = appState.history.length;

  if (appState.history.length === 0) {
    listEl.innerHTML = `<p style="color:var(--text-muted); padding:1rem 0;">No completed matches saved yet.</p>`;
    return;
  }

  listEl.innerHTML = appState.history.map((m, idx) => {
    const t0 = m.teams[m.innings[0].battingTeamIdx].name;
    const t1 = m.teams[m.innings[1].battingTeamIdx].name;
    const s0 = `${m.innings[0].runs}/${m.innings[0].wickets} (${formatOvers(m.innings[0].legalBalls)} ov)`;
    const s1 = `${m.innings[1].runs}/${m.innings[1].wickets} (${formatOvers(m.innings[1].legalBalls)} ov)`;
    const dateStr = new Date(m.completedDate || m.date).toLocaleDateString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
    });
    const mvp = m.mvp || calculateMVP(m);

    return `
      <div style="border:1px solid var(--border); border-radius:0.5rem; padding:1rem; margin-bottom:0.75rem; background:var(--bg); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.75rem;">
        <div>
          <div style="font-size:0.8rem; color:var(--text-muted);">${dateStr} • ${m.oversPerInnings} Overs</div>
          <div style="font-weight:700; font-size:1.05rem; margin:0.2rem 0;">
            ${escapeHtml(t0)} (${s0}) vs ${escapeHtml(t1)} (${s1})
          </div>
          <div style="color:var(--primary); font-weight:700; font-size:0.9rem;">${escapeHtml(m.result || 'Completed')}</div>
          ${mvp ? `<div class="mvp-badge">🏆 MVP: ${escapeHtml(mvp.name)} (${escapeHtml(mvp.summary)})</div>` : ''}
        </div>
        <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
          <button class="btn btn-sm btn-secondary" onclick="viewMatchDetail(${idx}, 'scorecard')">Scorecard</button>
          <button class="btn btn-sm" onclick="viewMatchDetail(${idx}, 'commentary')">Commentary</button>
          <button class="btn btn-sm" onclick="viewMatchDetail(${idx}, 'charts')">Charts</button>
          <button class="btn btn-sm" onclick="viewMatchDetail(${idx}, 'winviz')">WinViz</button>
          <button class="btn btn-sm btn-danger" onclick="deleteHistoryMatch(${idx})">Delete</button>
        </div>
      </div>
    `;
  }).join('');
}

function viewMatchDetail(idx, tab = 'scorecard') {
  selectedHistoryMatchIdx = idx;
  selectedHistoryDetailTab = tab;
  const m = appState.history[idx];
  if (!m) return;

  const card = document.getElementById('history-detail-card');
  document.getElementById('history-detail-title').textContent = `Match Details — ${m.result}`;

  const tabMap = {
    scorecard: 'hist-tab-scorecard',
    bbb: 'hist-tab-bbb',
    commentary: 'hist-tab-commentary',
    charts: 'hist-tab-charts',
    winviz: 'hist-tab-winviz'
  };
  Object.entries(tabMap).forEach(([k, id]) => {
    const el = document.getElementById(id);
    if (el) el.className = `btn btn-sm ${tab === k ? 'btn-primary' : ''}`;
  });

  const content = document.getElementById('history-detail-content');
  if (tab === 'scorecard') {
    content.innerHTML = `
      <div style="margin-bottom:1.5rem;">${buildScorecardHTML(m, 0)}</div>
      <hr style="border-color:var(--border); margin:1.5rem 0;">
      <div>${buildScorecardHTML(m, 1)}</div>
    `;
  } else if (tab === 'bbb') {
    content.innerHTML = `
      <div style="margin-bottom:1.5rem;">${buildBallByBallHTML(m, 0)}</div>
      <hr style="border-color:var(--border); margin:1.5rem 0;">
      <div>${buildBallByBallHTML(m, 1)}</div>
    `;
  } else if (tab === 'commentary') {
    content.innerHTML = `
      <div style="margin-bottom:1.5rem;">${buildCommentaryHTML(m, 0, 'history')}</div>
      <hr style="border-color:var(--border); margin:1.5rem 0;">
      <div>${buildCommentaryHTML(m, 1, 'history')}</div>
    `;
  } else if (tab === 'charts') {
    content.innerHTML = buildWormAndManhattanHTML(m);
  } else {
    content.innerHTML = buildWinVizChartHTML(m);
  }

  card.style.display = 'block';
  card.scrollIntoView({ behavior: 'smooth' });
}

function switchHistoryDetailTab(tab) {
  if (selectedHistoryMatchIdx !== null) {
    viewMatchDetail(selectedHistoryMatchIdx, tab);
  }
}

function deleteHistoryMatch(idx) {
  if (!confirm('Delete this match from history? Career stats will automatically recalculate.')) return;
  appState.history.splice(idx, 1);
  saveState();
  document.getElementById('history-detail-card').style.display = 'none';
  renderHistoryView();
  showToast('Match deleted');
}

function clearMatchHistory() {
  if (!appState.history.length) return;
  if (!confirm('Delete ALL saved matches and reset career stats?')) return;
  appState.history = [];
  saveState();
  document.getElementById('history-detail-card').style.display = 'none';
  renderHistoryView();
  showToast('Match history cleared');
}

function switchStatsTab(tab) {
  const isBat = tab === 'batting';
  document.getElementById('stats-batting-wrap').style.display = isBat ? 'block' : 'none';
  document.getElementById('stats-bowling-wrap').style.display = isBat ? 'none' : 'block';
  document.getElementById('tab-bat-stats').className = `btn btn-sm ${isBat ? 'btn-primary' : ''}`;
  document.getElementById('tab-bowl-stats').className = `btn btn-sm ${!isBat ? 'btn-primary' : ''}`;
}

function renderCareerStats() {
  const statsMap = {};
  const teamNamesSet = new Set();

  const ensurePlayer = (name, teamName) => {
    if (!statsMap[name]) {
      statsMap[name] = {
        name,
        teams: new Set(),
        matches: 0,
        innings: 0,
        notOuts: 0,
        runs: 0,
        ballsFaced: 0,
        highScore: 0,
        highScoreNotOut: false,
        fours: 0,
        sixes: 0,
        legalBallsBowled: 0,
        runsConceded: 0,
        wickets: 0,
        bestWickets: 0,
        bestRuns: Infinity
      };
    }
    if (teamName) {
      statsMap[name].teams.add(teamName);
      teamNamesSet.add(teamName);
    }
    return statsMap[name];
  };

  appState.teams.forEach(t => {
    t.players.forEach(p => ensurePlayer(p, t.name));
  });

  appState.history.forEach(match => {
    const participantsInMatch = new Set();

    match.innings.forEach(inn => {
      const batTeamName = match.teams[inn.battingTeamIdx].name;
      const bowlTeamName = match.teams[inn.bowlingTeamIdx].name;

      match.teams[inn.battingTeamIdx].players.forEach(p => {
        ensurePlayer(p, batTeamName);
        participantsInMatch.add(p);
      });
      match.teams[inn.bowlingTeamIdx].players.forEach(p => {
        ensurePlayer(p, bowlTeamName);
        participantsInMatch.add(p);
      });

      Object.values(inn.battingStats).forEach(b => {
        const rec = ensurePlayer(b.name, batTeamName);
        if (b.status !== 'DNB') {
          rec.innings += 1;
          const isNotOut = b.status === 'batting';
          if (isNotOut) rec.notOuts += 1;
          rec.runs += b.runs;
          rec.ballsFaced += b.balls;
          rec.fours += b.fours;
          rec.sixes += b.sixes;

          if (b.runs > rec.highScore || (b.runs === rec.highScore && isNotOut && !rec.highScoreNotOut)) {
            rec.highScore = b.runs;
            rec.highScoreNotOut = isNotOut;
          }
        }
      });

      Object.values(inn.bowlingStats).forEach(bw => {
        const rec = ensurePlayer(bw.name, bowlTeamName);
        if (bw.legalBalls > 0 || bw.runs > 0 || bw.wickets > 0) {
          rec.legalBallsBowled += bw.legalBalls;
          rec.runsConceded += bw.runs;
          rec.wickets += bw.wickets;

          if (bw.wickets > rec.bestWickets || (bw.wickets === rec.bestWickets && bw.runs < rec.bestRuns)) {
            rec.bestWickets = bw.wickets;
            rec.bestRuns = bw.runs;
          }
        }
      });
    });

    participantsInMatch.forEach(p => {
      if (statsMap[p]) statsMap[p].matches += 1;
    });
  });

  const filterSel = document.getElementById('stats-team-filter');
  const currentFilter = filterSel.value;
  filterSel.innerHTML = `<option value="all">All Teams / Players</option>` +
    Array.from(teamNamesSet).map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('');
  if (Array.from(teamNamesSet).includes(currentFilter)) {
    filterSel.value = currentFilter;
  }

  const selectedTeam = filterSel.value;
  const playersList = Object.values(statsMap).filter(p =>
    selectedTeam === 'all' || p.teams.has(selectedTeam)
  );

  const batSorted = [...playersList].sort((a, b) => b.runs - a.runs || b.highScore - a.highScore);
  const batBody = document.getElementById('career-batting-body');
  batBody.innerHTML = batSorted.map(p => {
    const dismissals = p.innings - p.notOuts;
    const avg = dismissals > 0 ? (p.runs / dismissals).toFixed(2) : (p.runs > 0 ? p.runs.toFixed(2) : '0.00');
    const sr = p.ballsFaced > 0 ? ((p.runs / p.ballsFaced) * 100).toFixed(1) : '0.0';
    const hsStr = p.innings > 0 ? `${p.highScore}${p.highScoreNotOut ? '*' : ''}` : '-';
    const teamDisplay = Array.from(p.teams).join(', ');

    return `
      <tr>
        <td><strong>${escapeHtml(p.name)}</strong></td>
        <td style="color:var(--text-muted); font-size:0.85rem;">${escapeHtml(teamDisplay)}</td>
        <td class="num">${p.matches}</td>
        <td class="num">${p.innings}</td>
        <td class="num">${p.notOuts}</td>
        <td class="num"><strong>${p.runs}</strong></td>
        <td class="num">${hsStr}</td>
        <td class="num">${avg}</td>
        <td class="num">${sr}</td>
        <td class="num">${p.fours}</td>
        <td class="num">${p.sixes}</td>
      </tr>
    `;
  }).join('');

  const bowlSorted = [...playersList].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded);
  const bowlBody = document.getElementById('career-bowling-body');
  bowlBody.innerHTML = bowlSorted.map(p => {
    const oversStr = formatOvers(p.legalBallsBowled);
    const ovFloat = p.legalBallsBowled / 6;
    const avg = p.wickets > 0 ? (p.runsConceded / p.wickets).toFixed(2) : '-';
    const econ = ovFloat > 0 ? (p.runsConceded / ovFloat).toFixed(2) : '0.00';
    const bestStr = (p.legalBallsBowled > 0 || p.wickets > 0)
      ? `${p.bestWickets}/${p.bestRuns === Infinity ? 0 : p.bestRuns}`
      : '-';
    const teamDisplay = Array.from(p.teams).join(', ');

    return `
      <tr>
        <td><strong>${escapeHtml(p.name)}</strong></td>
        <td style="color:var(--text-muted); font-size:0.85rem;">${escapeHtml(teamDisplay)}</td>
        <td class="num">${p.matches}</td>
        <td class="num">${oversStr}</td>
        <td class="num">${p.runsConceded}</td>
        <td class="num"><strong>${p.wickets}</strong></td>
        <td class="num">${bestStr}</td>
        <td class="num">${avg}</td>
        <td class="num">${econ}</td>
      </tr>
    `;
  }).join('');
}
