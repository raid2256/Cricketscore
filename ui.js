/* ==========================================================================
   NAVIGATION & MODAL HELPERS
   ========================================================================== */
function switchView(viewName) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));

  document.getElementById(`view-${viewName}`).classList.add('active');
  const navBtn = document.getElementById(`nav-${viewName}`);
  if (navBtn) navBtn.classList.add('active');

  if (viewName === 'setup') renderSetupView();
  if (viewName === 'live') renderLiveView();
  if (viewName === 'history') renderHistoryView();
  if (viewName === 'stats') renderCareerStats();
}

function openModal(id) {
  document.getElementById(id).classList.add('open');
}

function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

/* ==========================================================================
   SETUP VIEW & TEAM/PLAYER MANAGEMENT
   ========================================================================== */
function renderSetupView() {
  const resumeBanner = document.getElementById('resume-match-banner');
  const resumeBtn = document.getElementById('resume-match-btn');
  const activeWarning = document.getElementById('active-match-warning');

  if (appState.currentMatch) {
    const m = appState.currentMatch;
    const inn = m.innings[m.currentInningsIndex];
    const batName = m.teams[inn.battingTeamIdx].name;
    const summaryText = `${m.teams[0].name} vs ${m.teams[1].name} — ${m.currentInningsIndex === 0 ? '1st' : '2nd'} Innings: ${batName} ${inn.runs}/${inn.wickets} (${formatOvers(inn.legalBalls)}/${m.oversPerInnings} ov)`;

    if (resumeBanner) {
      document.getElementById('resume-match-desc').textContent = summaryText;
      resumeBanner.style.display = 'flex';
    }
    if (resumeBtn) resumeBtn.style.display = 'inline-flex';
    if (activeWarning) activeWarning.style.display = 'inline-flex';
  } else {
    if (resumeBanner) resumeBanner.style.display = 'none';
    if (resumeBtn) resumeBtn.style.display = 'none';
    if (activeWarning) activeWarning.style.display = 'none';
  }

  const batFirstSel = document.getElementById('setup-bat-first');
  if (batFirstSel) {
    const prevBatFirst = batFirstSel.value;
    batFirstSel.innerHTML = `
      <option value="0">${escapeHtml(appState.teams[0].name)}</option>
      <option value="1">${escapeHtml(appState.teams[1].name)}</option>
    `;
    if (prevBatFirst === '0' || prevBatFirst === '1') batFirstSel.value = prevBatFirst;
  }

  renderTeamRosterCard(0, 'team-0-card');
  renderTeamRosterCard(1, 'team-1-card');
}

function renderTeamRosterCard(teamIdx, containerId) {
  const team = appState.teams[teamIdx];
  const container = document.getElementById(containerId);
  if (!team || !container) return;

  const playersHtml = team.players.map((p, pIdx) => `
    <li class="player-item">
      <span><strong>${pIdx + 1}.</strong> ${escapeHtml(p)}</span>
      <button class="btn btn-xs btn-danger" onclick="removePlayer(${teamIdx}, ${pIdx})" title="Remove player">✕</button>
    </li>
  `).join('');

  const resetBtnHtml = teamIdx === 0
    ? `<button class="btn btn-sm" onclick="resetDefaultTeams()">Reset Defaults</button>`
    : `<span style="font-size:0.8rem; color:var(--text-muted);">${team.players.length} players</span>`;

  container.innerHTML = `
    <div class="card-title">
      <span>Team ${teamIdx + 1} Roster (${team.players.length})</span>
      ${resetBtnHtml}
    </div>
    <div class="form-group">
      <label for="team-${teamIdx}-name-input">Team Name</label>
      <input id="team-${teamIdx}-name-input" type="text" value="${escapeHtml(team.name)}" onchange="updateTeamName(${teamIdx}, this.value)" />
    </div>
    <ul class="player-list">${playersHtml}</ul>
    <div class="add-player-row">
      <input type="text" id="new-player-input-${teamIdx}" placeholder="Add player name..." onkeydown="if(event.key==='Enter') addPlayer(${teamIdx})" />
      <button class="btn btn-primary" onclick="addPlayer(${teamIdx})">Add</button>
    </div>
  `;
}

function updateTeamName(teamIdx, newName) {
  const trimmed = newName.trim();
  if (!trimmed) {
    renderSetupView();
    return;
  }
  appState.teams[teamIdx].name = trimmed;
  saveState();
  renderSetupView();
}

function addPlayer(teamIdx) {
  const input = document.getElementById(`new-player-input-${teamIdx}`);
  if (!input) return;
  const name = input.value.trim();
  if (!name) return;
  if (appState.teams[teamIdx].players.includes(name)) {
    showToast('Player already in this team');
    return;
  }
  appState.teams[teamIdx].players.push(name);
  input.value = '';
  saveState();
  renderSetupView();
}

function removePlayer(teamIdx, playerIdx) {
  if (appState.teams[teamIdx].players.length <= 2) {
    showToast('Minimum 2 players required per team');
    return;
  }
  appState.teams[teamIdx].players.splice(playerIdx, 1);
  saveState();
  renderSetupView();
}

/* ==========================================================================
   LIVE MATCH VIEW RENDERING
   ========================================================================== */
function setLiveSubTab(tab) {
  selectedLiveSubTab = tab;
  renderLiveView();
}

function renderLiveView() {
  const noMatchEl = document.getElementById('live-no-match');
  const activeEl = document.getElementById('live-match-active');

  if (!appState.currentMatch) {
    noMatchEl.style.display = 'block';
    activeEl.style.display = 'none';
    return;
  }

  noMatchEl.style.display = 'none';
  activeEl.style.display = 'block';

  const m = appState.currentMatch;
  const innIdx = m.currentInningsIndex;
  const inn = m.innings[innIdx];
  const batTeam = m.teams[inn.battingTeamIdx];

  document.getElementById('live-innings-badge').textContent =
    `${innIdx === 0 ? '1st Innings' : '2nd Innings'} • ${m.oversPerInnings} Overs`;
  document.getElementById('live-matchup-sub').textContent =
    `${m.teams[0].name} vs ${m.teams[1].name}`;

  document.getElementById('live-batting-team-name').textContent = batTeam.name;
  document.getElementById('live-score-display').textContent = `${inn.runs}/${inn.wickets}`;
  document.getElementById('live-overs-display').textContent =
    `(${formatOvers(inn.legalBalls)} / ${m.oversPerInnings} ov)`;

  const oversBowledFloat = inn.legalBalls / 6;
  const crr = oversBowledFloat > 0 ? (inn.runs / oversBowledFloat).toFixed(2) : '0.00';
  let rateHtml = `<div><strong>CRR:</strong> ${crr}</div>`;

  const targetBox = document.getElementById('live-target-box');
  if (innIdx === 1) {
    const target = m.innings[0].runs + 1;
    const runsNeeded = Math.max(0, target - inn.runs);
    const ballsRemaining = Math.max(0, m.oversPerInnings * 6 - inn.legalBalls);
    const rrr = ballsRemaining > 0 ? ((runsNeeded / ballsRemaining) * 6).toFixed(2) : '—';
    rateHtml += `
      <div><strong>Target:</strong> ${target}</div>
      <div><strong>Need:</strong> ${runsNeeded} from ${ballsRemaining}b</div>
      <div><strong>RRR:</strong> ${rrr}</div>
    `;
    if (targetBox) {
      targetBox.style.display = 'block';
      targetBox.innerHTML = `<div><strong>Target: ${target}</strong></div><div>Need ${runsNeeded} off ${ballsRemaining} balls</div>`;
    }
  } else if (targetBox) {
    targetBox.style.display = 'none';
  }
  document.getElementById('live-rate-info').innerHTML = rateHtml;

  renderLiveWinVizBar(m);

  const strikerObj = inn.striker ? inn.battingStats[inn.striker] : null;
  const nonStrikerObj = inn.nonStriker ? inn.battingStats[inn.nonStriker] : null;

  document.getElementById('live-striker-name').textContent = strikerObj ? `${strikerObj.name} *` : '—';
  document.getElementById('live-striker-stat').textContent = strikerObj
    ? `${strikerObj.runs} (${strikerObj.balls}b, ${strikerObj.fours}×4, ${strikerObj.sixes}×6)`
    : '0 (0b)';

  document.getElementById('live-nonstriker-name').textContent = nonStrikerObj ? nonStrikerObj.name : '—';
  document.getElementById('live-nonstriker-stat').textContent = nonStrikerObj
    ? `${nonStrikerObj.runs} (${nonStrikerObj.balls}b, ${nonStrikerObj.fours}×4, ${nonStrikerObj.sixes}×6)`
    : '0 (0b)';

  const bowlerObj = inn.currentBowler ? inn.bowlingStats[inn.currentBowler] : null;
  document.getElementById('live-bowler-name').textContent = bowlerObj ? bowlerObj.name : '—';
  if (bowlerObj) {
    const bOvers = formatOvers(bowlerObj.legalBalls);
    const bEcon = bowlerObj.legalBalls > 0 ? (bowlerObj.runs / (bowlerObj.legalBalls / 6)).toFixed(2) : '0.00';
    document.getElementById('live-bowler-stat').textContent =
      `${bOvers} ov • ${bowlerObj.maidens}M • ${bowlerObj.runs}R • ${bowlerObj.wickets}W (Econ ${bEcon})`;
  } else {
    document.getElementById('live-bowler-stat').textContent = '0.0 ov • 0R • 0W';
  }

  const pillsEl = document.getElementById('current-over-pills');
  if (!inn.currentOverEvents.length) {
    pillsEl.innerHTML = `<span style="color:var(--text-muted); font-size:0.85rem;">No balls bowled in this over yet</span>`;
  } else {
    pillsEl.innerHTML = inn.currentOverEvents.map(ev =>
      `<span class="ball-pill ${ev.cls}">${escapeHtml(ev.label)}</span>`
    ).join('');
  }

  document.getElementById('btn-undo').disabled = !m.undoStack || m.undoStack.length === 0;

  const queueBanner = document.getElementById('bulk-queue-status');
  if (queueBanner) {
    if (bulkQueue.length > 0) {
      queueBanner.style.display = 'block';
      queueBanner.textContent = `Queued deliveries remaining: ${bulkQueue.length} (will resume automatically after modal selection)`;
    } else {
      queueBanner.style.display = 'none';
      queueBanner.textContent = '';
    }
  }

  document.getElementById('subtab-scorecard').className = `btn btn-sm ${selectedLiveSubTab === 'scorecard' ? 'btn-primary' : ''}`;
  document.getElementById('subtab-bbb').className = `btn btn-sm ${selectedLiveSubTab === 'bbb' ? 'btn-primary' : ''}`;
  document.getElementById('subtab-commentary').className = `btn btn-sm ${selectedLiveSubTab === 'commentary' ? 'btn-primary' : ''}`;
  document.getElementById('subtab-charts').className = `btn btn-sm ${selectedLiveSubTab === 'charts' ? 'btn-primary' : ''}`;
  document.getElementById('subtab-winviz').className = `btn btn-sm ${selectedLiveSubTab === 'winviz' ? 'btn-primary' : ''}`;

  const switcherEl = document.getElementById('live-scorecard-innings-switcher');
  const containerEl = document.getElementById('live-scorecard-container');

  const t0Name = m.teams[m.innings[0].battingTeamIdx].name;
  const t1Name = m.teams[m.innings[1].battingTeamIdx].name;
  document.getElementById('btn-sc-inn-0').textContent = `1st Inn: ${t0Name}`;
  document.getElementById('btn-sc-inn-1').textContent = `2nd Inn: ${t1Name}`;
  document.getElementById('btn-sc-inn-0').className = `btn btn-xs ${selectedScorecardInnings === 0 ? 'btn-primary' : ''}`;
  document.getElementById('btn-sc-inn-1').className = `btn btn-xs ${selectedScorecardInnings === 1 ? 'btn-primary' : ''}`;

  if (selectedLiveSubTab === 'scorecard') {
    switcherEl.style.display = 'flex';
    containerEl.innerHTML = buildScorecardHTML(m, selectedScorecardInnings);
  } else if (selectedLiveSubTab === 'bbb') {
    switcherEl.style.display = 'flex';
    containerEl.innerHTML = buildBallByBallHTML(m, selectedScorecardInnings);
  } else if (selectedLiveSubTab === 'commentary') {
    switcherEl.style.display = 'flex';
    containerEl.innerHTML = buildCommentaryHTML(m, selectedScorecardInnings, 'live');
  } else if (selectedLiveSubTab === 'charts') {
    switcherEl.style.display = 'none';
    containerEl.innerHTML = buildWormAndManhattanHTML(m);
  } else {
    switcherEl.style.display = 'none';
    containerEl.innerHTML = buildWinVizChartHTML(m);
  }
}

function selectScorecardInnings(idx) {
  selectedScorecardInnings = idx;
  renderLiveView();
}

function buildBallByBallHTML(matchObj, inningsIdx) {
  const inn = matchObj.innings[inningsIdx];
  const batTeamName = matchObj.teams[inn.battingTeamIdx].name;
  if (!inn.allDeliveries || inn.allDeliveries.length === 0) {
    return `<p style="color:var(--text-muted); padding:0.75rem 0;">No deliveries recorded for ${escapeHtml(batTeamName)} yet.</p>`;
  }

  const rows = [...inn.allDeliveries].reverse().map(d => `
    <tr>
      <td><strong>${escapeHtml(d.over)}</strong></td>
      <td>${escapeHtml(d.bowler)}</td>
      <td>${escapeHtml(d.batter)}</td>
      <td>${escapeHtml(d.desc)}</td>
    </tr>
  `).join('');

  return `
    <div style="margin-bottom:0.5rem;"><strong style="color:var(--primary);">${escapeHtml(batTeamName)} — Ball-by-Ball Log (Latest First)</strong></div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Over</th>
            <th>Bowler</th>
            <th>Batter</th>
            <th>Event</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function buildScorecardHTML(matchObj, inningsIdx) {
  const inn = matchObj.innings[inningsIdx];
  const batTeam = matchObj.teams[inn.battingTeamIdx];
  const bowlTeam = matchObj.teams[inn.bowlingTeamIdx];

  const orderedBatters = [
    ...inn.battingOrder,
    ...batTeam.players.filter(p => !inn.battingOrder.includes(p))
  ];

  const batRowsHtml = orderedBatters.map(name => {
    const b = inn.battingStats[name];
    if (!b) return '';
    const sr = b.balls > 0 ? ((b.runs / b.balls) * 100).toFixed(1) : '0.0';
    let statusBadge = '';
    if (b.status === 'batting') {
      const isStriker = inn.striker === name && !inn.completed;
      statusBadge = `<span class="status-notout">${isStriker ? 'batting *' : 'not out'}</span>`;
    } else if (b.status === 'out') {
      statusBadge = `<span class="status-out">${escapeHtml(b.dismissalText || 'out')}</span>`;
    } else {
      statusBadge = `<span class="status-dnb">did not bat</span>`;
    }

    return `
      <tr>
        <td><strong>${escapeHtml(b.name)}</strong></td>
        <td>${statusBadge}</td>
        <td class="num"><strong>${b.runs}</strong></td>
        <td class="num">${b.balls}</td>
        <td class="num">${b.fours}</td>
        <td class="num">${b.sixes}</td>
        <td class="num">${sr}</td>
      </tr>
    `;
  }).join('');

  const orderedBowlers = [
    ...inn.bowlingOrder,
    ...bowlTeam.players.filter(p => !inn.bowlingOrder.includes(p) && inn.bowlingStats[p]?.legalBalls > 0)
  ];

  const bowlRowsHtml = orderedBowlers.map(name => {
    const bw = inn.bowlingStats[name];
    if (!bw || (bw.legalBalls === 0 && bw.runs === 0 && bw.wickets === 0 && !inn.bowlingOrder.includes(name))) return '';
    const ovStr = formatOvers(bw.legalBalls);
    const ovFloat = bw.legalBalls / 6;
    const econ = ovFloat > 0 ? (bw.runs / ovFloat).toFixed(2) : '0.00';

    return `
      <tr>
        <td><strong>${escapeHtml(bw.name)}</strong></td>
        <td class="num">${ovStr}</td>
        <td class="num">${bw.maidens}</td>
        <td class="num">${bw.runs}</td>
        <td class="num"><strong>${bw.wickets}</strong></td>
        <td class="num">${econ}</td>
      </tr>
    `;
  }).join('');

  const ex = inn.extras;
  const ovFloat = inn.legalBalls / 6;
  const rpo = ovFloat > 0 ? (inn.runs / ovFloat).toFixed(2) : '0.00';

  return `
    <div>
      <div style="display:flex; justify-content:space-between; align-items:baseline; flex-wrap:wrap; gap:0.5rem; margin-bottom:0.75rem;">
        <h3 style="font-size:1.1rem; color:var(--primary);">${escapeHtml(batTeam.name)} Innings</h3>
        <div style="font-weight:700;">
          ${inn.runs}/${inn.wickets} (${formatOvers(inn.legalBalls)}/${matchObj.oversPerInnings} ov, RR: ${rpo})
        </div>
      </div>

      <div class="table-wrap" style="margin-bottom:1.25rem;">
        <table>
          <thead>
            <tr>
              <th>Batter</th>
              <th>Dismissal</th>
              <th class="num">R</th>
              <th class="num">B</th>
              <th class="num">4s</th>
              <th class="num">6s</th>
              <th class="num">SR</th>
            </tr>
          </thead>
          <tbody>${batRowsHtml}</tbody>
        </table>
      </div>

      <div style="font-size:0.9rem; color:var(--text-muted); margin-bottom:1.25rem;">
        <strong>Extras:</strong> ${ex.total}
        (w ${ex.wides}, nb ${ex.noballs}, b ${ex.byes}, lb ${ex.legbyes})
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Bowler (${escapeHtml(bowlTeam.name)})</th>
              <th class="num">O</th>
              <th class="num">M</th>
              <th class="num">R</th>
              <th class="num">W</th>
              <th class="num">Econ</th>
            </tr>
          </thead>
          <tbody>${bowlRowsHtml || `<tr><td colspan="6" style="color:var(--text-muted);">No bowling figures yet</td></tr>`}</tbody>
        </table>
      </div>
    </div>
  `;
}

/* ==========================================================================
   BACKUP & RESTORE (JSON EXPORT / IMPORT)
   ========================================================================== */
function exportBackupJSON() {
  const payload = {
    app: 'BackyardCricketScorer',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: appState
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `backyard-cricket-backup-${dateStamp}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('Backup JSON downloaded');
}

function importBackupJSON(event) {
  const fileInput = (event && event.target) ? event.target : document.getElementById('restore-file-input');
  const file = fileInput && fileInput.files && fileInput.files[0];
  if (!file) {
    showToast('Choose a .json backup file first');
    return;
  }

  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      const parsed = JSON.parse(e.target.result);
      const candidate = parsed && parsed.data ? parsed.data : parsed;
      if (!candidate || !Array.isArray(candidate.teams) || candidate.teams.length !== 2 || !Array.isArray(candidate.history)) {
        showToast('Invalid backup JSON format');
        return;
      }
      if (!confirm(`Restore backup containing ${candidate.history.length} match(es)? This will overwrite current local data.`)) {
        return;
      }
      appState = {
        teams: candidate.teams,
        currentMatch: candidate.currentMatch || null,
        history: candidate.history
      };
      saveState();
      renderSetupView();
      showToast('Backup restored successfully!');
    } catch (err) {
      showToast('Could not parse JSON file');
    } finally {
      fileInput.value = '';
    }
  };
  reader.readAsText(file);
}

/* ==========================================================================
   QUICK LOG MODAL, CODE MATCH IMPORTER & INITIALIZATION
   ========================================================================== */
function openQuickLogModal() {
  const t0Sel = document.getElementById('ql-team0');
  const t1Sel = document.getElementById('ql-team1');
  if (t0Sel && t1Sel) {
    const optionsHtml = appState.teams.map((t, i) => `<option value="${i}">${escapeHtml(t.name)}</option>`).join('');
    t0Sel.innerHTML = optionsHtml;
    t1Sel.innerHTML = optionsHtml;
    t0Sel.value = '0';
    t1Sel.value = '1';
  }
  const dateEl = document.getElementById('ql-date');
  if (dateEl) dateEl.value = new Date().toISOString().slice(0, 10);
  const ovEl = document.getElementById('ql-overs');
  if (ovEl) ovEl.value = '10';
  const t0Runs = document.getElementById('ql-t0-runs');
  if (t0Runs) t0Runs.value = '';
  const t0Wkts = document.getElementById('ql-t0-wkts');
  if (t0Wkts) t0Wkts.value = '3';
  const t0Ov = document.getElementById('ql-t0-ov');
  if (t0Ov) t0Ov.value = '';
  const t1Runs = document.getElementById('ql-t1-runs');
  if (t1Runs) t1Runs.value = '';
  const t1Wkts = document.getElementById('ql-t1-wkts');
  if (t1Wkts) t1Wkts.value = '4';
  const t1Ov = document.getElementById('ql-t1-ov');
  if (t1Ov) t1Ov.value = '';
  const codeEl = document.getElementById('ql-code-input');
  if (codeEl) codeEl.value = '';
  openModal('modal-quick-log');
}

function parseOversToLegalBalls(ovVal, maxOvers) {
  const raw = String(ovVal ?? '').trim();
  if (!raw) return maxOvers * 6;
  if (!raw.includes('.')) {
    const o = Math.max(0, Math.min(maxOvers, parseInt(raw, 10) || 0));
    return o * 6;
  }
  const parts = raw.split('.');
  const o = Math.max(0, parseInt(parts[0], 10) || 0);
  const b = Math.max(0, Math.min(5, parseInt(parts[1], 10) || 0));
  return Math.min(maxOvers * 6, o * 6 + b);
}

function synthesizeInningsFromSummary({ teamIdx, oppTeamIdx, runs, wickets, legalBalls, oversPerInnings, players, oppPlayers, isChasing, target }) {
  const battingStats = {};
  players.forEach(p => {
    battingStats[p] = { name: p, runs: 0, balls: 0, fours: 0, sixes: 0, status: 'DNB', dismissalText: '' };
  });

  const bowlingStats = {};
  oppPlayers.forEach(p => {
    bowlingStats[p] = { name: p, legalBalls: 0, runs: 0, wickets: 0, maidens: 0, currentOverRuns: 0 };
  });

  const activeBatters = players.slice(0, Math.max(2, Math.min(players.length, wickets + 2)));
  activeBatters.forEach((p, idx) => {
    if (idx < wickets) {
      battingStats[p].status = 'out';
      battingStats[p].dismissalText = idx % 2 === 0 ? `b ${oppPlayers[idx % oppPlayers.length]}` : `c ${oppPlayers[(idx + 1) % oppPlayers.length]} b ${oppPlayers[idx % oppPlayers.length]}`;
    } else {
      battingStats[p].status = 'batting';
      battingStats[p].dismissalText = 'not out';
    }
  });

  const totalBalls = Math.max(1, legalBalls);
  let remRuns = runs;
  for (let i = 0; i < activeBatters.length; i++) {
    const p = activeBatters[i];
    const share = i === activeBatters.length - 1 ? remRuns : Math.round(runs / activeBatters.length);
    const bRuns = Math.max(0, Math.min(remRuns, share));
    remRuns -= bRuns;
    const bBalls = Math.max(1, Math.round(totalBalls / activeBatters.length));
    battingStats[p].runs = bRuns;
    battingStats[p].balls = bBalls;
    battingStats[p].sixes = Math.floor(bRuns / 12);
    battingStats[p].fours = Math.floor((bRuns % 12) / 6);
  }

  const bowlers = oppPlayers.slice(0, Math.max(1, Math.min(oppPlayers.length, Math.ceil(totalBalls / 6))));
  let remBowlBalls = totalBalls;
  let remBowlRuns = runs;
  let remBowlWkts = wickets;

  bowlers.forEach((bwName, idx) => {
    const isLast = idx === bowlers.length - 1;
    const ballsHere = isLast ? remBowlBalls : Math.min(remBowlBalls, Math.max(1, Math.round(totalBalls / bowlers.length)));
    const runsHere = isLast ? remBowlRuns : Math.min(remBowlRuns, Math.round(runs / bowlers.length));
    const wktsHere = isLast ? remBowlWkts : Math.min(remBowlWkts, Math.round(wickets / bowlers.length));
    remBowlBalls -= ballsHere;
    remBowlRuns -= runsHere;
    remBowlWkts -= wktsHere;

    bowlingStats[bwName].legalBalls = ballsHere;
    bowlingStats[bwName].runs = runsHere;
    bowlingStats[bwName].wickets = wktsHere;
  });

  const allDeliveries = [];
  let simRuns = 0;
  let simWkts = 0;
  const wicketBalls = new Set();
  for (let w = 1; w <= wickets; w++) {
    wicketBalls.add(Math.min(totalBalls, Math.max(1, Math.floor((w * totalBalls) / (wickets + 1)))));
  }

  let basePerBall = Math.floor(runs / totalBalls);
  let leftoverRuns = runs - basePerBall * totalBalls;

  for (let b = 1; b <= totalBalls; b++) {
    if (isChasing && target !== null && simRuns >= target) break;
    const overLabel = formatBallNumber(b);
    const bowlerName = bowlers[(Math.floor((b - 1) / 6)) % bowlers.length];
    const batterName = activeBatters[Math.min(activeBatters.length - 1, simWkts)];
    const isWkt = wicketBalls.has(b) && simWkts < wickets;

    let ballRuns = 0;
    if (!isWkt) {
      ballRuns = basePerBall + (leftoverRuns > 0 ? 1 : 0);
      if (leftoverRuns > 0) leftoverRuns -= 1;
      if (isChasing && target !== null && simRuns + ballRuns > target) {
        ballRuns = target - simRuns;
      }
    }

    simRuns += ballRuns;
    if (isWkt) simWkts += 1;

    allDeliveries.push({
      over: overLabel,
      bowler: bowlerName,
      batter: batterName,
      desc: isWkt ? `WICKET (${batterName} — bowled b ${bowlerName})` : `${ballRuns} run${ballRuns === 1 ? '' : 's'}`,
      pill: isWkt ? 'W' : (ballRuns === 0 ? '•' : String(ballRuns)),
      cls: isWkt ? 'wicket' : (ballRuns === 4 ? 'four' : (ballRuns === 6 ? 'six' : ''))
    });
  }

  return {
    battingTeamIdx: teamIdx,
    bowlingTeamIdx: oppTeamIdx,
    runs,
    wickets,
    legalBalls,
    extras: { total: 0, wides: 0, noballs: 0, byes: 0, legbyes: 0 },
    striker: activeBatters[Math.min(activeBatters.length - 1, wickets)] || null,
    nonStriker: null,
    currentBowler: bowlers[0] || null,
    lastBowler: null,
    battingOrder: activeBatters,
    bowlingOrder: bowlers,
    battingStats,
    bowlingStats,
    currentOverEvents: [],
    allDeliveries,
    completed: true
  };
}

function finalizeQuickLogMatch({ t0Idx, t1Idx, oversPerInnings, t0Runs, t0Wkts, t0Balls, t1Runs, t1Wkts, t1Balls, dateIso }) {
  const teamSnapshots = [
    { name: appState.teams[0].name, players: [...appState.teams[0].players] },
    { name: appState.teams[1].name, players: [...appState.teams[1].players] }
  ];

  const t0Name = teamSnapshots[t0Idx].name;
  const t1Name = teamSnapshots[t1Idx].name;

  let resultText = '';
  if (t0Runs > t1Runs) {
    const diff = t0Runs - t1Runs;
    resultText = `${t0Name} won by ${diff} run${diff === 1 ? '' : 's'}`;
  } else if (t1Runs > t0Runs) {
    const wktsLeft = Math.max(1, 10 - t1Wkts);
    resultText = `${t1Name} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
  } else {
    resultText = 'Match Tied!';
  }

  const inn0 = synthesizeInningsFromSummary({
    teamIdx: t0Idx,
    oppTeamIdx: t1Idx,
    runs: t0Runs,
    wickets: t0Wkts,
    legalBalls: t0Balls,
    oversPerInnings,
    players: teamSnapshots[t0Idx].players,
    oppPlayers: teamSnapshots[t1Idx].players,
    isChasing: false,
    target: null
  });

  const inn1 = synthesizeInningsFromSummary({
    teamIdx: t1Idx,
    oppTeamIdx: t0Idx,
    runs: t1Runs,
    wickets: t1Wkts,
    legalBalls: t1Balls,
    oversPerInnings,
    players: teamSnapshots[t1Idx].players,
    oppPlayers: teamSnapshots[t0Idx].players,
    isChasing: true,
    target: t0Runs + 1
  });

  const matchObj = {
    id: 'qlog_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
    date: dateIso,
    completedDate: dateIso,
    teams: teamSnapshots,
    oversPerInnings,
    maxWickets: 10,
    maxOversPerBowler: 0,
    currentInningsIndex: 1,
    innings: [inn0, inn1],
    result: resultText
  };
  matchObj.mvp = calculateMVP(matchObj);

  appState.history.unshift(matchObj);
  saveState();
}

function importCodeMatch() {
  const raw = (document.getElementById('ql-code-input').value || '').trim();
  if (!raw) {
    showToast('Paste a Code Match string first');
    return;
  }

  const parts = raw.split('|').map(s => s.trim());
  if (parts.length < 3) {
    showToast('Format: T0Runs/T0Wkts (T0Ov) vs T1Runs/T1Wkts (T1Ov) | Overs | YYYY-MM-DD');
    return;
  }

  const scorePart = parts[0];
  const oversPerInnings = Math.max(1, Math.min(50, parseInt(parts[1], 10) || 10));
  const dateStr = parts[2] || new Date().toISOString().slice(0, 10);
  const dateIso = new Date(dateStr + 'T12:00:00').toISOString();

  const sides = scorePart.split(/\s+vs\s+/i);
  if (sides.length !== 2) {
    showToast('Include "vs" between Team 1 and Team 2 scores');
    return;
  }

  const parseSide = (str) => {
    const m = str.match(/(\d+)\s*\/\s*(\d+)(?:\s*\(([\d.]+)\))?/);
    if (!m) return null;
    return {
      runs: Math.max(0, parseInt(m[1], 10)),
      wickets: Math.max(0, Math.min(10, parseInt(m[2], 10))),
      balls: parseOversToLegalBalls(m[3] || '', oversPerInnings)
    };
  };

  const s0 = parseSide(sides[0]);
  const s1 = parseSide(sides[1]);
  if (!s0 || !s1) {
    showToast('Could not parse runs/wickets in Code Match');
    return;
  }

  finalizeQuickLogMatch({
    t0Idx: 0,
    t1Idx: 1,
    oversPerInnings,
    t0Runs: s0.runs,
    t0Wkts: s0.wickets,
    t0Balls: s0.balls,
    t1Runs: s1.runs,
    t1Wkts: s1.wickets,
    t1Balls: s1.balls,
    dateIso
  });

  closeModal('modal-quick-log');
  switchView('history');
  viewMatchDetail(0, 'winviz');
  showToast('Code Match imported into history!');
}

function submitQuickLogMatch() {
  const t0Sel = document.getElementById('ql-team0');
  const t1Sel = document.getElementById('ql-team1');
  const t0Idx = t0Sel ? parseInt(t0Sel.value, 10) : 0;
  const t1Idx = t1Sel ? parseInt(t1Sel.value, 10) : 1;
  if (t0Idx === t1Idx) {
    showToast('Select two different teams');
    return;
  }

  const oversEl = document.getElementById('ql-overs');
  const oversPerInnings = Math.max(1, Math.min(50, parseInt(oversEl ? oversEl.value : '10', 10) || 10));
  const dateEl = document.getElementById('ql-date');
  const dateVal = (dateEl && dateEl.value) ? dateEl.value : new Date().toISOString().slice(0, 10);
  const dateIso = new Date(dateVal + 'T12:00:00').toISOString();

  const t0RunsEl = document.getElementById('ql-t0-runs') || document.getElementById('ql-inn0-runs');
  const t0WktsEl = document.getElementById('ql-t0-wkts') || document.getElementById('ql-inn0-wkts');
  const t0OvEl = document.getElementById('ql-t0-ov') || document.getElementById('ql-inn0-overs');

  const t1RunsEl = document.getElementById('ql-t1-runs') || document.getElementById('ql-inn1-runs');
  const t1WktsEl = document.getElementById('ql-t1-wkts') || document.getElementById('ql-inn1-wkts');
  const t1OvEl = document.getElementById('ql-t1-ov') || document.getElementById('ql-inn1-overs');

  const t0Runs = Math.max(0, parseInt(t0RunsEl ? t0RunsEl.value : '0', 10) || 0);
  const t0Wkts = Math.max(0, Math.min(10, parseInt(t0WktsEl ? t0WktsEl.value : '0', 10) || 0));
  const t0Balls = parseOversToLegalBalls(t0OvEl ? t0OvEl.value : '', oversPerInnings);

  const t1Runs = Math.max(0, parseInt(t1RunsEl ? t1RunsEl.value : '0', 10) || 0);
  const t1Wkts = Math.max(0, Math.min(10, parseInt(t1WktsEl ? t1WktsEl.value : '0', 10) || 0));
  const t1Balls = parseOversToLegalBalls(t1OvEl ? t1OvEl.value : '', oversPerInnings);

  finalizeQuickLogMatch({
    t0Idx, t1Idx, oversPerInnings,
    t0Runs, t0Wkts, t0Balls,
    t1Runs, t1Wkts, t1Balls,
    dateIso
  });

  closeModal('modal-quick-log');
  switchView('history');
  viewMatchDetail(0, 'winviz');
  showToast('Quick match logged to history!');
}

/* ==========================================================================
   INITIALIZATION
   ========================================================================== */
loadState();
renderSetupView();
