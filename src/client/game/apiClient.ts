import {
  buildSpoilerFreeShareText,
  computeStarsAndScore,
  simulateBoard,
  validateCustomPuzzle,
} from '../../shared/engine.ts';
import {
  getDailyPuzzle,
  getDayNumber,
  getUtcDateString,
  shiftUtcDateString,
} from '../../shared/generator.ts';
import type {
  ArchiveSummary,
  ForgePublishRequest,
  ForgePublishResponse,
  HeatmapData,
  InitPayload,
  LeaderboardEntry,
  PuzzleDefinition,
  ShareCommentRequest,
  ShareCommentResponse,
  SolveRecord,
  SubmitSolveRequest,
  SubmitSolveResponse,
} from '../../shared/types.ts';

type PuzzleFetchResult = {
  puzzle: PuzzleDefinition;
  alreadySolved: SolveRecord | null;
  leaderboard: LeaderboardEntry[];
  playerRank: number | null;
  heatmap: HeatmapData;
};

const buildLocalFallbackInit = (): InitPayload => {
  const todayStr = getUtcDateString();
  const activePuzzle = getDailyPuzzle(todayStr, 'daily');
  const archiveSummaries: ArchiveSummary[] = [];
  for (let i = 0; i < 7; i++) {
    const dStr = shiftUtcDateString(todayStr, -i);
    const p = getDailyPuzzle(dStr, i === 0 ? 'daily' : 'archive');
    archiveSummaries.push({
      id: p.id,
      dateStr: dStr,
      dayNumber: p.dayNumber,
      tier: p.tier,
      par: p.par,
      title: p.title,
      solved: false,
    });
  }

  return {
    postId: 'local-preview',
    subredditName: 'prismpulse',
    todayStr,
    dayNumber: getDayNumber(todayStr),
    postMode: 'daily',
    activePuzzle,
    archiveSummaries,
    player: {
      username: 'preview_player',
      snoovatarUrl: '',
      streak: 1,
      bestStreak: 1,
      totalSolved: 0,
      parMasters: 0,
      lastSolvedDate: '',
    },
    alreadySolved: null,
    leaderboard: [],
    playerRank: null,
    heatmap: {
      totalSolvers: 0,
      parMasterCount: 0,
      cellCounts: {},
      pieceDist: {},
    },
    communityPuzzles: [],
  };
};

export const fetchInit = async (): Promise<InitPayload> => {
  try {
    const res = await fetch('/api/init');
    if (res.ok) {
      return (await res.json()) as InitPayload;
    }
  } catch {
    // Standalone Vite preview fallback
  }
  return buildLocalFallbackInit();
};

export const fetchPuzzleById = async (puzzleId: string): Promise<PuzzleFetchResult> => {
  try {
    const res = await fetch(`/api/puzzle/${encodeURIComponent(puzzleId)}`);
    if (res.ok) {
      return (await res.json()) as PuzzleFetchResult;
    }
  } catch {
    // Fall through to deterministic local generation
  }

  const todayStr = getUtcDateString();
  const dateStr = puzzleId.startsWith('daily-') ? puzzleId.slice('daily-'.length) : todayStr;
  const puzzle = getDailyPuzzle(dateStr, dateStr === todayStr ? 'daily' : 'archive');
  return {
    puzzle,
    alreadySolved: null,
    leaderboard: [],
    playerRank: null,
    heatmap: { totalSolvers: 0, parMasterCount: 0, cellCounts: {}, pieceDist: {} },
  };
};

export const submitSolve = async (
  req: SubmitSolveRequest,
  localPuzzle: PuzzleDefinition,
  username: string,
  subredditName: string
): Promise<SubmitSolveResponse> => {
  try {
    const res = await fetch('/api/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    });
    if (res.ok) {
      return (await res.json()) as SubmitSolveResponse;
    }
  } catch {
    // Offline/preview fallback
  }

  const sim = simulateBoard(localPuzzle.grid, req.placements);
  const { stars, score } = computeStarsAndScore(
    localPuzzle.par,
    req.placements.length,
    req.elapsedMs,
    req.hintsUsed
  );
  const shareText = buildSpoilerFreeShareText(
    localPuzzle,
    sim,
    req.placements.length,
    req.elapsedMs,
    req.hintsUsed,
    stars,
    1,
    1,
    subredditName
  );
  return {
    ok: true,
    verified: sim.solved,
    stars,
    score,
    isNewBest: true,
    player: {
      username,
      snoovatarUrl: '',
      streak: 1,
      bestStreak: 1,
      totalSolved: 1,
      parMasters: stars === 3 ? 1 : 0,
      lastSolvedDate: req.dateStr,
    },
    leaderboard: [
      {
        username,
        snoovatarUrl: '',
        piecesUsed: req.placements.length,
        elapsedMs: req.elapsedMs,
        stars,
        hintsUsed: req.hintsUsed,
        streak: 1,
        score,
      },
    ],
    playerRank: 1,
    heatmap: {
      totalSolvers: 1,
      parMasterCount: stars === 3 ? 1 : 0,
      cellCounts: Object.fromEntries(req.placements.map((p) => [`${p.row},${p.col}`, 1])),
      pieceDist: { [String(req.placements.length)]: 1 },
    },
    shareText,
  };
};

export const shareResultToComments = async (
  req: ShareCommentRequest
): Promise<ShareCommentResponse> => {
  try {
    const res = await fetch('/api/share-comment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    });
    if (res.ok) {
      return (await res.json()) as ShareCommentResponse;
    }
  } catch {
    // Fallback
  }
  return {
    ok: false,
    message: 'Comment API unavailable in preview — result copied to clipboard!',
  };
};

export const publishForgedPuzzle = async (
  req: ForgePublishRequest
): Promise<ForgePublishResponse> => {
  try {
    const res = await fetch('/api/forge/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    });
    if (res.ok) {
      return (await res.json()) as ForgePublishResponse;
    }
    const errBody = (await res.json().catch(() => ({}))) as { message?: string };
    return { ok: false, message: errBody.message ?? 'Could not publish puzzle.' };
  } catch {
    const check = validateCustomPuzzle(req.grid, req.solution);
    if (!check.ok) return { ok: false, message: check.reason };
    return {
      ok: true,
      puzzleId: `local-${Date.now().toString(36)}`,
      message: 'Verified locally (deploy on Reddit Devvit to publish as a subreddit post)!',
    };
  }
};
