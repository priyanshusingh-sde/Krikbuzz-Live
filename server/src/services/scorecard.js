export function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, Math.floor(legalBalls || 0));
  const completedOvers = Math.floor(safeBalls / 6);
  const ballsInOver = safeBalls % 6;
  return `${completedOvers}.${ballsInOver}`;
}

export function computeRunRate(runs, legalBalls) {
  if (!legalBalls || legalBalls <= 0) {
    return 0;
  }
  const oversDecimal = legalBalls / 6;
  return Number((runs / oversDecimal).toFixed(2));
}

export function computeInningsScorecard(balls = [], options = {}) {
  const ordered = [...balls].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = {
    total: 0,
    wides: 0,
    noBalls: 0,
    byes: 0,
    legByes: 0,
  };

  const batterMap = new Map();
  const bowlerMap = new Map();
  const overMap = new Map();

  const ensureBatter = (name) => {
    if (!batterMap.has(name)) {
      batterMap.set(name, {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
        dismissal: null,
        strikeRate: 0,
      });
    }
    return batterMap.get(name);
  };

  const ensureBowler = (name) => {
    if (!bowlerMap.has(name)) {
      bowlerMap.set(name, {
        name,
        legalBalls: 0,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        economy: 0,
      });
    }
    return bowlerMap.get(name);
  };

  for (const ball of ordered) {
    const runsOffBat = Number(ball.runsOffBat || 0);
    const ballExtras = Number(ball.extras || 0);
    const totalBallRuns = runsOffBat + ballExtras;
    const isLegal = ball.isLegal !== false;
    const extraType = ball.extraType ?? null;

    runs += totalBallRuns;
    extras.total += ballExtras;

    if (extraType === 'wide') extras.wides += ballExtras;
    else if (extraType === 'no-ball') extras.noBalls += ballExtras;
    else if (extraType === 'bye') extras.byes += ballExtras;
    else if (extraType === 'leg-bye') extras.legByes += ballExtras;

    if (isLegal) {
      legalBalls += 1;
    }

    const batter = ensureBatter(ball.batter || 'Unknown');
    batter.runs += runsOffBat;
    if (extraType !== 'wide') {
      batter.balls += 1;
    }
    if (runsOffBat === 4) batter.fours += 1;
    if (runsOffBat === 6) batter.sixes += 1;

    const bowler = ensureBowler(ball.bowler || 'Unknown');
    if (isLegal) {
      bowler.legalBalls += 1;
    }
    if (extraType === 'wide') {
      bowler.wides += 1;
      bowler.runsConceded += ballExtras;
    } else if (extraType === 'no-ball') {
      bowler.noBalls += 1;
      bowler.runsConceded += runsOffBat + ballExtras;
    } else if (extraType === 'bye' || extraType === 'leg-bye') {
      bowler.runsConceded += runsOffBat;
    } else {
      bowler.runsConceded += runsOffBat;
    }

    if (ball.wicket) {
      wickets += 1;
      const wicketInfo =
        typeof ball.wicket === 'object'
          ? ball.wicket
          : { kind: 'bowled', batterOut: ball.batter || 'Unknown', fielder: null };

      const outBatterName = wicketInfo.batterOut || ball.batter || 'Unknown';
      const outBatter = ensureBatter(outBatterName);
      outBatter.out = true;
      outBatter.dismissal = wicketInfo.fielder
        ? `${wicketInfo.kind} (${wicketInfo.fielder}) b ${ball.bowler || 'Unknown'}`
        : `${wicketInfo.kind} b ${ball.bowler || 'Unknown'}`;

      if (wicketInfo.kind !== 'run_out') {
        bowler.wickets += 1;
      }
    }

    const overNumber = Number(ball.over || Math.floor(Math.max(0, legalBalls - (isLegal ? 1 : 0)) / 6) + 1);
    if (!overMap.has(overNumber)) {
      overMap.set(overNumber, { over: overNumber, runs: 0, wickets: 0, legalBalls: 0 });
    }
    const overSummary = overMap.get(overNumber);
    overSummary.runs += totalBallRuns;
    if (ball.wicket) overSummary.wickets += 1;
    if (isLegal) overSummary.legalBalls += 1;
  }

  const batters = [...batterMap.values()].map((b) => ({
    ...b,
    strikeRate: b.balls > 0 ? Number(((b.runs / b.balls) * 100).toFixed(2)) : 0,
  }));

  const bowlers = [...bowlerMap.values()].map((b) => ({
    ...b,
    overs: formatOvers(b.legalBalls),
    economy: computeRunRate(b.runsConceded, b.legalBalls),
  }));

  const overSummaries = [...overMap.values()].sort((a, b) => a.over - b.over);

  return {
    innings: options.innings ?? ordered[0]?.innings ?? 1,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    completedOvers: Math.floor(legalBalls / 6),
    ballsInCurrentOver: legalBalls % 6,
    runRate: computeRunRate(runs, legalBalls),
    extras,
    batters,
    bowlers,
    overSummaries,
    lastBall: ordered.length > 0 ? ordered[ordered.length - 1] : null,
  };
}

export function computeMatchScorecard(balls = [], options = {}) {
  const oversPerInnings = options.oversPerInnings ?? 5;
  const maxWickets = options.maxWickets ?? 10;
  const teams = options.teams ?? [
    { name: 'Team A', shortName: 'TMA' },
    { name: 'Team B', shortName: 'TMB' },
  ];

  const innings1Balls = balls.filter((b) => b.innings === 1);
  const innings2Balls = balls.filter((b) => b.innings === 2);

  const innings1 = computeInningsScorecard(innings1Balls, { innings: 1 });
  const innings2 = computeInningsScorecard(innings2Balls, { innings: 2 });

  const innings1Complete =
    innings1.legalBalls >= oversPerInnings * 6 ||
    innings1.wickets >= maxWickets ||
    innings2Balls.length > 0;

  const target = innings1Complete ? innings1.runs + 1 : null;

  const innings2Complete =
    target !== null &&
    (innings2.runs >= target ||
      innings2.legalBalls >= oversPerInnings * 6 ||
      innings2.wickets >= maxWickets);

  const currentInnings = innings2Balls.length > 0 ? 2 : 1;
  const activeScorecard = currentInnings === 2 ? innings2 : innings1;

  let winner = null;
  let result = null;
  if (innings2Complete) {
    if (innings2.runs >= target) {
      const wicketsLeft = Math.max(1, maxWickets - innings2.wickets);
      winner = teams[1].name;
      result = `${teams[1].name} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
    } else if (innings2.runs < innings1.runs) {
      const runMargin = innings1.runs - innings2.runs;
      winner = teams[0].name;
      result = `${teams[0].name} won by ${runMargin} run${runMargin === 1 ? '' : 's'}`;
    } else {
      winner = 'Tie';
      result = 'Match tied';
    }
  }

  const lastSeq = balls.reduce((max, b) => Math.max(max, Number(b.seq || 0)), 0);

  return {
    currentInnings,
    target,
    runs: activeScorecard.runs,
    wickets: activeScorecard.wickets,
    legalBalls: activeScorecard.legalBalls,
    overs: activeScorecard.overs,
    runRate: activeScorecard.runRate,
    winner,
    result,
    lastSeq,
    innings: {
      1: { ...innings1, team: teams[0].name, teamShort: teams[0].shortName },
      2: { ...innings2, team: teams[1].name, teamShort: teams[1].shortName },
    },
  };
}
