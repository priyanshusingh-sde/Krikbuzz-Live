import { describe, expect, it } from 'vitest';
import {
  computeInningsScorecard,
  computeMatchScorecard,
  computeRunRate,
  formatOvers,
} from '../src/services/scorecard.js';

const baseBall = (overrides = {}) => ({
  seq: 1,
  cycle: 1,
  innings: 1,
  over: 1,
  ball: 1,
  runsOffBat: 0,
  extras: 0,
  extraType: null,
  isLegal: true,
  wicket: null,
  batter: 'Aarav Sen',
  bowler: 'Ritvik Bose',
  ...overrides,
});

describe('Pure scorecard helpers', () => {
  it('formats overs using legal balls only', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(1)).toBe('0.1');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(7)).toBe('1.1');
    expect(formatOvers(30)).toBe('5.0');
  });

  it('computes runRate = runs / (legalBalls / 6) and handles zero legal balls', () => {
    expect(computeRunRate(0, 0)).toBe(0);
    expect(computeRunRate(5, 0)).toBe(0);
    expect(computeRunRate(12, 6)).toBe(12);
    expect(computeRunRate(9, 3)).toBe(18);
    expect(computeRunRate(10, 8)).toBe(7.5);
  });

  it('handles an empty innings gracefully', () => {
    const sc = computeInningsScorecard([]);
    expect(sc.runs).toBe(0);
    expect(sc.wickets).toBe(0);
    expect(sc.legalBalls).toBe(0);
    expect(sc.overs).toBe('0.0');
    expect(sc.runRate).toBe(0);
    expect(sc.batters).toEqual([]);
    expect(sc.bowlers).toEqual([]);
  });

  it('counts wides in runs/extras and bowler conceded, but NOT legal balls or batter balls faced', () => {
    const balls = [
      baseBall({ seq: 1, ball: 1, runsOffBat: 0, extras: 1, extraType: 'wide', isLegal: false }),
      baseBall({ seq: 2, ball: 1, runsOffBat: 4 }),
    ];

    const sc = computeInningsScorecard(balls);
    expect(sc.runs).toBe(5);
    expect(sc.legalBalls).toBe(1);
    expect(sc.overs).toBe('0.1');
    expect(sc.runRate).toBe(30); // 5 / (1/6)
    expect(sc.extras.wides).toBe(1);
    expect(sc.extras.total).toBe(1);

    expect(sc.batters[0]).toMatchObject({ name: 'Aarav Sen', runs: 4, balls: 1, fours: 1 });
    expect(sc.bowlers[0]).toMatchObject({
      name: 'Ritvik Bose',
      legalBalls: 1,
      overs: '0.1',
      runsConceded: 5,
      wides: 1,
    });
  });

  it('counts no-balls in runs/extras, batter runs & ball faced, but NOT legal balls', () => {
    const balls = [
      baseBall({ seq: 1, ball: 1, runsOffBat: 4, extras: 1, extraType: 'no-ball', isLegal: false }),
      baseBall({ seq: 2, ball: 1, runsOffBat: 1 }),
    ];

    const sc = computeInningsScorecard(balls);
    expect(sc.runs).toBe(6);
    expect(sc.legalBalls).toBe(1);
    expect(sc.overs).toBe('0.1');
    expect(sc.extras.noBalls).toBe(1);
    expect(sc.batters[0]).toMatchObject({ name: 'Aarav Sen', runs: 5, balls: 2, fours: 1 });
    expect(sc.bowlers[0]).toMatchObject({
      name: 'Ritvik Bose',
      legalBalls: 1,
      runsConceded: 6,
      noBalls: 1,
    });
  });

  it('handles over changes accurately with mixed wides, no-balls, and 6 legal balls', () => {
    const balls = [
      baseBall({ seq: 1, over: 1, ball: 1, extras: 1, extraType: 'wide', isLegal: false }),
      baseBall({ seq: 2, over: 1, ball: 1, runsOffBat: 1 }),
      baseBall({ seq: 3, over: 1, ball: 2, runsOffBat: 2, batter: 'Rohan Mehta' }),
      baseBall({ seq: 4, over: 1, ball: 3, runsOffBat: 0, extras: 1, extraType: 'no-ball', isLegal: false }),
      baseBall({ seq: 5, over: 1, ball: 3, runsOffBat: 4 }),
      baseBall({ seq: 6, over: 1, ball: 4, runsOffBat: 1 }),
      baseBall({ seq: 7, over: 1, ball: 5, runsOffBat: 0 }),
      baseBall({ seq: 8, over: 1, ball: 6, runsOffBat: 1 }),
      // Start of over 2
      baseBall({ seq: 9, over: 2, ball: 1, runsOffBat: 6, bowler: 'Varun Pillai' }),
    ];

    const sc = computeInningsScorecard(balls);
    expect(sc.legalBalls).toBe(7);
    expect(sc.overs).toBe('1.1');
    expect(sc.runs).toBe(17);
    expect(sc.runRate).toBe(Number((17 / (7 / 6)).toFixed(2)));
    expect(sc.overSummaries).toEqual([
      { over: 1, runs: 11, wickets: 0, legalBalls: 6 },
      { over: 2, runs: 6, wickets: 0, legalBalls: 1 },
    ]);
  });

  it('tracks wickets properly and excludes run_out from bowler wickets', () => {
    const balls = [
      baseBall({
        seq: 1,
        ball: 1,
        wicket: { kind: 'caught', batterOut: 'Aarav Sen', fielder: 'Zoya Malik' },
      }),
      baseBall({
        seq: 2,
        ball: 2,
        batter: 'Kabir Verma',
        wicket: { kind: 'run_out', batterOut: 'Kabir Verma', fielder: 'Karan Sethi' },
      }),
    ];

    const sc = computeInningsScorecard(balls);
    expect(sc.wickets).toBe(2);
    expect(sc.legalBalls).toBe(2);
    expect(sc.overs).toBe('0.2');
    expect(sc.batters.find((b) => b.name === 'Aarav Sen').out).toBe(true);
    expect(sc.batters.find((b) => b.name === 'Kabir Verma').out).toBe(true);
    expect(sc.bowlers[0].wickets).toBe(1); // caught only, not run_out
  });

  it('computes multi-innings target and chase win result', () => {
    const teams = [
      { name: 'Solar Strikers', shortName: 'STR' },
      { name: 'Monsoon Royals', shortName: 'MON' },
    ];
    const balls = [
      // 1-over innings 1: 6 legal balls, 10 runs
      baseBall({ seq: 1, innings: 1, over: 1, ball: 1, runsOffBat: 4 }),
      baseBall({ seq: 2, innings: 1, over: 1, ball: 2, runsOffBat: 0 }),
      baseBall({ seq: 3, innings: 1, over: 1, ball: 3, runsOffBat: 2 }),
      baseBall({ seq: 4, innings: 1, over: 1, ball: 4, runsOffBat: 0 }),
      baseBall({ seq: 5, innings: 1, over: 1, ball: 5, runsOffBat: 4 }),
      baseBall({ seq: 6, innings: 1, over: 1, ball: 6, runsOffBat: 0 }),
      // Innings 2 chase: target 11
      baseBall({ seq: 7, innings: 2, over: 1, ball: 1, runsOffBat: 6, batter: 'Zoya Malik' }),
      baseBall({ seq: 8, innings: 2, over: 1, ball: 2, runsOffBat: 6, batter: 'Zoya Malik' }),
    ];

    const matchSc = computeMatchScorecard(balls, { oversPerInnings: 1, maxWickets: 10, teams });
    expect(matchSc.currentInnings).toBe(2);
    expect(matchSc.target).toBe(11);
    expect(matchSc.runs).toBe(12);
    expect(matchSc.overs).toBe('0.2');
    expect(matchSc.winner).toBe('Monsoon Royals');
    expect(matchSc.result).toBe('Monsoon Royals won by 10 wickets');
    expect(matchSc.lastSeq).toBe(8);
  });
});
