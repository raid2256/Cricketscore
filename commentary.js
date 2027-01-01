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
