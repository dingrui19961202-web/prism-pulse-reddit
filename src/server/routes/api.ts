import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import {
  buildSpoilerFreeShareText,
  computeStarsAndScore,
  simulateBoard,
  validateCustomPuzzle,
} from '../../shared/engine.ts';
import {
  getDailyPuzzle,
  getDayNumber,
  getPracticePuzzle,
  getUtcDateString,
  shiftUtcDateString,
} from '../../shared/generator.ts';
import type {
  ArchiveSummary,
  CustomPuzzleSummary,
  DifficultyTier,
  ForgePublishRequest,
  ForgePublishResponse,
  HeatmapData,
  InitPayload,
  LeaderboardEntry,
  PlayerStats,
  PuzzleDefinition,
  ShareCommentRequest,
  ShareCommentResponse,
  SolveRecord,
  SubmitSolveRequest,
  SubmitSolveResponse,
} from '../../shared/types.ts';
import { createCustomPuzzlePost } from '../core/post.ts';

type ErrorResponse = {
  status: 'error';
  message: string;
};

export const api = new Hono();

const safeJsonParse = <T>(raw: string | undefined | null, fallback: T): T => {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

const getCurrentUserProfile = async (): Promise<{
  username: string;
  snoovatarUrl: string;
}> => {
  try {
    const user = await reddit.getCurrentUser();
    if (user) {
      let snoo = '';
      try {
        snoo = (await user.getSnoovatarUrl()) ?? '';
      } catch {
        snoo = '';
      }
      return { username: user.username, snoovatarUrl: snoo };
    }
  } catch {
    // Fall back to getCurrentUsername
  }
  try {
    const username = await reddit.getCurrentUsername();
    return { username: username ?? 'guest', snoovatarUrl: '' };
  } catch {
    return { username: 'guest', snoovatarUrl: '' };
  }
};

const loadPlayerStats = async (
  username: string,
  snoovatarUrl: string
): Promise<PlayerStats> => {
  const raw = await redis.get(`pp:user:${username}:stats`);
  const parsed = safeJsonParse<Partial<PlayerStats>>(raw, {});
  const stats: PlayerStats = {
    username,
    snoovatarUrl: snoovatarUrl || parsed.snoovatarUrl || '',
    streak: parsed.streak ?? 0,
    bestStreak: parsed.bestStreak ?? 0,
    totalSolved: parsed.totalSolved ?? 0,
    parMasters: parsed.parMasters ?? 0,
    lastSolvedDate: parsed.lastSolvedDate ?? '',
  };
  if (snoovatarUrl && snoovatarUrl !== parsed.snoovatarUrl) {
    await redis.set(`pp:user:${username}:stats`, JSON.stringify(stats));
  }
  return stats;
};

const loadLeaderboard = async (
  puzzleId: string,
  currentUsername: string
): Promise<{ entries: LeaderboardEntry[]; playerRank: number | null }> => {
  const lbKey = `pp:lb:${puzzleId}`;
  const metaKey = `pp:lbmeta:${puzzleId}`;
  const topRaw = await redis.zRange(lbKey, 0, 9, { by: 'rank', reverse: true });
  const allMeta = await redis.hGetAll(metaKey);

  const entries: LeaderboardEntry[] = [];
  for (const row of topRaw) {
    const parsed = safeJsonParse<LeaderboardEntry | null>(allMeta[row.member], null);
    if (parsed) {
      entries.push({ ...parsed, score: row.score });
    }
  }

  let playerRank: number | null = null;
  if (currentUsername && currentUsername !== 'guest') {
    const score = await redis.zScore(lbKey, currentUsername);
    if (score !== undefined) {
      // Count how many players have strictly higher score using reverse rank scan (top 200)
      const ranked = await redis.zRange(lbKey, 0, 199, { by: 'rank', reverse: true });
      const idx = ranked.findIndex((r) => r.member === currentUsername);
      if (idx >= 0) playerRank = idx + 1;
    }
  }

  return { entries, playerRank };
};

const loadHeatmap = async (puzzleId: string): Promise<HeatmapData> => {
  const [cellRaw, distRaw, metaRaw] = await Promise.all([
    redis.hGetAll(`pp:heat:${puzzleId}`),
    redis.hGetAll(`pp:dist:${puzzleId}`),
    redis.hGetAll(`pp:pmeta:${puzzleId}`),
  ]);

  const cellCounts: Record<string, number> = {};
  for (const [k, v] of Object.entries(cellRaw)) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) cellCounts[k] = n;
  }

  const pieceDist: Record<string, number> = {};
  for (const [k, v] of Object.entries(distRaw)) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) pieceDist[k] = n;
  }

  return {
    totalSolvers: Number(metaRaw.solvers ?? 0) || 0,
    parMasterCount: Number(metaRaw.parMasters ?? 0) || 0,
    cellCounts,
    pieceDist,
  };
};

const loadCustomPuzzle = async (puzzleId: string): Promise<PuzzleDefinition | null> => {
  const raw = await redis.get(`pp:custom:${puzzleId}`);
  return safeJsonParse<PuzzleDefinition | null>(raw, null);
};

const loadCommunityPuzzles = async (): Promise<CustomPuzzleSummary[]> => {
  const rawList = await redis.zRange('pp:custom:index', 0, 11, { by: 'rank', reverse: true });
  const results: CustomPuzzleSummary[] = [];
  for (const item of rawList) {
    const puzzle = await loadCustomPuzzle(item.member);
    if (!puzzle) continue;
    const meta = await redis.hGetAll(`pp:pmeta:${puzzle.id}`);
    const postUrl = await redis.get(`pp:custom:url:${puzzle.id}`);
    const entry: CustomPuzzleSummary = {
      id: puzzle.id,
      title: puzzle.title,
      author: puzzle.author ?? 'redditor',
      par: puzzle.par,
      solvers: Number(meta.solvers ?? 0) || 0,
      ...(postUrl ? { postUrl } : {}),
    };
    results.push(entry);
  }
  return results;
};

const resolvePuzzleById = async (
  puzzleId: string,
  todayStr: string
): Promise<PuzzleDefinition | null> => {
  if (puzzleId.startsWith('daily-')) {
    const dateStr = puzzleId.slice('daily-'.length);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return getDailyPuzzle(dateStr, dateStr === todayStr ? 'daily' : 'archive');
    }
  }
  if (puzzleId.startsWith('practice-')) {
    const parts = puzzleId.split('-');
    const tierRaw = (parts[1] ?? 'SPECTRUM').toUpperCase();
    const seedNum = Number(parts[2] ?? 1);
    const validTiers: readonly DifficultyTier[] = [
      'CHILL',
      'BRIGHT',
      'SPECTRUM',
      'REFRACT',
      'PORTAL',
      'PRISMATIC',
      'MASTER',
    ];
    const tier = validTiers.find((t) => t === tierRaw) ?? 'SPECTRUM';
    return getPracticePuzzle(Number.isFinite(seedNum) ? seedNum : 1, tier);
  }
  return await loadCustomPuzzle(puzzleId);
};

api.get('/init', async (c) => {
  const postId = context.postId ?? 'local-dev';
  const subredditName = context.subredditName ?? 'prismpulse';
  const todayStr = getUtcDateString();

  try {
    const { username, snoovatarUrl } = await getCurrentUserProfile();
    const postData = context.postData ?? {};

    let postMode: 'daily' | 'custom' = 'daily';
    let activePuzzle: PuzzleDefinition = getDailyPuzzle(todayStr, 'daily');

    if (postData.mode === 'custom' && typeof postData.customPuzzleId === 'string') {
      const custom = await loadCustomPuzzle(postData.customPuzzleId);
      if (custom) {
        postMode = 'custom';
        activePuzzle = custom;
      }
    } else if (typeof postData.dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(postData.dateStr)) {
      activePuzzle = getDailyPuzzle(
        postData.dateStr,
        postData.dateStr === todayStr ? 'daily' : 'archive'
      );
    }

    const [player, lb, heatmap, solvedRaw, communityPuzzles] = await Promise.all([
      loadPlayerStats(username, snoovatarUrl),
      loadLeaderboard(activePuzzle.id, username),
      loadHeatmap(activePuzzle.id),
      redis.get(`pp:solve:${activePuzzle.id}:${username}`),
      loadCommunityPuzzles(),
    ]);

    const alreadySolved = safeJsonParse<SolveRecord | null>(solvedRaw, null);

    // Build 7-day archive list (today + previous 6 days)
    const archiveSummaries: ArchiveSummary[] = [];
    for (let offset = 0; offset < 7; offset++) {
      const dStr = shiftUtcDateString(todayStr, -offset);
      const p = getDailyPuzzle(dStr, offset === 0 ? 'daily' : 'archive');
      const sRaw = await redis.get(`pp:solve:${p.id}:${username}`);
      archiveSummaries.push({
        id: p.id,
        dateStr: dStr,
        dayNumber: p.dayNumber,
        tier: p.tier,
        par: p.par,
        title: p.title,
        solved: Boolean(sRaw),
      });
    }

    return c.json<InitPayload>({
      postId,
      subredditName,
      todayStr,
      dayNumber: getDayNumber(todayStr),
      postMode,
      activePuzzle,
      archiveSummaries,
      player,
      alreadySolved,
      leaderboard: lb.entries,
      playerRank: lb.playerRank,
      heatmap,
      communityPuzzles,
    });
  } catch (error) {
    console.error('Init failed:', error);
    return c.json<ErrorResponse>(
      { status: 'error', message: error instanceof Error ? error.message : 'Init failed' },
      500
    );
  }
});

api.get('/puzzle/:puzzleId', async (c) => {
  const puzzleId = c.req.param('puzzleId');
  const todayStr = getUtcDateString();
  const puzzle = await resolvePuzzleById(puzzleId, todayStr);
  if (!puzzle) {
    return c.json<ErrorResponse>({ status: 'error', message: 'Puzzle not found' }, 404);
  }

  const { username } = await getCurrentUserProfile();
  const [lb, heatmap, solvedRaw] = await Promise.all([
    loadLeaderboard(puzzle.id, username),
    loadHeatmap(puzzle.id),
    redis.get(`pp:solve:${puzzle.id}:${username}`),
  ]);

  return c.json({
    puzzle,
    alreadySolved: safeJsonParse<SolveRecord | null>(solvedRaw, null),
    leaderboard: lb.entries,
    playerRank: lb.playerRank,
    heatmap,
  });
});

api.post('/submit', async (c) => {
  const todayStr = getUtcDateString();
  const subredditName = context.subredditName ?? 'prismpulse';
  const body = await c.req.json<SubmitSolveRequest>();

  const puzzle = await resolvePuzzleById(body.puzzleId, todayStr);
  if (!puzzle) {
    return c.json<ErrorResponse>({ status: 'error', message: 'Puzzle not found' }, 404);
  }

  // Server-side deterministic optical verification (anti-cheat)
  const sim = simulateBoard(puzzle.grid, body.placements);
  if (!sim.solved) {
    return c.json<ErrorResponse>(
      { status: 'error', message: 'Circuit verification failed — not all crystal targets are lit.' },
      400
    );
  }

  const { username, snoovatarUrl } = await getCurrentUserProfile();
  const piecesUsed = body.placements.length;
  const elapsedMs = Math.max(500, Math.min(3_600_000, Math.floor(body.elapsedMs)));
  const hintsUsed = Math.max(0, Math.min(20, Math.floor(body.hintsUsed)));
  const { stars, score } = computeStarsAndScore(puzzle.par, piecesUsed, elapsedMs, hintsUsed);

  const solveKey = `pp:solve:${puzzle.id}:${username}`;
  const prevSolve = safeJsonParse<SolveRecord | null>(await redis.get(solveKey), null);
  const isFirstSolve = prevSolve === null;
  const isNewBest = prevSolve === null || score > prevSolve.score;

  const stats = await loadPlayerStats(username, snoovatarUrl);

  if (isFirstSolve) {
    stats.totalSolved += 1;
    if (stars === 3) stats.parMasters += 1;

    // Update daily streak ONLY when solving today's official daily puzzle
    if (puzzle.id === `daily-${todayStr}`) {
      const yesterday = shiftUtcDateString(todayStr, -1);
      if (stats.lastSolvedDate === yesterday) {
        stats.streak += 1;
      } else if (stats.lastSolvedDate !== todayStr) {
        stats.streak = 1;
      }
      stats.lastSolvedDate = todayStr;
      if (stats.streak > stats.bestStreak) {
        stats.bestStreak = stats.streak;
      }
    }

    await redis.set(`pp:user:${username}:stats`, JSON.stringify(stats));

    // Update subreddit heatmap + piece count distribution
    const heatKey = `pp:heat:${puzzle.id}`;
    const distKey = `pp:dist:${puzzle.id}`;
    const metaKey = `pp:pmeta:${puzzle.id}`;
    const ops: Promise<unknown>[] = [
      redis.hIncrBy(metaKey, 'solvers', 1),
      redis.hIncrBy(distKey, String(piecesUsed), 1),
    ];
    if (stars === 3) {
      ops.push(redis.hIncrBy(metaKey, 'parMasters', 1));
    }
    for (const p of body.placements) {
      ops.push(redis.hIncrBy(heatKey, `${p.row},${p.col}`, 1));
    }
    await Promise.all(ops);

    // Best-effort automatic Reddit User Flair badge for Par Masters on Today's Daily!
    if (
      puzzle.id === `daily-${todayStr}` &&
      stars === 3 &&
      username !== 'guest' &&
      context.subredditName
    ) {
      try {
        await reddit.setUserFlair({
          subredditName: context.subredditName,
          username,
          text: `⚡ Par Master · 🔥${stats.streak}d`,
          backgroundColor: '#1E1B4B',
          textColor: 'light',
        });
      } catch {
        // Non-fatal if subreddit disables custom flair
      }
    }
  } else if (prevSolve && stars === 3 && prevSolve.stars < 3) {
    stats.parMasters += 1;
    await redis.set(`pp:user:${username}:stats`, JSON.stringify(stats));
  }

  if (isNewBest) {
    const record: SolveRecord = {
      puzzleId: puzzle.id,
      piecesUsed,
      elapsedMs,
      hintsUsed,
      stars,
      score,
      placements: body.placements,
    };
    await redis.set(solveKey, JSON.stringify(record));

    const entry: LeaderboardEntry = {
      username,
      snoovatarUrl: stats.snoovatarUrl,
      piecesUsed,
      elapsedMs,
      stars,
      hintsUsed,
      streak: stats.streak,
      score,
    };
    await Promise.all([
      redis.zAdd(`pp:lb:${puzzle.id}`, { member: username, score }),
      redis.hSet(`pp:lbmeta:${puzzle.id}`, { [username]: JSON.stringify(entry) }),
    ]);
  }

  const [lb, heatmap] = await Promise.all([
    loadLeaderboard(puzzle.id, username),
    loadHeatmap(puzzle.id),
  ]);

  const shareText = buildSpoilerFreeShareText(
    puzzle,
    sim,
    piecesUsed,
    elapsedMs,
    hintsUsed,
    stars,
    stats.streak,
    lb.playerRank,
    subredditName
  );

  return c.json<SubmitSolveResponse>({
    ok: true,
    verified: true,
    stars,
    score,
    isNewBest,
    player: stats,
    leaderboard: lb.entries,
    playerRank: lb.playerRank,
    heatmap,
    shareText,
  });
});

api.post('/share-comment', async (c) => {
  const { postId } = context;
  if (!postId) {
    return c.json<ShareCommentResponse>(
      { ok: false, message: 'No active Reddit post context for commenting.' },
      400
    );
  }

  const body = await c.req.json<ShareCommentRequest>();
  const trimmed = body.text.trim().slice(0, 1200);
  if (!trimmed) {
    return c.json<ShareCommentResponse>({ ok: false, message: 'Empty share card.' }, 400);
  }

  try {
    const comment = await reddit.submitComment({
      id: postId,
      text: trimmed,
      runAs: 'USER',
    });
    return c.json<ShareCommentResponse>({
      ok: true,
      commentUrl: comment.permalink
        ? `https://www.reddit.com${comment.permalink}`
        : undefined,
      message: 'Posted spoiler-free result to comments!',
    });
  } catch (err) {
    console.warn('submitComment as USER failed:', err);
    return c.json<ShareCommentResponse>(
      {
        ok: false,
        message: 'Could not post comment directly — result copied so you can paste it!',
      },
      200
    );
  }
});

api.post('/forge/publish', async (c) => {
  const body = await c.req.json<ForgePublishRequest>();
  const cleanTitle = body.title.trim().replace(/\s+/g, ' ').slice(0, 42) || 'Untitled Prism';
  const validation = validateCustomPuzzle(body.grid, body.solution);

  if (!validation.ok) {
    return c.json<ForgePublishResponse>({ ok: false, message: validation.reason }, 400);
  }

  const { username } = await getCurrentUserProfile();
  const now = Date.now();
  const id = `ugc-${now.toString(36)}-${Math.floor(Math.random() * 1296).toString(36)}`;
  const todayStr = getUtcDateString();

  const puzzle: PuzzleDefinition = {
    id,
    mode: 'custom',
    dayNumber: getDayNumber(todayStr),
    dateStr: todayStr,
    title: cleanTitle,
    subtitle: `Forged by u/${username} · Verified Par ${validation.par}`,
    tier: validation.par >= 6 ? 'MASTER' : validation.par >= 4 ? 'SPECTRUM' : 'CHILL',
    par: validation.par,
    grid: body.grid,
    solution: body.solution,
    author: username,
  };

  await redis.set(`pp:custom:${id}`, JSON.stringify(puzzle));
  await redis.zAdd('pp:custom:index', { member: id, score: now });

  let postUrl: string | undefined;
  try {
    const post = await createCustomPuzzlePost({
      puzzleId: id,
      title: cleanTitle,
      author: username,
      par: validation.par,
    });
    postUrl = `https://www.reddit.com/r/${context.subredditName}/comments/${post.id}`;
    await redis.set(`pp:custom:url:${id}`, postUrl);
  } catch (err) {
    console.warn('Custom post creation skipped or failed:', err);
  }

  return c.json<ForgePublishResponse>({
    ok: true,
    puzzleId: id,
    ...(postUrl ? { postUrl } : {}),
    message: postUrl
      ? 'Puzzle forged and published as a live Reddit post!'
      : 'Puzzle forged and added to the Community gallery!',
  });
});
