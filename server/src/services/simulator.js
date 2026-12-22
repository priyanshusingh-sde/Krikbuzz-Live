import { Ball } from '../models/Ball.js';
import { Match } from '../models/Match.js';
import { Prediction } from '../models/Prediction.js';
import { computeInningsScorecard, computeMatchScorecard } from './scorecard.js';

export const DEMO_MATCH_ID = 'demo';

export const DEMO_MATCH_TEMPLATE = {
  matchId: DEMO_MATCH_ID,
  title: 'Solar Strikers vs Monsoon Royals',
  oversPerInnings: 5,
  isDemo: true,
  teams: [
    {
      name: 'Solar Strikers',
      shortName: 'STR',
      squad: [
        'Aarav Sen',
        'Rohan Mehta',
        'Kabir Verma',
        'Dev Nair',
        'Ishan Kapoor',
        'Vikram Joshi',
        'Pranav Iyer',
        'Nikhil Rao',
        'Arjun Gill',
        'Sameer Khan',
        'Taraq Patel',
      ],
      bowlers: [
        'Arjun Gill',
        'Sameer Khan',
        'Taraq Patel',
        'Nikhil Rao',
        'Pranav Iyer',
      ],
    },
    {
      name: 'Monsoon Royals',
      shortName: 'MON',
      squad: [
        'Zoya Malik',
        'Karan Sethi',
        'Rehan Ali',
        'Aditya Kulkarni',
        'Meera Nair',
        'Siddharth Das',
        'Harsh Vardhan',
        'Farhan Shaikh',
        'Ritvik Bose',
        'Varun Pillai',
        'Omkar Joshi',
      ],
      bowlers: [
        'Ritvik Bose',
        'Varun Pillai',
        'Omkar Joshi',
        'Farhan Shaikh',
        'Siddharth Das',
      ],
    },
  ],
};

// Cumulative probability table for realistic T5/short-format cricket deliveries
export const OUTCOME_WEIGHTS = [
  { key: 'dot', weight: 23 },
  { key: 'single', weight: 28 },
  { key: 'double', weight: 13 },
  { key: 'triple', weight: 2 },
  { key: 'four', weight: 14 },
  { key: 'six', weight: 7 },
  { key: 'wicket', weight: 5 },
  { key: 'wide', weight: 4.5 },
  { key: 'no_ball', weight: 3.5 },
];

const TOTAL_WEIGHT = OUTCOME_WEIGHTS.reduce((sum, item) => sum + item.weight, 0);
const WICKET_KINDS = ['caught', 'bowled', 'lbw', 'caught', 'run_out', 'stumped'];

export function pickWeightedOutcome(rng = Math.random) {
  const roll = rng() * TOTAL_WEIGHT;
  let acc = 0;
  for (const item of OUTCOME_WEIGHTS) {
    acc += item.weight;
    if (roll < acc) {
      return item.key;
    }
  }
  return 'dot';
}

export function buildDeliveryOutcome(outcomeKey, context, rng = Math.random) {
  const { batter, fieldingSquad } = context;
  const pickFielder = () =>
    fieldingSquad[Math.floor(rng() * fieldingSquad.length)] || 'Keeper';

  switch (outcomeKey) {
    case 'single':
      return { runsOffBat: 1, extras: 0, extraType: null, isLegal: true, wicket: null };
    case 'double':
      return { runsOffBat: 2, extras: 0, extraType: null, isLegal: true, wicket: null };
    case 'triple':
      return { runsOffBat: 3, extras: 0, extraType: null, isLegal: true, wicket: null };
    case 'four':
      return { runsOffBat: 4, extras: 0, extraType: null, isLegal: true, wicket: null };
    case 'six':
      return { runsOffBat: 6, extras: 0, extraType: null, isLegal: true, wicket: null };
    case 'wide':
      return { runsOffBat: 0, extras: 1, extraType: 'wide', isLegal: false, wicket: null };
    case 'no_ball': {
      const nbRoll = rng();
      const runsOffBat = nbRoll < 0.55 ? 0 : nbRoll < 0.8 ? 1 : nbRoll < 0.95 ? 4 : 6;
      return { runsOffBat, extras: 1, extraType: 'no-ball', isLegal: false, wicket: null };
    }
    case 'wicket': {
      const kind = WICKET_KINDS[Math.floor(rng() * WICKET_KINDS.length)];
      const fielder =
        kind === 'caught' || kind === 'run_out' || kind === 'stumped' ? pickFielder() : null;
      return {
        runsOffBat: 0,
        extras: 0,
        extraType: null,
        isLegal: true,
        wicket: { kind, batterOut: batter, fielder },
      };
    }
    case 'dot':
    default:
      return { runsOffBat: 0, extras: 0, extraType: null, isLegal: true, wicket: null };
  }
}

function getInningsTeams(teams, innings) {
  const battingTeam = innings === 1 ? teams[0] : teams[1];
  const bowlingTeam = innings === 1 ? teams[1] : teams[0];
  return { battingTeam, bowlingTeam };
}

function getBowlersList(team) {
  if (Array.isArray(team.bowlers) && team.bowlers.length > 0) {
    return team.bowlers;
  }
  return team.squad.slice(-5);
}

function createInitialInningsState(match, cycle, innings, target = null) {
  const { battingTeam, bowlingTeam } = getInningsTeams(match.teams, innings);
  const bowlers = getBowlersList(bowlingTeam);
  return {
    cycle,
    innings,
    target,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    innings1Runs: null,
    striker: battingTeam.squad[0] ?? 'Batter 1',
    nonStriker: battingTeam.squad[1] ?? 'Batter 2',
    nextBatterIdx: 2,
    bowlerIdx: 0,
    bowler: bowlers[0] ?? 'Bowler 1',
    inningsComplete: false,
    winner: null,
  };
}

export function advanceStateAfterBall(state, ball, match) {
  const { battingTeam, bowlingTeam } = getInningsTeams(match.teams, state.innings);
  const bowlers = getBowlersList(bowlingTeam);
  const maxWickets = Math.max(1, (battingTeam.squad?.length || 11) - 1);
  const maxLegalBalls = match.oversPerInnings * 6;

  const next = { ...state };
  const totalBallRuns = Number(ball.runsOffBat || 0) + Number(ball.extras || 0);
  next.runs += totalBallRuns;

  if (ball.isLegal) {
    next.legalBalls += 1;
  }

  if (ball.wicket) {
    next.wickets += 1;
    const batterOut = ball.wicket.batterOut || next.striker;
    if (next.wickets < maxWickets) {
      const replacement =
        battingTeam.squad[next.nextBatterIdx] ?? `Batter ${next.nextBatterIdx + 1}`;
      next.nextBatterIdx += 1;
      if (batterOut === next.nonStriker) {
        next.nonStriker = replacement;
      } else {
        next.striker = replacement;
      }
    }
  } else if (Number(ball.runsOffBat || 0) % 2 === 1) {
    // Rotate strike on odd runs off the bat (1, 3)
    const tmp = next.striker;
    next.striker = next.nonStriker;
    next.nonStriker = tmp;
  }

  const chaseAchieved = next.innings === 2 && next.target !== null && next.runs >= next.target;
  const oversDone = next.legalBalls >= maxLegalBalls;
  const allOut = next.wickets >= maxWickets;

  if (chaseAchieved || oversDone || allOut) {
    next.inningsComplete = true;
    if (next.innings === 1) {
      next.innings1Runs = next.runs;
      next.target = next.runs + 1;
    } else {
      const innings1Runs = next.target !== null ? next.target - 1 : 0;
      if (next.runs >= next.target) {
        next.winner = match.teams[1].name;
      } else if (next.runs < innings1Runs) {
        next.winner = match.teams[0].name;
      } else {
        next.winner = 'Tie';
      }
    }
  } else if (ball.isLegal && next.legalBalls % 6 === 0) {
    // End of over: swap strike and rotate to a different bowler
    const tmp = next.striker;
    next.striker = next.nonStriker;
    next.nonStriker = tmp;
    if (bowlers.length > 1) {
      next.bowlerIdx = (next.bowlerIdx + 1) % bowlers.length;
      next.bowler = bowlers[next.bowlerIdx];
    }
  }

  return next;
}

export function reconstructStateFromBalls(match, cycleBalls = []) {
  const ordered = [...cycleBalls].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const cycle = match.currentCycle || 1;

  if (ordered.length === 0) {
    return createInitialInningsState(match, cycle, 1, null);
  }

  const innings1Balls = ordered.filter((b) => b.innings === 1);
  const innings2Balls = ordered.filter((b) => b.innings === 2);

  let state = createInitialInningsState(match, cycle, 1, null);
  for (const ball of innings1Balls) {
    state = advanceStateAfterBall(state, ball, match);
  }

  if (innings2Balls.length > 0) {
    const innings1Runs = computeInningsScorecard(innings1Balls, { innings: 1 }).runs;
    const target = innings1Runs + 1;
    state = createInitialInningsState(match, cycle, 2, target);
    for (const ball of innings2Balls) {
      state = advanceStateAfterBall(state, ball, match);
    }
  }

  return state;
}

export async function ensureDemoMatch() {
  const match = await Match.findOneAndUpdate(
    { matchId: DEMO_MATCH_ID },
    { $setOnInsert: DEMO_MATCH_TEMPLATE },
    { upsert: true, new: true }
  );
  return match;
}

export async function pruneOldCycles(matchId, currentCycle, keepCycles = 5) {
  const cutoffCycle = currentCycle - keepCycles;
  if (cutoffCycle < 1) {
    return { deletedBalls: 0, deletedPredictions: 0 };
  }

  const [ballResult, predResult] = await Promise.all([
    Ball.deleteMany({ matchId, cycle: { $lte: cutoffCycle } }),
    Prediction.deleteMany({ matchId, cycle: { $lte: cutoffCycle } }),
  ]);

  return {
    deletedBalls: ballResult?.deletedCount ?? 0,
    deletedPredictions: predResult?.deletedCount ?? 0,
  };
}

export class MatchSimulator {
  constructor(options = {}) {
    this.matchId = options.matchId ?? DEMO_MATCH_ID;
    this.intervalMs = options.intervalMs ?? 2500;
    this.keepCycles = options.keepCycles ?? 5;
    this.rng = options.rng ?? Math.random;
    this.onBall = options.onBall ?? null;
    this.onOverComplete = options.onOverComplete ?? null;
    this.onInningsComplete = options.onInningsComplete ?? null;
    this.timer = null;
    this.running = false;
    this.ticking = false;
    this.match = null;
    this.state = null;
    this._queue = Promise.resolve();
  }

  enqueueTick() {
    const run = this._queue.then(() => this.tick());
    this._queue = run.catch(() => {});
    return run;
  }

  async init() {
    if (this.matchId === DEMO_MATCH_ID) {
      this.match = await ensureDemoMatch();
    } else {
      this.match = await Match.findOne({ matchId: this.matchId });
      if (!this.match) {
        throw new Error(`Match not found: ${this.matchId}`);
      }
    }

    const cycleBalls = await Ball.find({
      matchId: this.matchId,
      cycle: this.match.currentCycle,
    }).sort({ seq: 1 });

    // Guard against lastSeq ever lagging behind persisted balls
    const maxBallSeq = cycleBalls.reduce((max, b) => Math.max(max, b.seq || 0), 0);
    if (maxBallSeq > (this.match.lastSeq || 0)) {
      this.match = await Match.findOneAndUpdate(
        { matchId: this.matchId },
        { $set: { lastSeq: maxBallSeq } },
        { new: true }
      );
    }

    this.state = reconstructStateFromBalls(this.match, cycleBalls);
    return this.state;
  }

  async allocateNextSeq() {
    const updated = await Match.findOneAndUpdate(
      { matchId: this.matchId },
      { $inc: { lastSeq: 1 } },
      { new: true }
    );
    if (!updated) {
      throw new Error(`Match disappeared while allocating seq: ${this.matchId}`);
    }
    this.match = updated;
    return updated.lastSeq;
  }

  async tick() {
    if (!this.match || !this.state) {
      await this.init();
    }

    // Handle transition across innings break or new match cycle without pausing emission
    if (this.state.inningsComplete) {
      if (this.state.innings === 1) {
        const target = this.state.target;
        this.state = createInitialInningsState(this.match, this.state.cycle, 2, target);
        this.match = await Match.findOneAndUpdate(
          { matchId: this.matchId },
          {
            $set: {
              currentInnings: 2,
              target,
              status: 'live',
            },
          },
          { new: true }
        );
      } else {
        const nextCycle = this.state.cycle + 1;
        this.state = createInitialInningsState(this.match, nextCycle, 1, null);
        this.match = await Match.findOneAndUpdate(
          { matchId: this.matchId },
          {
            $set: {
              currentCycle: nextCycle,
              currentInnings: 1,
              target: null,
              winner: null,
              status: 'live',
            },
          },
          { new: true }
        );

        await pruneOldCycles(this.matchId, nextCycle, this.keepCycles);
      }
    }

    const over = Math.floor(this.state.legalBalls / 6) + 1;
    const ballNumber = (this.state.legalBalls % 6) + 1;
    const { fieldingTeam } = (() => {
      const { bowlingTeam } = getInningsTeams(this.match.teams, this.state.innings);
      return { fieldingTeam: bowlingTeam };
    })();

    const outcomeKey = pickWeightedOutcome(this.rng);
    const outcome = buildDeliveryOutcome(
      outcomeKey,
      {
        batter: this.state.striker,
        fieldingSquad: fieldingTeam.squad ?? [],
      },
      this.rng
    );

    const prevInningsComplete = this.state.inningsComplete;
    const seq = await this.allocateNextSeq();

    const ball = await Ball.create({
      matchId: this.matchId,
      seq,
      cycle: this.state.cycle,
      innings: this.state.innings,
      over,
      ball: ballNumber,
      runsOffBat: outcome.runsOffBat,
      extras: outcome.extras,
      extraType: outcome.extraType,
      isLegal: outcome.isLegal,
      wicket: outcome.wicket,
      batter: this.state.striker,
      bowler: this.state.bowler,
      commentary: null,
    });

    const ballObj = typeof ball.toJSON === 'function' ? ball.toJSON() : { ...ball };
    this.state = advanceStateAfterBall(this.state, ballObj, this.match);

    if (this.state.inningsComplete && !prevInningsComplete) {
      if (this.state.innings === 1) {
        this.match = await Match.findOneAndUpdate(
          { matchId: this.matchId },
          {
            $set: {
              status: 'innings_break',
              target: this.state.target,
              currentInnings: 1,
            },
          },
          { new: true }
        );
      } else {
        this.match = await Match.findOneAndUpdate(
          { matchId: this.matchId },
          {
            $set: {
              status: 'completed',
              winner: this.state.winner,
              currentInnings: 2,
            },
          },
          { new: true }
        );
      }
    }

    const cycleBalls = await Ball.find({
      matchId: this.matchId,
      cycle: this.state.cycle,
    }).sort({ seq: 1 });

    const scorecard = computeMatchScorecard(
      cycleBalls.map((b) => (typeof b.toJSON === 'function' ? b.toJSON() : b)),
      {
        oversPerInnings: this.match.oversPerInnings,
        maxWickets: Math.max(1, (this.match.teams[0]?.squad?.length || 11) - 1),
        teams: this.match.teams,
      }
    );

    const matchObj =
      typeof this.match.toJSON === 'function' ? this.match.toJSON() : { ...this.match };

    if (this.onBall) {
      await this.onBall({ ball: ballObj, scorecard, match: matchObj });
    }

    const overEnded = ballObj.isLegal && this.state.legalBalls % 6 === 0;
    const inningsJustEnded = this.state.inningsComplete && !prevInningsComplete;

    if ((overEnded || inningsJustEnded) && this.onOverComplete) {
      try {
        await this.onOverComplete({
          matchId: this.matchId,
          cycle: ballObj.cycle,
          innings: ballObj.innings,
          over: ballObj.over,
          inningsComplete: inningsJustEnded,
        });
      } catch (err) {
        console.error(`[simulator:${this.matchId}] onOverComplete failed:`, err.message);
      }
    }

    if (inningsJustEnded && this.onInningsComplete) {
      await this.onInningsComplete({
        matchId: this.matchId,
        cycle: this.state.cycle,
        innings: this.state.innings,
        scorecard,
        match: matchObj,
      });
    }

    return { ball: ballObj, scorecard, match: matchObj };
  }

  start() {
    if (this.running) return;
    this.running = true;

    const scheduleNext = () => {
      if (!this.running) return;
      this.timer = setTimeout(async () => {
        if (!this.running || this.ticking) return;
        this.ticking = true;
        try {
          await this.enqueueTick();
        } catch (err) {
          console.error(`[simulator:${this.matchId}] tick failed:`, err.message);
        } finally {
          this.ticking = false;
          scheduleNext();
        }
      }, this.intervalMs);
      this.timer.unref?.();
    };

    scheduleNext();
  }

  stop() {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
