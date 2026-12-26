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
  const {
    applyBallToMatchDetail,
    buildLeaderboardParams,
    scopePredictionsToMatch,
    scopeSummariesToMatch,
    syncMatchListItemFromDetail
  } = liveScore;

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

  // 3h. syncMatchListItemFromDetail keeps /matches fixture card synced across innings 1 & 2
  const initialItem = {
    id: 'demo',
    title: 'Demo T20',
    format: 'T20',
    status: 'live',
    currentInnings: 1,
    target: null,
    lastSeq: 34,
    battingTeam: { code: 'BLR', name: 'Bengaluru XI', runs: 37, wickets: 0, overs: '5.4', runRate: 6.53 },
    bowlingTeam: { code: 'MUM', name: 'Mumbai XI', runs: 0, wickets: 0, overs: '0.0', runRate: 0 }
  };
  const inn1Detail = {
    ...baseMatch,
    currentInnings: 1,
    target: null,
    lastSeq: 40,
    score: { runs: 45, wickets: 1, legalBalls: 36, overs: '6.0', runRate: 7.5, requiredRunRate: null, runsNeeded: null, ballsRemaining: null },
    innings1Score: { teamCode: 'BLR', teamName: 'Bengaluru XI', runs: 45, wickets: 1, overs: '6.0', runRate: 7.5 }
  };
  const syncedInn1 = syncMatchListItemFromDetail(initialItem, inn1Detail);
  assert.equal(syncedInn1.battingTeam.code, 'BLR');
  assert.equal(syncedInn1.battingTeam.runs, 45);
  assert.equal(syncedInn1.bowlingTeam.code, 'MUM');
  assert.equal(syncedInn1.bowlingTeam.runs, 0);

  const inn2Detail = {
    ...baseMatch,
    currentInnings: 2,
    target: 154,
    lastSeq: 125,
    score: { runs: 29, wickets: 0, legalBalls: 18, overs: '3.0', runRate: 9.67, requiredRunRate: 7.35, runsNeeded: 125, ballsRemaining: 102 },
    innings1Score: { teamCode: 'BLR', teamName: 'Bengaluru XI', runs: 153, wickets: 4, overs: '20.0', runRate: 7.65 },
    innings2Score: { teamCode: 'MUM', teamName: 'Mumbai XI', runs: 29, wickets: 0, overs: '3.0', runRate: 9.67 }
  };
  const syncedInn2 = syncMatchListItemFromDetail(syncedInn1, inn2Detail);
  assert.equal(syncedInn2.currentInnings, 2);
  assert.equal(syncedInn2.battingTeam.code, 'MUM');
  assert.equal(syncedInn2.battingTeam.runs, 29);
  assert.equal(syncedInn2.bowlingTeam.code, 'BLR');
  assert.equal(syncedInn2.bowlingTeam.runs, 153);
  assert.equal(syncedInn2.bowlingTeam.wickets, 4);

  // 3i. scopePredictionsToMatch clears stale previous-innings openOver and prior-cycle picks
  const stalePreds = {
    matchId: 'demo',
    openOver: {
      innings: 1,
      over: 18,
      locksOnBall: '17.1',
      totalPicks: 2,
      distribution: { '0-5': 50, '6-10': 50, '11+': 0 }
    },
    myPredictions: [
      {
        id: 'p-old',
        matchId: 'demo',
        cycle: 1,
        userId: 'u1',
        innings: 1,
        over: 5,
        bucket: '6-10',
        status: 'settled',
        actualRuns: 8,
        actualBucket: '6-10',
        points: 10,
        createdAt: '2026-12-25T00:00:00.000Z',
        settledAt: '2026-12-25T00:01:00.000Z'
      },
      {
        id: 'p-new',
        matchId: 'demo',
        cycle: 2,
        userId: 'u1',
        innings: 2,
        over: 1,
        bucket: '0-5',
        status: 'open',
        actualRuns: null,
        actualBucket: null,
        points: null,
        createdAt: '2026-12-25T00:02:00.000Z',
        settledAt: null
      }
    ]
  };
  const scopedRollover = scopePredictionsToMatch(stalePreds, {
    id: 'demo',
    cycle: 2,
    currentInnings: 2,
    status: 'live'
  });
  assert.equal(scopedRollover.openOver, null, 'innings 1 openOver must be cleared once innings 2 starts');
  assert.deepEqual(scopedRollover.myPredictions.map((p) => p.id), ['p-new'], 'prior-cycle picks must be filtered out');

  const activeInn1 = scopePredictionsToMatch(stalePreds, {
    id: 'demo',
    cycle: 1,
    currentInnings: 1,
    status: 'live'
  });
  assert.equal(activeInn1.openOver?.over, 18);
  assert.deepEqual(activeInn1.myPredictions.map((p) => p.id), ['p-old']);

  const startedOver = scopePredictionsToMatch(stalePreds, {
    id: 'demo', cycle: 1, currentInnings: 1, status: 'live', recentBalls: [
      { ...ball101, cycle: 1, innings: 1, over: 18, seq: 101 }
    ]
  });
  assert.equal(startedOver.openOver, null, 'first live ball must hide the now-locked pick');
  const laterOver = scopePredictionsToMatch(stalePreds, {
    id: 'demo', cycle: 1, currentInnings: 1, status: 'live', recentBalls: [
      { ...ball101, cycle: 1, innings: 1, over: 19, seq: 102 }
    ]
  });
  assert.equal(laterOver.openOver, null, 'late prediction response must not reopen a past over');

  // 3j. scopeSummariesToMatch scopes by cycle AND innings (never shows prior-cycle same-innings summary)
  const mixedSummaries = [
    { cycle: 4, innings: 1, highlights: ['I1'], asOfSeq: 120, generatedAt: '2026-12-25T00:00:00.000Z', source: 'fallback' },
    { cycle: 4, innings: 2, highlights: ['I2'], asOfSeq: 240, generatedAt: '2026-12-25T00:05:00.000Z', source: 'fallback' }
  ];
  assert.deepEqual(
    scopeSummariesToMatch(mixedSummaries, { cycle: 4, currentInnings: 1, status: 'live' }).map((s) => s.innings),
    [1],
    'Innings 2 summary must not appear while live match is in Innings 1'
  );
  assert.deepEqual(
    scopeSummariesToMatch(mixedSummaries, { cycle: 4, currentInnings: 2, status: 'live' }).map((s) => s.innings),
    [1, 2]
  );
  assert.deepEqual(
    scopeSummariesToMatch(mixedSummaries, { cycle: 4, currentInnings: 1, status: 'completed' }).map((s) => s.innings),
    [1, 2]
  );

  // Same-innings cross-cycle regression: Cycle 3 Innings 1 vs Cycle 4 Innings 1
  const crossCycleSameInnings = [
    { cycle: 3, innings: 1, highlights: ['Old C3 I1'], asOfSeq: 600, generatedAt: '2026-12-25T00:00:00.000Z', source: 'fallback' },
    { cycle: 4, innings: 1, highlights: ['New C4 I1'], asOfSeq: 821, generatedAt: '2026-12-25T00:05:00.000Z', source: 'llm' }
  ];
  const scopedC4 = scopeSummariesToMatch(crossCycleSameInnings, { cycle: 4, currentInnings: 1, status: 'live' });
  assert.deepEqual(scopedC4.map((s) => `${s.cycle}:${s.innings}`), ['4:1'], 'only current cycle summary must survive');

  // Fallback /api/matches/demo/summary response with isCurrentCycle: false during Cycle 4 Innings 1
  const priorCycleFallback = scopeSummariesToMatch(
    [{ cycle: 3, innings: 1, highlights: ['Old C3 I1'], asOfSeq: 600, generatedAt: '2026-12-25T00:00:00.000Z', source: 'fallback' }],
    { cycle: 4, currentInnings: 1, status: 'live' },
    { cycle: 3, currentCycle: 4, isCurrentCycle: false }
  );
  assert.deepEqual(priorCycleFallback, [], 'prior-cycle fallback summary response must be hidden during new cycle');

  // SummaryResponseSchema preserves cycle metadata
  const typesMod = await importTs('src/lib/types.ts');
  const parsedSummary = typesMod.SummaryResponseSchema.parse({
    matchId: 'demo',
    cycle: 3,
    currentCycle: 4,
    isCurrentCycle: false,
    summaries: [
      {
        cycle: 3,
        innings: 1,
        highlights: ['A', 'B', 'C'],
        asOfSeq: 600,
        generatedAt: '2026-12-25T00:00:00.000Z',
        source: 'fallback'
      }
    ]
  });
  assert.equal(parsedSummary.cycle, 3);
  assert.equal(parsedSummary.currentCycle, 4);
  assert.equal(parsedSummary.isCurrentCycle, false);
  assert.equal(parsedSummary.summaries[0].cycle, 3);

  // 3k. MatchContext clears stale cycle/innings state immediately on rollover
  assert.match(ctxSource, /setSummaries\(\[\]\);/, 'MatchContext must clear summaries on cycle rollover');
  assert.match(ctxSource, /setPredictions\(null\);/, 'MatchContext must clear predictions on cycle rollover');
  assert.match(ctxSource, /scopePredictionsToMatch\(/, 'MatchContext must scope predictions to active match/cycle/innings');
  assert.match(ctxSource, /scopeSummariesToMatch\(/, 'MatchContext must scope summaries to active innings');

  // 4. Real-matches QA fixes: detail startTime query, identity mismatch guard, statusText suppression, Postponed/all filters
  const realMatchesMod = await importTs('src/lib/realMatches.ts');
  const {
    buildRealMatchDetailPath,
    countRealMatchesByStatus,
    filterRealMatches,
    formatCacheSummary,
    getAutoRefreshIntervalMs,
    getSafeRealStatusText,
    getVisibleRealFilters,
    isRealDetailIdentityMatch,
    shouldRefreshOnVisibilityReturn
  } = realMatchesMod;

  assert.equal(
    buildRealMatchDetailPath('sportscore:australia-vs-new-zealand', '2026-12-25T23:30:00+00:00'),
    '/real-matches/sportscore%3Aaustralia-vs-new-zealand?startTime=2026-12-25T23%3A30%3A00%2B00%3A00'
  );
  assert.equal(
    buildRealMatchDetailPath('sportscore:demo', null),
    '/real-matches/sportscore%3Ademo'
  );

  // Slug collision guard rejects mismatched startTime (Dec 26 upcoming vs Dec 17 completed)
  assert.equal(
    isRealDetailIdentityMatch(
      { slug: 'australia-vs-new-zealand', startTime: '2026-12-25T23:30:00+00:00' },
      { slug: 'australia-vs-new-zealand', startTime: '2026-12-17T00:30:00+00:00' }
    ),
    false,
    'detail with different startTime must fail identity check'
  );
  assert.equal(
    isRealDetailIdentityMatch(
      { slug: 'australia-vs-new-zealand', startTime: '2026-12-25T23:30:00+00:00' },
      { slug: 'australia-vs-new-zealand', startTime: '2026-12-25T23:30:00.000Z' }
    ),
    true,
    'equivalent ISO timestamps (Z vs +00:00) must pass identity check'
  );
  assert.equal(
    isRealDetailIdentityMatch(
      { slug: 'australia-vs-new-zealand', startTime: '2026-12-25T23:30:00+00:00' },
      { slug: 'australia-vs-new-zealand', startTime: null }
    ),
    false,
    'detail without startTime cannot prove fixture identity'
  );
  assert.equal(
    isRealDetailIdentityMatch(
      { slug: 'australia-vs-new-zealand', startTime: null },
      { slug: 'australia-vs-new-zealand', startTime: '2026-12-25T23:30:00+00:00' }
    ),
    false,
    'selected fixture without startTime cannot prove detail identity'
  );

  // Contradictory innings-side statusText suppression (both backend flag and frontend defense-in-depth)
  assert.equal(
    getSafeRealStatusText({
      status: 'live',
      statusText: '1st innings (home)',
      statusTextSuppressed: true,
      home: { score: '0/0' },
      away: { score: '131/9' }
    }),
    null,
    'backend-suppressed statusText must stay null'
  );
  assert.equal(
    getSafeRealStatusText({
      status: 'live',
      statusText: '1st innings (home)',
      statusTextSuppressed: false,
      home: { score: '0/0' },
      away: { score: '131/9' }
    }),
    null,
    'contradictory innings (home) with 0/0 home score must be suppressed'
  );
  assert.equal(
    getSafeRealStatusText({
      status: 'live',
      statusText: '1st innings (away)',
      statusTextSuppressed: false,
      home: { score: '0/0' },
      away: { score: '131/9' }
    }),
    '1st innings (away)',
    'consistent innings (away) statusText must be preserved'
  );

  // Postponed and all returned statuses are accounted for in filter pills
  const sampleRealMatches = [
    { status: 'live' },
    { status: 'live' },
    { status: 'upcoming' },
    { status: 'upcoming' },
    { status: 'upcoming' },
    { status: 'postponed' }
  ];
  const realCounts = countRealMatchesByStatus(sampleRealMatches);
  assert.equal(realCounts.all, 6);
  assert.equal(realCounts.postponed, 1);
  const visibleRealFilters = getVisibleRealFilters(realCounts);
  assert.ok(visibleRealFilters.some((f) => f.id === 'postponed'), 'Postponed filter pill must be visible');
  assert.equal(filterRealMatches(sampleRealMatches, 'postponed').length, 1);

  // Auto-refresh interval, visibility-return freshness, cache summary, and request abort guards
  assert.equal(getAutoRefreshIntervalMs(true, 60), 60_000, 'live feed respects 60s cache floor');
  assert.equal(getAutoRefreshIntervalMs(true, 15), 60_000, 'live feed never polls faster than 60s');
  assert.equal(getAutoRefreshIntervalMs(false, 60), 120_000, 'idle feed slows polling to 120s');

  const baseNow = Date.parse('2026-12-25T08:00:00.000Z');
  assert.equal(
    shouldRefreshOnVisibilityReturn('2026-12-25T07:59:20.000Z', baseNow, 60_000),
    false,
    'recent snapshot (<60s) must not trigger immediate refresh on tab focus'
  );
  assert.equal(
    shouldRefreshOnVisibilityReturn('2026-12-25T07:58:55.000Z', baseNow, 60_000),
    true,
    'older snapshot (>=60s) must refresh when tab becomes visible'
  );
  assert.equal(formatCacheSummary({ status: 'miss', ageSeconds: 0 }), 'Fresh (0s ago)');
  assert.equal(formatCacheSummary({ status: 'hit', ageSeconds: 42 }), 'Cached (42s ago)');
  assert.equal(formatCacheSummary({ status: 'stale', ageSeconds: 95 }), 'Stale cache (95s ago)');

  const realPageSource = fs.readFileSync(path.join(root, 'src/pages/RealMatchesPage.tsx'), 'utf8');
  assert.match(realPageSource, /detailAbortRef\.current\?\.abort\(\)/, 'must abort in-flight detail requests to avoid race');
  assert.match(realPageSource, /visibilitychange/, 'must pause/resume auto-refresh on tab visibility');
  assert.match(realPageSource, /detail\.stale/, 'must display stale notice when detail is cached stale');

  // 5. Over-boundary prediction sync & sidebar rolling-number clipping guards
  const over20Preds = {
    matchId: 'demo',
    openOver: {
      innings: 1,
      over: 20,
      locksOnBall: '19.1',
      totalPicks: 4,
      distribution: { '0-5': 25, '6-10': 50, '11+': 25 }
    },
    myPredictions: []
  };
  const at18_0 = scopePredictionsToMatch(over20Preds, {
    id: 'demo',
    cycle: 1,
    currentInnings: 1,
    status: 'live',
    score: { ...baseMatch.score, legalBalls: 108, overs: '18.0' },
    recentBalls: [{ ...ball101, cycle: 1, innings: 1, over: 18, seq: 108 }]
  });
  assert.equal(at18_0.openOver, null, 'Over 20 openOver must not render while score header is still at 18.0 ov');

  const at18_1 = scopePredictionsToMatch(over20Preds, {
    id: 'demo',
    cycle: 1,
    currentInnings: 1,
    status: 'live',
    score: { ...baseMatch.score, legalBalls: 109, overs: '18.1' },
    recentBalls: [{ ...ball101, cycle: 1, innings: 1, over: 19, seq: 109 }]
  });
  assert.equal(at18_1.openOver?.over, 20, 'Over 20 openOver must reveal once score header reaches 18.1 ov');

  const over19Preds = {
    ...over20Preds,
    openOver: { ...over20Preds.openOver, over: 19, locksOnBall: '18.1' }
  };
  const at18_0WithOver19 = scopePredictionsToMatch(over19Preds, {
    id: 'demo',
    cycle: 1,
    currentInnings: 1,
    status: 'live',
    score: { ...baseMatch.score, legalBalls: 108, overs: '18.0' },
    recentBalls: [{ ...ball101, cycle: 1, innings: 1, over: 18, seq: 108 }]
  });
  assert.equal(at18_0WithOver19.openOver?.over, 19, 'Over 19 openOver remains valid at 18.0 ov');

  const cssSource = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');
  assert.match(cssSource, /\.roll-num\s*\{[^}]*vertical-align:\s*baseline;/s, '.roll-num must align on baseline');
  assert.match(cssSource, /\.roll-num\s*\{[^}]*overflow-y:\s*clip;/s, '.roll-num must clip only vertically');
  const layoutSource = fs.readFileSync(path.join(root, 'src/components/Layout.tsx'), 'utf8');
  assert.match(
    layoutSource,
    /key=\{\`\$\{match\.id\}-\$\{match\.cycle\}-\$\{match\.currentInnings\}\`\}/,
    'sidebar-match-score must reset RollingNumber state across match/cycle/innings rollovers'
  );

  // 6. Score-site inspired UI/UX additions: pinnedMatches grouping, quick ticker, Ctrl+K modal, sticky score bar
  const pinnedMod = await importTs('src/lib/pinnedMatches.ts');
  const { groupMatchesByFormat, togglePinnedMatchId } = pinnedMod;
  assert.deepEqual(togglePinnedMatchId([], 'm1'), ['m1']);
  assert.deepEqual(togglePinnedMatchId(['m1', 'm2'], 'm1'), ['m2']);

  const sampleList = [
    { id: 'm1', title: 'T20 A', format: 'T20', status: 'live' },
    { id: 'm2', title: 'ODI B', format: 'ODI', status: 'upcoming' },
    { id: 'm3', title: 'T20 C', format: 'T20', status: 'completed' }
  ];
  const grouped = groupMatchesByFormat(sampleList, new Set(['m2']));
  assert.equal(grouped[0].id, 'pinned');
  assert.deepEqual(grouped[0].items.map((m) => m.id), ['m2']);
  assert.equal(grouped[1].label, 'T20');
  assert.deepEqual(grouped[1].items.map((m) => m.id), ['m1', 'm3']);

  assert.match(layoutSource, /match-ticker/, 'Layout must include top match-ticker quick switcher');
  assert.match(layoutSource, /QuickJumpModal/, 'Layout must include Ctrl+K QuickJumpModal');
  const matchesPageSource = fs.readFileSync(path.join(root, 'src/pages/MatchesPage.tsx'), 'utf8');
  assert.match(matchesPageSource, /fixture-group-head/, 'MatchesPage must group matches with collapsible headers');
  assert.match(matchesPageSource, /handleTogglePin/, 'MatchesPage must support pinning matches');
  assert.match(matchesPageSource, /match-preview-panel/, 'MatchesPage must include Sofascore-style preview panel');
  const matchCentreSource = fs.readFileSync(path.join(root, 'src/pages/MatchCentrePage.tsx'), 'utf8');
  assert.match(matchCentreSource, /sticky-score-bar/, 'MatchCentrePage must include sticky score bar on scroll');
  assert.match(matchCentreSource, /match-detail-grid/, 'MatchCentrePage must use 2-column detail grid');
  assert.match(matchCentreSource, /RunsPerOverChart/, 'MatchCentrePage must render RunsPerOverChart');

  console.log('PASS: All frontend P1 verification checks passed.');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
