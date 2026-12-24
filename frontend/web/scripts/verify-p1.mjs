import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'krikbuzz-fe-test-'));

async function importTs(relPath) {
  const outfile = path.join(tmpDir, path.basename(relPath).replace(/\.ts$/, '.mjs'));
  await build({
    entryPoints: [path.join(root, relPath)],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
    logLevel: 'silent'
  });
  return import(pathToFileURL(outfile).href);
}

try {
  const liveScore = await importTs('src/lib/liveScore.ts');
  const { applyBallToMatchDetail, buildLeaderboardParams } = liveScore;

  // 1. Leaderboard params include innings when scope === "innings"
  assert.deepEqual(buildLeaderboardParams('innings', 1), { scope: 'innings', innings: 1, limit: 25 });
  assert.deepEqual(buildLeaderboardParams('innings', 2), { scope: 'innings', innings: 2, limit: 25 });
  assert.deepEqual(buildLeaderboardParams('match', 2), { scope: 'match', limit: 25 });
  assert.deepEqual(buildLeaderboardParams('all', 1), { scope: 'all', limit: 25 });

  // 2. WebSocket URL builder (avoiding import.meta.env runtime in Node by checking source + helper)
  const wsSource = fs.readFileSync(path.join(root, 'src/lib/ws.ts'), 'utf8');
  assert.match(wsSource, /export function buildMatchStreamUrl/);
  assert.match(wsSource, /const isReconnect = hasOpenedOnce;/);
  assert.match(wsSource, /handlers\.onMessage\(parsed\.data,\s*\{\s*isReconnect\s*\}\)/);

  // 3. Pure live score updates on normal balls without GET /api/matches/:id
  const baseMatch = {
    id: 'demo',
    title: 'Demo T20',
    format: 'T20',
    status: 'live',
    cycle: 1,
    currentInnings: 2,
    target: 191,
    lastSeq: 100,
    score: {
      runs: 160,
      wickets: 4,
      legalBalls: 102,
      overs: '17.0',
      runRate: 9.41,
      requiredRunRate: 10.33,
      runsNeeded: 31,
      ballsRemaining: 18
    },
    innings1Score: {
      teamCode: 'BLR',
      teamName: 'Bengaluru XI',
      runs: 190,
      wickets: 6,
      overs: '20.0',
      runRate: 9.5
    },
    batters: [
      { name: 'A. Sharma', onStrike: true, out: false, dismissal: null, runs: 58, balls: 35, fours: 5, sixes: 3, strikeRate: 165.71 },
      { name: 'R. Nair', onStrike: false, out: false, dismissal: null, runs: 18, balls: 13, fours: 2, sixes: 0, strikeRate: 138.46 }
    ],
    bowler: { name: 'K. Patel', overs: '3.0', legalBalls: 18, maidens: 0, runs: 26, wickets: 2, economy: 8.67 },
    openPredictionOver: null,
    recentBalls: []
  };

  // 3a. Four (no refresh needed, keeps strike)
  const ball101 = {
    seq: 101,
    matchId: 'demo',
    cycle: 1,
    innings: 2,
    over: 18,
    deliveryIndex: 1,
    ballInOver: 1,
    overDisplay: '17.1',
    runsBatter: 4,
    runsExtras: 0,
    runsTotal: 4,
    extrasType: 'none',
    isLegal: true,
    isWicket: false,
    dismissalType: 'none',
    batter: 'A. Sharma',
    nonStriker: 'R. Nair',
    bowler: 'K. Patel',
    outBatter: null,
    commentary: 'Driven through cover.',
    scoreSnapshot: { runs: 164, wickets: 4, overs: '17.1', runRate: 9.55 },
    createdAt: '2026-12-24T00:00:00.000Z'
  };
  const r1 = applyBallToMatchDetail(baseMatch, ball101);
  assert.equal(r1.needsFullRefresh, false, 'normal four must not trigger GET /matches/:id');
  assert.equal(r1.next.lastSeq, 101);
  assert.equal(r1.next.score.runs, 164);
  assert.equal(r1.next.score.legalBalls, 103);
  assert.equal(r1.next.score.ballsRemaining, 17);
  assert.equal(r1.next.score.runsNeeded, 27);
  assert.equal(r1.next.batters[0].runs, 62);
  assert.equal(r1.next.batters[0].fours, 6);
  assert.equal(r1.next.batters[0].onStrike, true);
  assert.equal(r1.next.bowler.overs, '3.1');
  assert.equal(r1.next.bowler.runs, 30);

  // 3b. Wide (no legal ball increment, no batter ball faced, no refresh needed)
  const ball102 = {
    ...ball101,
    seq: 102,
    deliveryIndex: 2,
    ballInOver: 1,
    runsBatter: 0,
    runsExtras: 1,
    runsTotal: 1,
    extrasType: 'wide',
    isLegal: false,
    scoreSnapshot: { runs: 165, wickets: 4, overs: '17.1', runRate: 9.61 }
  };
  const r2 = applyBallToMatchDetail(r1.next, ball102);
  assert.equal(r2.needsFullRefresh, false, 'wide must not trigger GET /matches/:id');
  assert.equal(r2.next.score.runs, 165);
  assert.equal(r2.next.score.legalBalls, 103);
  assert.equal(r2.next.batters[0].balls, 36);
  assert.equal(r2.next.bowler.legalBalls, 19);
  assert.equal(r2.next.bowler.runs, 31);

  // 3c. Single (rotates strike, no refresh needed)
  const ball103 = {
    ...ball101,
    seq: 103,
    deliveryIndex: 3,
    ballInOver: 2,
    overDisplay: '17.2',
    runsBatter: 1,
    runsTotal: 1,
    scoreSnapshot: { runs: 166, wickets: 4, overs: '17.2', runRate: 9.58 }
  };
  const r3 = applyBallToMatchDetail(r2.next, ball103);
  assert.equal(r3.needsFullRefresh, false, 'single must not trigger GET /matches/:id');
  assert.equal(r3.next.batters[0].onStrike, false);
  assert.equal(r3.next.batters[1].onStrike, true);

  // 3d. Duplicate/stale seq is idempotent
  const dup = applyBallToMatchDetail(r3.next, ball103);
  assert.equal(dup.needsFullRefresh, false);
  assert.equal(dup.next, r3.next);

  // 3e. Wicket marks batter out, credits bowler, and requests refresh for incoming batter
  const ball104 = {
    ...ball101,
    seq: 104,
    deliveryIndex: 4,
    ballInOver: 3,
    overDisplay: '17.3',
    runsBatter: 0,
    runsTotal: 0,
    isWicket: true,
    dismissalType: 'caught',
    batter: 'R. Nair',
    nonStriker: 'A. Sharma',
    outBatter: 'R. Nair',
    scoreSnapshot: { runs: 166, wickets: 5, overs: '17.3', runRate: 9.49 }
  };
  const r4 = applyBallToMatchDetail(r3.next, ball104);
  assert.equal(r4.needsFullRefresh, true, 'wicket should trigger one refresh for incoming batter');
  assert.equal(r4.next.score.wickets, 5);
  assert.equal(r4.next.batters[1].out, true);
  assert.equal(r4.next.bowler.wickets, 3);

  // 3f. Cycle reset triggers refresh
  const rCycle = applyBallToMatchDetail(r4.next, { ...ball101, seq: 105, cycle: 2 });
  assert.equal(rCycle.needsFullRefresh, true, 'cycle change must trigger snapshot refresh');

  // 3g. Structural check on MatchContext.tsx
  const ctxSource = fs.readFileSync(path.join(root, 'src/state/MatchContext.tsx'), 'utf8');
  assert.match(ctxSource, /if \(!readyMatchId\) return;/, 'WS effect must be gated by readyMatchId');
  assert.match(ctxSource, /if \(isReconnect && msg\.replayedCount > 0\)/, 'replay banner must only appear on reconnect');
  assert.doesNotMatch(ctxSource, /case "ball":[\s\S]{0,600}api\.getMatch\(/, 'ball handler must not call api.getMatch directly');
  assert.equal((ctxSource.match(/buildLeaderboardParams\(/g) ?? []).length >= 2, true, 'buildLeaderboardParams used in snapshot and refresh');

  console.log('PASS: All frontend P1 verification checks passed.');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
