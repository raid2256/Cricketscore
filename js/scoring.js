/* ==========================================================================
   MATCH INITIALIZATION & OPENING PLAYERS MODAL
   ========================================================================== */
function initiateNewMatch() {
  const batFirstIdx = parseInt(document.getElementById('setup-bat-first').value, 10);
  const bowlFirstIdx = batFirstIdx === 0 ? 1 : 0;
  const oversPerInnings = Math.max(1, Math.min(50, parseInt(document.getElementById('setup-overs').value, 10) || 10));
  const maxWickets = Math.max(1, parseInt(document.getElementById('setup-max-wickets').value, 10) || 10);
  const maxOversPerBowlerEl = document.getElementById('setup-max-overs-bowler');
  const maxOversPerBowler = maxOversPerBowlerEl ? Math.max(0, parseInt(maxOversPerBowlerEl.value, 10) || 0) : 0;

  if (appState.teams[0].players.length < 2 || appState.teams[1].players.length < 2) {
    showToast('Both teams need at least 2 players!');
    return;
  }

  if (appState.currentMatch) {
    if (!confirm('A match is currently in progress. Abandon it and start a new match?')) return;
  }

  bulkQueue = [];

  const teamSnapshots = [
    { name: appState.teams[0].name, players: [...appState.teams[0].players] },
    { name: appState.teams[1].name, players: [...appState.teams[1].players] }
  ];

  appState.currentMatch = {
    id: 'match_' + Date.now(),
    date: new Date().toISOString(),
    teams: teamSnapshots,
    oversPerInnings,
    maxWickets,
    maxOversPerBowler,
    currentInningsIndex: 0,
    innings: [
      createEmptyInnings(batFirstIdx, bowlFirstIdx, teamSnapshots),
      createEmptyInnings(bowlFirstIdx, batFirstIdx, teamSnapshots)
    ],
    undoStack: []
  };

  saveState();
  selectedScorecardInnings = 0;
  openOpenersModal(0);
}

function createEmptyInnings(batTeamIdx, bowlTeamIdx, teamSnapshots) {
  const battingStats = {};
  teamSnapshots[batTeamIdx].players.forEach(p => {
    battingStats[p] = {
      name: p,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      status: 'DNB',
      dismissalText: ''
    };
  });

  const bowlingStats = {};
  teamSnapshots[bowlTeamIdx].players.forEach(p => {
    bowlingStats[p] = {
      name: p,
      legalBalls: 0,
      runs: 0,
      wickets: 0,
      maidens: 0,
      currentOverRuns: 0
    };
  });

  return {
    battingTeamIdx: batTeamIdx,
    bowlingTeamIdx: bowlTeamIdx,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { total: 0, wides: 0, noballs: 0, byes: 0, legbyes: 0 },
    striker: null,
    nonStriker: null,
    currentBowler: null,
    lastBowler: null,
    battingOrder: [],
    bowlingOrder: [],
    battingStats,
    bowlingStats,
    currentOverEvents: [],
    allDeliveries: [],
    completed: false
  };
}

function openOpenersModal(inningsIdx) {
  const m = appState.currentMatch;
  const inn = m.innings[inningsIdx];
  const batPlayers = m.teams[inn.battingTeamIdx].players;
  const bowlPlayers = m.teams[inn.bowlingTeamIdx].players;

  document.getElementById('openers-modal-title').textContent =
    `${inningsIdx === 0 ? '1st' : '2nd'} Innings: ${m.teams[inn.battingTeamIdx].name} Batting`;

  const strikerSel = document.getElementById('sel-striker');
  const nonStrikerSel = document.getElementById('sel-non-striker');
  const bowlerSel = document.getElementById('sel-opening-bowler');

  strikerSel.innerHTML = batPlayers.map((p, i) => `<option value="${escapeHtml(p)}" ${i===0?'selected':''}>${escapeHtml(p)}</option>`).join('');
  nonStrikerSel.innerHTML = batPlayers.map((p, i) => `<option value="${escapeHtml(p)}" ${i===1?'selected':''}>${escapeHtml(p)}</option>`).join('');
  bowlerSel.innerHTML = bowlPlayers.map((p, i) => `<option value="${escapeHtml(p)}" ${i===0?'selected':''}>${escapeHtml(p)}</option>`).join('');

  openModal('modal-openers');
}

function confirmOpeners() {
  const m = appState.currentMatch;
  const inn = m.innings[m.currentInningsIndex];

  const striker = document.getElementById('sel-striker').value;
  const nonStriker = document.getElementById('sel-non-striker').value;
  const bowler = document.getElementById('sel-opening-bowler').value;

  if (!striker || !nonStriker || !bowler) {
    showToast('Please select all opening players');
    return;
  }
  if (striker === nonStriker) {
    showToast('Striker and Non-Striker must be different players');
    return;
  }

  inn.striker = striker;
  inn.nonStriker = nonStriker;
  inn.currentBowler = bowler;

  inn.battingStats[striker].status = 'batting';
  inn.battingStats[nonStriker].status = 'batting';
  inn.battingOrder.push(striker, nonStriker);
  inn.bowlingOrder.push(bowler);

  saveState();
  closeModal('modal-openers');
  switchView('live');
}

/* ==========================================================================
   BALL-BY-BALL SCORING ENGINE & UNDO
   ========================================================================== */
function pushUndoSnapshot() {
  const m = appState.currentMatch;
  const snapshot = JSON.parse(JSON.stringify({
    currentInningsIndex: m.currentInningsIndex,
    innings: m.innings
  }));
  m.undoStack.push(snapshot);
  if (m.undoStack.length > 60) m.undoStack.shift();
}

function undoLastBall() {
  const m = appState.currentMatch;
  if (!m || !m.undoStack.length) {
    showToast('Nothing to undo');
    return;
  }
  bulkQueue = [];
  const prev = m.undoStack.pop();
  m.currentInningsIndex = prev.currentInningsIndex;
  m.innings = prev.innings;
  saveState();
  renderLiveView();
  showToast('Last action undone');
}

function swapStrikeManual() {
  const m = appState.currentMatch;
  if (!m) return;
  const inn = m.innings[m.currentInningsIndex];
  if (!inn.striker || !inn.nonStriker) return;
  pushUndoSnapshot();
  [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
  saveState();
  renderLiveView();
}

function recordDelivery(type, runs) {
  const m = appState.currentMatch;
  if (!m) return;
  const inn = m.innings[m.currentInningsIndex];
  if (inn.completed || !inn.striker || !inn.currentBowler) return;

  pushUndoSnapshot();

  const batter = inn.battingStats[inn.striker];
  const bowler = inn.bowlingStats[inn.currentBowler];
  const ballLabel = formatBallNumber(inn.legalBalls + 1);

  inn.runs += runs;
  inn.legalBalls += 1;

  batter.runs += runs;
  batter.balls += 1;
  if (runs === 4) batter.fours += 1;
  if (runs === 6) batter.sixes += 1;

  bowler.legalBalls += 1;
  bowler.runs += runs;
  bowler.currentOverRuns += runs;

  const pillLabel = runs === 0 ? '•' : String(runs);
  const pillClass = runs === 4 ? 'four' : (runs === 6 ? 'six' : '');
  inn.currentOverEvents.push({ label: pillLabel, cls: pillClass });
  inn.allDeliveries.push({
    over: ballLabel,
    bowler: inn.currentBowler,
    batter: batter.name,
    desc: runs === 0 ? '0 runs (dot ball)' : (runs === 1 ? '1 run' : `${runs} runs`),
    pill: pillLabel,
    cls: pillClass
  });

  if (runs % 2 === 1 && inn.nonStriker) {
    [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
  }

  postDeliveryChecks();
}

function pickRandomStandardDismissal() {
  const roll = Math.random();
  if (roll < 0.48) return 'Caught';
  if (roll < 0.86) return 'Bowled';
  return 'LBW';
}

function recordQuickStandardWicket() {
  const m = appState.currentMatch;
  if (!m) return;
  const inn = m.innings[m.currentInningsIndex];
  if (inn.completed || !inn.striker || !inn.currentBowler) return;

  const dismissalType = pickRandomStandardDismissal();
  const bowlTeamPlayers = m.teams[inn.bowlingTeamIdx].players;
  let randomFielder = '';
  if (dismissalType === 'Caught' && bowlTeamPlayers.length > 0) {
    randomFielder = bowlTeamPlayers[Math.floor(Math.random() * bowlTeamPlayers.length)];
  }

  executeWicket({
    outBatterName: inn.striker,
    dismissalType,
    fielder: randomFielder,
    runsCompleted: 0,
    deliveryType: 'legal'
  });
}

function recordQuickRunOut(runsCompleted) {
  const m = appState.currentMatch;
  if (!m) return;
  const inn = m.innings[m.currentInningsIndex];
  if (inn.completed || !inn.striker || !inn.currentBowler) return;

  const bowlTeamPlayers = m.teams[inn.bowlingTeamIdx].players;
  const randomFielder = bowlTeamPlayers.length > 0
    ? bowlTeamPlayers[Math.floor(Math.random() * bowlTeamPlayers.length)]
    : '';

  executeWicket({
    outBatterName: inn.striker,
    dismissalType: 'Run Out',
    fielder: randomFielder,
    runsCompleted: runsCompleted || 0,
    deliveryType: 'legal'
  });
}

function executeWicket({ outBatterName, dismissalType, fielder, runsCompleted, deliveryType }) {
  const m = appState.currentMatch;
  const inn = m.innings[m.currentInningsIndex];

  pushUndoSnapshot();

  const strikerObj = inn.battingStats[inn.striker];
  const outBatterObj = inn.battingStats[outBatterName];
  const bowlerObj = inn.bowlingStats[inn.currentBowler];
  const ballLabel = deliveryType === 'legal'
    ? formatBallNumber(inn.legalBalls + 1)
    : formatOvers(inn.legalBalls);

  if (deliveryType === 'legal') {
    inn.legalBalls += 1;
    bowlerObj.legalBalls += 1;
    strikerObj.balls += 1;
  } else if (deliveryType === 'noball') {
    inn.runs += 1;
    inn.extras.total += 1;
    inn.extras.noballs += 1;
    bowlerObj.runs += 1;
    bowlerObj.currentOverRuns += 1;
    strikerObj.balls += 1;
  } else if (deliveryType === 'wide') {
    inn.runs += 1;
    inn.extras.total += 1;
    inn.extras.wides += 1;
    bowlerObj.runs += 1;
    bowlerObj.currentOverRuns += 1;
  }

  if (runsCompleted > 0) {
    inn.runs += runsCompleted;
    strikerObj.runs += runsCompleted;
    bowlerObj.runs += runsCompleted;
    bowlerObj.currentOverRuns += runsCompleted;
  }

  let dismissalText = '';
  const fStr = fielder ? fielder : '';
  if (dismissalType === 'Bowled') {
    dismissalText = `b ${inn.currentBowler}`;
  } else if (dismissalType === 'Caught') {
    dismissalText = fStr ? `c ${fStr} b ${inn.currentBowler}` : `c & b ${inn.currentBowler}`;
  } else if (dismissalType === 'LBW') {
    dismissalText = `lbw b ${inn.currentBowler}`;
  } else if (dismissalType === 'Stumped') {
    dismissalText = fStr ? `st ${fStr} b ${inn.currentBowler}` : `st b ${inn.currentBowler}`;
  } else if (dismissalType === 'Hit Wicket') {
    dismissalText = `hit wicket b ${inn.currentBowler}`;
  } else if (dismissalType === 'Run Out') {
    dismissalText = fStr ? `run out (${fStr})` : `run out`;
  }

  if (dismissalType !== 'Run Out') {
    bowlerObj.wickets += 1;
  }

  inn.wickets += 1;
  outBatterObj.status = 'out';
  outBatterObj.dismissalText = dismissalText;

  if (runsCompleted % 2 === 1 && inn.nonStriker) {
    [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
  }

  if (inn.striker === outBatterName) {
    inn.striker = null;
  } else if (inn.nonStriker === outBatterName) {
    inn.nonStriker = null;
  }

  const label = dismissalType === 'Run Out'
    ? (runsCompleted > 0 ? `RO+${runsCompleted}` : 'RO')
    : (runsCompleted > 0 ? `W+${runsCompleted}` : 'W');

  inn.currentOverEvents.push({ label, cls: 'wicket' });
  inn.allDeliveries.push({
    over: ballLabel,
    bowler: inn.currentBowler,
    batter: outBatterName,
    desc: `WICKET (${outBatterName} — ${dismissalText}${runsCompleted > 0 ? `, +${runsCompleted} run` : ''})`,
    pill: label,
    cls: 'wicket'
  });

  postDeliveryChecks();
}

function openExtraModal(type) {
  const m = appState.currentMatch;
  if (!m) return;
  const inn = m.innings[m.currentInningsIndex];
  if (inn.completed || !inn.striker || !inn.currentBowler) return;

  pendingExtraType = type;
  const titles = {
    wide: 'Wide Ball (+1 Penalty)',
    noball: 'No Ball (+1 Penalty)',
    bye: 'Bye (Legal Delivery)',
    legbye: 'Leg Bye (Legal Delivery)'
  };
  document.getElementById('extra-modal-title').textContent = titles[type];

  const runsSel = document.getElementById('sel-extra-runs');
  if (type === 'bye' || type === 'legbye') {
    document.getElementById('extra-runs-label').textContent = 'Runs Taken';
    runsSel.innerHTML = `
      <option value="1">1 run</option>
      <option value="2">2 runs</option>
      <option value="3">3 runs</option>
      <option value="4">4 runs</option>
    `;
  } else {
    document.getElementById('extra-runs-label').textContent = 'Additional Runs Completed (on top of +1 penalty)';
    runsSel.innerHTML = `
      <option value="0">0 additional runs (1 total)</option>
      <option value="1">1 additional run (2 total)</option>
      <option value="2">2 additional runs (3 total)</option>
      <option value="3">3 additional runs (4 total)</option>
      <option value="4">4 additional runs (5 total)</option>
      <option value="6">6 additional runs (7 total)</option>
    `;
  }

  document.getElementById('noball-bat-group').style.display = type === 'noball' ? 'block' : 'none';
  openModal('modal-extra');
}

function confirmExtra() {
  const m = appState.currentMatch;
  const inn = m.innings[m.currentInningsIndex];
  const extraRuns = parseInt(document.getElementById('sel-extra-runs').value, 10) || 0;
  const nbSource = document.getElementById('sel-noball-source').value;

  closeModal('modal-extra');
  pushUndoSnapshot();

  const batter = inn.battingStats[inn.striker];
  const bowler = inn.bowlingStats[inn.currentBowler];

  if (pendingExtraType === 'wide') {
    const totalRuns = 1 + extraRuns;
    const pill = extraRuns > 0 ? `Wd+${extraRuns}` : 'Wd';
    inn.runs += totalRuns;
    inn.extras.total += totalRuns;
    inn.extras.wides += totalRuns;

    bowler.runs += totalRuns;
    bowler.currentOverRuns += totalRuns;

    inn.currentOverEvents.push({ label: pill, cls: 'extra' });
    inn.allDeliveries.push({
      over: formatOvers(inn.legalBalls),
      bowler: inn.currentBowler,
      batter: batter.name,
      desc: `Wide (${totalRuns} run${totalRuns === 1 ? '' : 's'})`,
      pill,
      cls: 'extra'
    });

    if (extraRuns % 2 === 1 && inn.nonStriker) {
      [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
    }
  } else if (pendingExtraType === 'noball') {
    const totalRuns = 1 + extraRuns;
    const pill = extraRuns > 0 ? `NB+${extraRuns}` : 'NB';
    inn.runs += totalRuns;
    inn.extras.total += 1;
    inn.extras.noballs += 1;

    batter.balls += 1;
    if (nbSource === 'bat') {
      batter.runs += extraRuns;
      if (extraRuns === 4) batter.fours += 1;
      if (extraRuns === 6) batter.sixes += 1;
    } else {
      inn.extras.total += extraRuns;
      inn.extras.byes += extraRuns;
    }

    bowler.runs += totalRuns;
    bowler.currentOverRuns += totalRuns;

    inn.currentOverEvents.push({ label: pill, cls: 'extra' });
    inn.allDeliveries.push({
      over: formatOvers(inn.legalBalls),
      bowler: inn.currentBowler,
      batter: batter.name,
      desc: `No Ball (${totalRuns} run${totalRuns === 1 ? '' : 's'})`,
      pill,
      cls: 'extra'
    });

    if (extraRuns % 2 === 1 && inn.nonStriker) {
      [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
    }
  } else if (pendingExtraType === 'bye' || pendingExtraType === 'legbye') {
    const ballLabel = formatBallNumber(inn.legalBalls + 1);
    const prefix = pendingExtraType === 'bye' ? 'B' : 'LB';
    const pill = `${extraRuns}${prefix}`;

    inn.runs += extraRuns;
    inn.legalBalls += 1;
    inn.extras.total += extraRuns;
    if (pendingExtraType === 'bye') inn.extras.byes += extraRuns;
    else inn.extras.legbyes += extraRuns;

    batter.balls += 1;
    bowler.legalBalls += 1;

    inn.currentOverEvents.push({ label: pill, cls: 'extra' });
    inn.allDeliveries.push({
      over: ballLabel,
      bowler: inn.currentBowler,
      batter: batter.name,
      desc: `${extraRuns} ${prefix}`,
      pill,
      cls: 'extra'
    });

    if (extraRuns % 2 === 1 && inn.nonStriker) {
      [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
    }
  }

  postDeliveryChecks();
}

function openWicketModal() {
  const m = appState.currentMatch;
  if (!m) return;
  const inn = m.innings[m.currentInningsIndex];
  if (inn.completed || !inn.striker || !inn.currentBowler) return;

  const whoSel = document.getElementById('sel-wicket-who');
  whoSel.innerHTML = `<option value="${escapeHtml(inn.striker)}">${escapeHtml(inn.striker)} (Striker)</option>`;
  if (inn.nonStriker) {
    whoSel.innerHTML += `<option value="${escapeHtml(inn.nonStriker)}">${escapeHtml(inn.nonStriker)} (Non-Striker)</option>`;
  }

  const fielders = m.teams[inn.bowlingTeamIdx].players;
  const fielderSel = document.getElementById('sel-wicket-fielder');
  fielderSel.innerHTML = `<option value="">-- None / Unspecified --</option>` +
    fielders.map(p => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');

  document.getElementById('sel-wicket-type').value = 'Bowled';
  document.getElementById('sel-wicket-runs').value = '0';
  document.getElementById('sel-wicket-delivery').value = 'legal';
  toggleFielderInput();
  openModal('modal-wicket');
}

function toggleFielderInput() {
  const dtype = document.getElementById('sel-wicket-type').value;
  const showFielder = ['Caught', 'Run Out', 'Stumped'].includes(dtype);
  document.getElementById('wicket-fielder-group').style.display = showFielder ? 'block' : 'none';
}

function confirmWicket() {
  const outBatterName = document.getElementById('sel-wicket-who').value;
  const dismissalType = document.getElementById('sel-wicket-type').value;
  const fielder = document.getElementById('sel-wicket-fielder').value;
  const runsCompleted = parseInt(document.getElementById('sel-wicket-runs').value, 10) || 0;
  const deliveryType = document.getElementById('sel-wicket-delivery').value;

  closeModal('modal-wicket');
  executeWicket({ outBatterName, dismissalType, fielder, runsCompleted, deliveryType });
}

function postDeliveryChecks() {
  const m = appState.currentMatch;
  const inn = m.innings[m.currentInningsIndex];
  const maxLegalBalls = m.oversPerInnings * 6;
  const isSecondInnings = m.currentInningsIndex === 1;
  const target = isSecondInnings ? m.innings[0].runs + 1 : null;

  if (isSecondInnings && inn.runs >= target) {
    bulkQueue = [];
    completeInningsOrMatch();
    return;
  }

  const batRosterCount = m.teams[inn.battingTeamIdx].players.length;
  const effectiveMaxWickets = Math.min(m.maxWickets, batRosterCount - 1);

  if (inn.wickets >= effectiveMaxWickets || inn.legalBalls >= maxLegalBalls) {
    bulkQueue = [];
    if (inn.legalBalls % 6 === 0 && inn.legalBalls > 0) {
      const bowler = inn.bowlingStats[inn.currentBowler];
      if (bowler && bowler.currentOverRuns === 0) bowler.maidens += 1;
      if (bowler) bowler.currentOverRuns = 0;
    }
    completeInningsOrMatch();
    return;
  }

  const needsBatter = (!inn.striker || !inn.nonStriker);
  const isEndOfOver = (inn.legalBalls > 0 && inn.legalBalls % 6 === 0 && inn.currentOverEvents.length > 0 &&
    !['Wd', 'NB'].some(x => inn.currentOverEvents[inn.currentOverEvents.length - 1].label.startsWith(x)));

  if (needsBatter) {
    promptNextBatter(isEndOfOver);
    return;
  }

  if (isEndOfOver) {
    finishOverAndPromptBowler();
    return;
  }

  saveState();
  renderLiveView();
  continueBulkQueueIfAny();
}

function promptNextBatter(alsoEndOfOver) {
  const m = appState.currentMatch;
  const inn = m.innings[m.currentInningsIndex];
  const batPlayers = m.teams[inn.battingTeamIdx].players;

  const available = batPlayers.filter(p => inn.battingStats[p].status === 'DNB');
  if (available.length === 0) {
    bulkQueue = [];
    completeInningsOrMatch();
    return;
  }

  window._pendingOverAfterBatter = alsoEndOfOver;
  const sel = document.getElementById('sel-next-batter');
  sel.innerHTML = available.map(p => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');

  saveState();
  renderLiveView();
  openModal('modal-next-batter');
}

function confirmNextBatter() {
  const m = appState.currentMatch;
  const inn = m.innings[m.currentInningsIndex];
  const nextBat = document.getElementById('sel-next-batter').value;
  if (!nextBat) return;

  inn.battingStats[nextBat].status = 'batting';
  inn.battingOrder.push(nextBat);

  if (!inn.striker) {
    inn.striker = nextBat;
  } else if (!inn.nonStriker) {
    inn.nonStriker = nextBat;
  }

  closeModal('modal-next-batter');

  if (window._pendingOverAfterBatter) {
    window._pendingOverAfterBatter = false;
    finishOverAndPromptBowler();
  } else {
    saveState();
    renderLiveView();
    continueBulkQueueIfAny();
  }
}

function finishOverAndPromptBowler() {
  const m = appState.currentMatch;
  const inn = m.innings[m.currentInningsIndex];

  const prevBowlerObj = inn.bowlingStats[inn.currentBowler];
  if (prevBowlerObj) {
    if (prevBowlerObj.currentOverRuns === 0) {
      prevBowlerObj.maidens += 1;
    }
    prevBowlerObj.currentOverRuns = 0;
  }

  if (inn.striker && inn.nonStriker) {
    [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
  }

  inn.lastBowler = inn.currentBowler;
  inn.currentOverEvents = [];

  const bowlPlayers = m.teams[inn.bowlingTeamIdx].players;
  const maxOversLimit = m.maxOversPerBowler || 0;
  const maxBallsLimit = maxOversLimit > 0 ? maxOversLimit * 6 : Infinity;

  let eligibleBowlers = bowlPlayers.filter(p =>
    p !== inn.lastBowler && (inn.bowlingStats[p]?.legalBalls || 0) < maxBallsLimit
  );
  if (eligibleBowlers.length === 0) {
    eligibleBowlers = bowlPlayers.filter(p => p !== inn.lastBowler);
  }

  const hintEl = document.getElementById('next-bowler-hint');
  if (hintEl) {
    hintEl.textContent = maxOversLimit > 0
      ? `A bowler cannot bowl consecutive overs. Limit: ${maxOversLimit} over${maxOversLimit === 1 ? '' : 's'} per bowler.`
      : `A bowler cannot bowl two consecutive overs.`;
  }

  const sel = document.getElementById('sel-next-bowler');
  sel.innerHTML = eligibleBowlers.map(p => {
    const bowledBalls = inn.bowlingStats[p]?.legalBalls || 0;
    const capText = maxOversLimit > 0 ? ` (${formatOvers(bowledBalls)}/${maxOversLimit} ov)` : (bowledBalls > 0 ? ` (${formatOvers(bowledBalls)} ov)` : '');
    return `<option value="${escapeHtml(p)}">${escapeHtml(p)}${capText}</option>`;
  }).join('');

  saveState();
  renderLiveView();
  openModal('modal-next-bowler');
}

function confirmNextBowler() {
  const m = appState.currentMatch;
  const inn = m.innings[m.currentInningsIndex];
  const nextBowl = document.getElementById('sel-next-bowler').value;
  if (!nextBowl) return;

  inn.currentBowler = nextBowl;
  if (!inn.bowlingOrder.includes(nextBowl)) {
    inn.bowlingOrder.push(nextBowl);
  }

  closeModal('modal-next-bowler');
  saveState();
  renderLiveView();
  continueBulkQueueIfAny();
}

function declareEndInnings() {
  if (!confirm('Are you sure you want to end the current innings now?')) return;
  bulkQueue = [];
  pushUndoSnapshot();
  completeInningsOrMatch();
}

function completeInningsOrMatch() {
  const m = appState.currentMatch;
  const inn = m.innings[m.currentInningsIndex];
  inn.completed = true;

  Object.values(inn.battingStats).forEach(b => {
    if (b.status === 'batting') {
      b.dismissalText = 'not out';
    }
  });

  const mvpBox = document.getElementById('summary-mvp-box');

  if (m.currentInningsIndex === 0) {
    m.currentInningsIndex = 1;
    selectedScorecardInnings = 1;
    saveState();
    renderLiveView();

    const team1Name = m.teams[inn.battingTeamIdx].name;
    const team2Name = m.teams[m.innings[1].battingTeamIdx].name;
    document.getElementById('summary-modal-title').textContent = '1st Innings Complete!';
    document.getElementById('summary-modal-body').textContent =
      `${team1Name} scored ${inn.runs}/${inn.wickets} (${formatOvers(inn.legalBalls)} overs). ${team2Name} needs ${inn.runs + 1} runs to win.`;
    if (mvpBox) mvpBox.style.display = 'none';
    document.getElementById('summary-modal-btn').onclick = () => {
      closeModal('modal-summary');
      openOpenersModal(1);
    };
    openModal('modal-summary');
  } else {
    const inn1 = m.innings[0];
    const inn2 = m.innings[1];
    const team1Name = m.teams[inn1.battingTeamIdx].name;
    const team2Name = m.teams[inn2.battingTeamIdx].name;

    let resultText = '';
    if (inn1.runs > inn2.runs) {
      const diff = inn1.runs - inn2.runs;
      resultText = `${team1Name} won by ${diff} run${diff === 1 ? '' : 's'}`;
    } else if (inn2.runs > inn1.runs) {
      const batRosterCount = m.teams[inn2.battingTeamIdx].players.length;
      const effMaxWkts = Math.min(m.maxWickets, batRosterCount - 1);
      const wktsLeft = Math.max(1, effMaxWkts - inn2.wickets);
      resultText = `${team2Name} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
    } else {
      resultText = 'Match Tied!';
    }

    m.result = resultText;
    m.completedDate = new Date().toISOString();
    m.mvp = calculateMVP(m);
    delete m.undoStack;

    appState.history.unshift(m);
    appState.currentMatch = null;
    saveState();

    document.getElementById('summary-modal-title').textContent = 'Match Completed!';
    document.getElementById('summary-modal-body').textContent =
      `${resultText}. (${team1Name}: ${inn1.runs}/${inn1.wickets} vs ${team2Name}: ${inn2.runs}/${inn2.wickets})`;

    if (mvpBox && m.mvp) {
      mvpBox.style.display = 'block';
      mvpBox.innerHTML = `
        <div style="font-size:0.75rem; font-weight:800; color:#fbbf24; text-transform:uppercase; letter-spacing:0.5px;">🏆 Player of the Match</div>
        <div style="font-size:1.05rem; font-weight:800; margin-top:0.15rem;">${escapeHtml(m.mvp.name)} <span style="font-size:0.85rem; color:var(--text-muted); font-weight:600;">(${escapeHtml(m.mvp.teamName)})</span></div>
        <div style="font-size:0.84rem; color:var(--text-muted);">${escapeHtml(m.mvp.summary)} • ${m.mvp.pts} MVP pts</div>
      `;
    } else if (mvpBox) {
      mvpBox.style.display = 'none';
    }

    document.getElementById('summary-modal-btn').onclick = () => {
      closeModal('modal-summary');
      switchView('history');
      viewMatchDetail(0, 'winviz');
    };
    openModal('modal-summary');
  }
}

/* ==========================================================================
   KEYBOARD SHORTCUTS & BULK SHORTHAND PARSER
   ========================================================================== */
let pendingRunOutKey = false;
let runOutKeyTimer = null;

document.addEventListener('keydown', function(e) {
  if (isAnyModalOpen()) {
    if (e.key === 'Enter') {
      if (document.activeElement && document.activeElement.tagName === 'TEXTAREA') return;
      if (document.getElementById('modal-quick-log').classList.contains('open')) return;
      e.preventDefault();
      if (document.getElementById('modal-next-batter').classList.contains('open')) confirmNextBatter();
      else if (document.getElementById('modal-next-bowler').classList.contains('open')) confirmNextBowler();
      else if (document.getElementById('modal-openers').classList.contains('open')) confirmOpeners();
      else if (document.getElementById('modal-wicket').classList.contains('open')) confirmWicket();
      else if (document.getElementById('modal-extra').classList.contains('open')) confirmExtra();
      else if (document.getElementById('modal-summary').classList.contains('open')) document.getElementById('summary-modal-btn').click();
    }
    return;
  }

  const tag = document.activeElement ? document.activeElement.tagName : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  if (!document.getElementById('view-live').classList.contains('active')) return;
  if (!appState.currentMatch) return;

  const key = e.key;

  if (pendingRunOutKey) {
    clearTimeout(runOutKeyTimer);
    pendingRunOutKey = false;
    if (['0', '1', '2', '3', '4', '5', '6'].includes(key)) {
      e.preventDefault();
      recordQuickRunOut(parseInt(key, 10));
      return;
    } else {
      recordQuickRunOut(0);
    }
  }

  if (key === 'r' || key === 'R') {
    e.preventDefault();
    pendingRunOutKey = true;
    runOutKeyTimer = setTimeout(() => {
      if (pendingRunOutKey) {
        pendingRunOutKey = false;
        recordQuickRunOut(0);
      }
    }, 650);
    return;
  }

  if (['0', '1', '2', '3', '4', '5', '6'].includes(key)) {
    e.preventDefault();
    recordDelivery('run', parseInt(key, 10));
    return;
  }

  if (key === 'w' || key === 'W') {
    e.preventDefault();
    recordQuickStandardWicket();
    return;
  }

  if (key === 'Backspace') {
    e.preventDefault();
    undoLastBall();
    return;
  }
});

function parseShorthandTokens(rawText) {
  const cleaned = rawText.toUpperCase().replace(/[,|;/]+/g, ' ').trim();
  if (!cleaned) return [];

  const tokens = [];
  const regex = /R[0-6]?|W|[0-6]/g;
  let match;
  while ((match = regex.exec(cleaned)) !== null) {
    const tok = match[0];
    if (tok === 'W') {
      tokens.push({ type: 'wicket' });
    } else if (tok.startsWith('R')) {
      const runs = tok.length > 1 ? parseInt(tok.slice(1), 10) : 0;
      tokens.push({ type: 'runout', runs });
    } else {
      tokens.push({ type: 'run', runs: parseInt(tok, 10) });
    }
  }
  return tokens;
}

function processBulkShorthand() {
  const m = appState.currentMatch;
  if (!m) return;
  const input = document.getElementById('bulk-shorthand-input');
  const tokens = parseShorthandTokens(input.value);

  if (tokens.length === 0) {
    showToast('Enter valid codes (0-6, W, R, R1-R6)');
    return;
  }

  input.value = '';
  bulkQueue = tokens;
  continueBulkQueueIfAny();
}

function continueBulkQueueIfAny() {
  if (!bulkQueue.length || isAnyModalOpen() || !appState.currentMatch) return;

  const nextAction = bulkQueue.shift();
  if (nextAction.type === 'run') {
    recordDelivery('run', nextAction.runs);
  } else if (nextAction.type === 'wicket') {
    recordQuickStandardWicket();
  } else if (nextAction.type === 'runout') {
    recordQuickRunOut(nextAction.runs);
  }
}
