import './index.css';

import { showToast } from '@devvit/web/client';
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  buildSpoilerFreeShareText,
  computeStarsAndScore,
  formatDuration,
  simulateBoard,
} from '../shared/engine.ts';
import { getPracticePuzzle } from '../shared/generator.ts';
import {
  COLOR_TABLE,
  GRID_SIZE,
  type ArchiveSummary,
  type CustomPuzzleSummary,
  type DifficultyTier,
  type HeatmapData,
  type LeaderboardEntry,
  type PieceKind,
  type PlacedPiece,
  type PlayerStats,
  type PuzzleDefinition,
} from '../shared/types.ts';
import { fetchInit, fetchPuzzleById, submitSolve } from './game/apiClient.ts';
import { audio } from './game/audio.ts';
import { ForgeView } from './game/ForgeView.tsx';
import { PrismCanvas, type FeedbackSignal } from './game/PrismCanvas.tsx';
import { VictoryModal } from './game/VictoryModal.tsx';

type ActiveTab = 'play' | 'archive' | 'rank' | 'forge';
type ActiveTool = PieceKind | 'erase';

const TIER_COLORS: Record<DifficultyTier, string> = {
  CHILL: 'bg-sky-400/15 text-sky-200 border-sky-400/40',
  BRIGHT: 'bg-rose-400/15 text-rose-200 border-rose-400/40',
  SPECTRUM: 'bg-purple-400/15 text-purple-200 border-purple-400/40',
  REFRACT: 'bg-emerald-400/15 text-emerald-200 border-emerald-400/40',
  PORTAL: 'bg-amber-400/15 text-amber-200 border-amber-400/40',
  PRISMATIC: 'bg-fuchsia-400/15 text-fuchsia-200 border-fuchsia-400/40',
  MASTER: 'bg-gradient-to-r from-amber-400/25 to-rose-400/25 text-amber-100 border-amber-300/60',
};

const ALL_TIERS: readonly DifficultyTier[] = [
  'CHILL',
  'BRIGHT',
  'SPECTRUM',
  'REFRACT',
  'PORTAL',
  'PRISMATIC',
  'MASTER',
];

export const GameApp = () => {
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ActiveTab>('play');
  const [subredditName, setSubredditName] = useState('prismpulse');
  const [puzzle, setPuzzle] = useState<PuzzleDefinition | null>(null);
  const [archive, setArchive] = useState<ArchiveSummary[]>([]);
  const [communityPuzzles, setCommunityPuzzles] = useState<CustomPuzzleSummary[]>([]);
  const [player, setPlayer] = useState<PlayerStats>({
    username: 'player',
    snoovatarUrl: '',
    streak: 0,
    bestStreak: 0,
    totalSolved: 0,
    parMasters: 0,
    lastSolvedDate: '',
  });
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [playerRank, setPlayerRank] = useState<number | null>(null);
  const [heatmap, setHeatmap] = useState<HeatmapData>({
    totalSolvers: 0,
    parMasterCount: 0,
    cellCounts: {},
    pieceDist: {},
  });

  // Gameplay state
  const [placements, setPlacements] = useState<PlacedPiece[]>([]);
  const [history, setHistory] = useState<PlacedPiece[][]>([]);
  const [tool, setTool] = useState<ActiveTool>('mirror');
  const [hintsUsed, setHintsUsed] = useState(0);
  const [hintPiece, setHintPiece] = useState<PlacedPiece | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [hasSolvedCurrent, setHasSolvedCurrent] = useState(false);
  const [showVictory, setShowVictory] = useState(false);
  const [victoryShareText, setVictoryShareText] = useState('');
  const [victoryStars, setVictoryStars] = useState<1 | 2 | 3>(3);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [showCoach, setShowCoach] = useState(true);
  const [muted, setMuted] = useState(() => audio.isMuted());
  const [reduceMotion, setReduceMotion] = useState(() => {
    try {
      return (
        localStorage.getItem('pp_reduce_motion') === '1' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      );
    } catch {
      return false;
    }
  });
  const [cursor, setCursor] = useState<{ row: number; col: number } | null>(null);
  const [feedback, setFeedback] = useState<FeedbackSignal | null>(null);

  const prevLitCountRef = useRef(0);
  const startTimeRef = useRef(0);
  const submittingRef = useRef(false);
  const practiceCounterRef = useRef(1);

  const triggerFeedback = useCallback(
    (tier: 'small' | 'medium' | 'large', row: number, col: number, colorHex: string) => {
      setFeedback({ id: Date.now() + Math.random(), tier, row, col, colorHex });
    },
    []
  );

  // Initial hydration from Devvit server
  useEffect(() => {
    let mounted = true;
    void fetchInit().then((data) => {
      if (!mounted) return;
      setSubredditName(data.subredditName);
      setPuzzle(data.activePuzzle);
      setArchive(data.archiveSummaries);
      setCommunityPuzzles(data.communityPuzzles);
      setPlayer(data.player);
      setLeaderboard(data.leaderboard);
      setPlayerRank(data.playerRank);
      setHeatmap(data.heatmap);

      if (data.alreadySolved) {
        setPlacements(data.alreadySolved.placements);
        setElapsedMs(data.alreadySolved.elapsedMs);
        setHintsUsed(data.alreadySolved.hintsUsed);
        setVictoryStars(data.alreadySolved.stars);
        setHasSolvedCurrent(true);
        setShowCoach(false);
        const solvedSim = simulateBoard(data.activePuzzle.grid, data.alreadySolved.placements);
        prevLitCountRef.current = solvedSim.litCount;
        setVictoryShareText(
          buildSpoilerFreeShareText(
            data.activePuzzle,
            solvedSim,
            data.alreadySolved.piecesUsed,
            data.alreadySolved.elapsedMs,
            data.alreadySolved.hintsUsed,
            data.alreadySolved.stars,
            data.player.streak,
            data.playerRank,
            data.subredditName
          )
        );
      } else {
        setPlacements([]);
        setHistory([]);
        setElapsedMs(0);
        setHintsUsed(0);
        setHasSolvedCurrent(false);
        startTimeRef.current = Date.now();
        prevLitCountRef.current = simulateBoard(data.activePuzzle.grid, []).litCount;
      }
      setLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Live timer while actively solving
  useEffect(() => {
    if (loading || !puzzle || hasSolvedCurrent || tab !== 'play') return;
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - startTimeRef.current);
    }, 500);
    return () => window.clearInterval(id);
  }, [loading, puzzle, hasSolvedCurrent, tab]);

  const sim = useMemo(() => {
    if (!puzzle) {
      return {
        segments: [],
        targets: [],
        litCount: 0,
        totalTargets: 0,
        solved: false,
        portalsUsed: 0,
        reflections: 0,
        splits: 0,
        impacts: [],
        cellBeamMasks: [],
      };
    }
    return simulateBoard(puzzle.grid, placements);
  }, [puzzle, placements]);

  // Load any puzzle (Archive / Community)
  const loadPuzzleById = useCallback(
    async (puzzleId: string) => {
      setLoading(true);
      try {
        const res = await fetchPuzzleById(puzzleId);
        setPuzzle(res.puzzle);
        setLeaderboard(res.leaderboard);
        setPlayerRank(res.playerRank);
        setHeatmap(res.heatmap);
        setHintPiece(null);
        setShowHeatmap(false);
        setShowVictory(false);
        submittingRef.current = false;

        if (res.alreadySolved) {
          setPlacements(res.alreadySolved.placements);
          setHistory([]);
          setElapsedMs(res.alreadySolved.elapsedMs);
          setHintsUsed(res.alreadySolved.hintsUsed);
          setVictoryStars(res.alreadySolved.stars);
          setHasSolvedCurrent(true);
          const s = simulateBoard(res.puzzle.grid, res.alreadySolved.placements);
          prevLitCountRef.current = s.litCount;
          setVictoryShareText(
            buildSpoilerFreeShareText(
              res.puzzle,
              s,
              res.alreadySolved.piecesUsed,
              res.alreadySolved.elapsedMs,
              res.alreadySolved.hintsUsed,
              res.alreadySolved.stars,
              player.streak,
              res.playerRank,
              subredditName
            )
          );
        } else {
          setPlacements([]);
          setHistory([]);
          setElapsedMs(0);
          setHintsUsed(0);
          setHasSolvedCurrent(false);
          startTimeRef.current = Date.now();
          prevLitCountRef.current = simulateBoard(res.puzzle.grid, []).litCount;
        }
        setTab('play');
      } finally {
        setLoading(false);
      }
    },
    [player.streak, subredditName]
  );

  const launchPractice = useCallback((tier: DifficultyTier) => {
    practiceCounterRef.current += 1;
    const seed = Math.floor(Date.now() / 1000) + practiceCounterRef.current * 97;
    const p = getPracticePuzzle(seed, tier);
    setPuzzle(p);
    setPlacements([]);
    setHistory([]);
    setHintPiece(null);
    setElapsedMs(0);
    setHintsUsed(0);
    setHasSolvedCurrent(false);
    setShowHeatmap(false);
    setShowVictory(false);
    setLeaderboard([]);
    setPlayerRank(null);
    setHeatmap({ totalSolvers: 0, parMasterCount: 0, cellCounts: {}, pieceDist: {} });
    startTimeRef.current = Date.now();
    prevLitCountRef.current = simulateBoard(p.grid, []).litCount;
    submittingRef.current = false;
    setTab('play');
  }, []);

  const handleSolveVerified = useCallback(
    async (
      solvedPuzzle: PuzzleDefinition,
      solvedPlacements: PlacedPiece[],
      solvedElapsed: number,
      solvedHints: number,
      lastRow: number,
      lastCol: number
    ) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setHasSolvedCurrent(true);
      setElapsedMs(solvedElapsed);

      const { stars } = computeStarsAndScore(
        solvedPuzzle.par,
        solvedPlacements.length,
        solvedElapsed,
        solvedHints
      );
      setVictoryStars(stars);
      audio.playSolved(stars === 3);
      triggerFeedback('large', lastRow, lastCol, '#FACC15');

      const res = await submitSolve(
        {
          puzzleId: solvedPuzzle.id,
          mode: solvedPuzzle.mode,
          dateStr: solvedPuzzle.dateStr,
          placements: solvedPlacements,
          elapsedMs: solvedElapsed,
          hintsUsed: solvedHints,
        },
        solvedPuzzle,
        player.username,
        subredditName
      );

      setPlayer(res.player);
      setLeaderboard(res.leaderboard);
      setPlayerRank(res.playerRank);
      setHeatmap(res.heatmap);
      setVictoryStars(res.stars);
      setVictoryShareText(res.shareText);
      setArchive((prev) =>
        prev.map((a) => (a.id === solvedPuzzle.id ? { ...a, solved: true } : a))
      );

      window.setTimeout(() => {
        setShowVictory(true);
      }, 460);
    },
    [player.username, subredditName, triggerFeedback]
  );

  const applyPlacementChange = useCallback(
    (nextPlacements: PlacedPiece[], row: number, col: number) => {
      if (!puzzle) return;
      setHistory((prev) => [...prev.slice(-29), placements]);
      setPlacements(nextPlacements);

      // Clear hint if user placed at hinted tile
      if (hintPiece && hintPiece.row === row && hintPiece.col === col) {
        setHintPiece(null);
      }

      const nextSim = simulateBoard(puzzle.grid, nextPlacements);
      if (nextSim.litCount > prevLitCountRef.current) {
        audio.playTargetLit(nextSim.litCount - 1);
        const litTarget = nextSim.targets.find((t) => t.lit);
        if (litTarget) {
          triggerFeedback('medium', litTarget.row, litTarget.col, COLOR_TABLE[litTarget.required].hex);
        }
      }
      prevLitCountRef.current = nextSim.litCount;

      if (nextSim.solved && !hasSolvedCurrent) {
        const finalMs = Math.max(1000, Date.now() - startTimeRef.current);
        void handleSolveVerified(puzzle, nextPlacements, finalMs, hintsUsed, row, col);
      }
    },
    [puzzle, placements, hintPiece, hasSolvedCurrent, hintsUsed, handleSolveVerified, triggerFeedback]
  );

  const handleCellTap = useCallback(
    (row: number, col: number) => {
      if (!puzzle) return;
      if (showCoach) setShowCoach(false);
      const cell = puzzle.grid[row]?.[col];
      if (!cell || cell.kind !== 'empty') {
        audio.playBlocked();
        return;
      }

      const idx = placements.findIndex((p) => p.row === row && p.col === col);

      if (tool === 'erase') {
        if (idx === -1) return;
        audio.playRemove();
        triggerFeedback('small', row, col, '#94A3B8');
        applyPlacementChange(
          placements.filter((_, i) => i !== idx),
          row,
          col
        );
        return;
      }

      if (idx === -1) {
        audio.playPlace(tool === 'splitter');
        triggerFeedback('small', row, col, tool === 'splitter' ? '#38BDF8' : '#F5C451');
        applyPlacementChange([...placements, { row, col, kind: tool, orientation: 0 }], row, col);
      } else {
        const existing = placements[idx]!;
        if (existing.kind !== tool) {
          audio.playPlace(tool === 'splitter');
          triggerFeedback('small', row, col, tool === 'splitter' ? '#38BDF8' : '#F5C451');
          applyPlacementChange(
            placements.map((p, i) => (i === idx ? { ...p, kind: tool, orientation: 0 } : p)),
            row,
            col
          );
        } else if (existing.orientation === 0) {
          audio.playRotate();
          triggerFeedback('small', row, col, '#F5C451');
          applyPlacementChange(
            placements.map((p, i) => (i === idx ? { ...p, orientation: 1 } : p)),
            row,
            col
          );
        } else {
          // 3rd tap cycles cleanly off the board (zero-friction 1-finger mobile play!)
          audio.playRemove();
          triggerFeedback('small', row, col, '#94A3B8');
          applyPlacementChange(
            placements.filter((_, i) => i !== idx),
            row,
            col
          );
        }
      }
    },
    [puzzle, placements, tool, showCoach, applyPlacementChange, triggerFeedback]
  );

  const handleRightClick = useCallback(
    (row: number, col: number) => {
      if (!puzzle) return;
      const idx = placements.findIndex((p) => p.row === row && p.col === col);
      if (idx === -1) return;
      audio.playRemove();
      triggerFeedback('small', row, col, '#94A3B8');
      applyPlacementChange(
        placements.filter((_, i) => i !== idx),
        row,
        col
      );
    },
    [puzzle, placements, applyPlacementChange, triggerFeedback]
  );

  const handleUndo = useCallback(() => {
    if (history.length === 0 || !puzzle) return;
    const prev = history[history.length - 1]!;
    setHistory((h) => h.slice(0, -1));
    setPlacements(prev);
    prevLitCountRef.current = simulateBoard(puzzle.grid, prev).litCount;
    audio.playRemove();
  }, [history, puzzle]);

  const handleReset = useCallback(() => {
    if (!puzzle || placements.length === 0) return;
    setHistory((h) => [...h.slice(-29), placements]);
    setPlacements([]);
    setHintPiece(null);
    prevLitCountRef.current = simulateBoard(puzzle.grid, []).litCount;
    audio.playRemove();
  }, [puzzle, placements]);

  const handleHint = useCallback(() => {
    if (!puzzle || hasSolvedCurrent) return;
    // Find first optimal piece not yet matched by player
    const missing = puzzle.solution.find((sol) => {
      const existing = placements.find((p) => p.row === sol.row && p.col === sol.col);
      return !existing || existing.kind !== sol.kind || existing.orientation !== sol.orientation;
    });
    if (!missing) {
      showToast('All optimal positions are already placed — try removing extra pieces!');
      return;
    }
    setHintPiece(missing);
    setHintsUsed((h) => h + 1);
    audio.playRotate();
    triggerFeedback('medium', missing.row, missing.col, '#FACC15');
    showToast(
      `Hint: Place a ${missing.kind === 'splitter' ? 'Splitter (⧄)' : 'Mirror (/)'} on the pulsing tile!`
    );
  }, [puzzle, placements, hasSolvedCurrent, triggerFeedback]);

  // Keyboard accessibility (Arrows/WASD + Space/Enter + 1/2/3/Z/R/H)
  useEffect(() => {
    if (tab !== 'play' || showVictory) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === '1') {
        setTool('mirror');
        return;
      }
      if (e.key === '2') {
        setTool('splitter');
        return;
      }
      if (e.key === '3') {
        setTool('erase');
        return;
      }
      if (e.key === 'z' || e.key === 'Z') {
        handleUndo();
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        handleReset();
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        handleHint();
        return;
      }
      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'w' ||
        e.key === 'a' ||
        e.key === 's' ||
        e.key === 'd'
      ) {
        e.preventDefault();
        setCursor((prev) => {
          const cur = prev ?? { row: 3, col: 3 };
          const dr =
            e.key === 'ArrowUp' || e.key === 'w'
              ? -1
              : e.key === 'ArrowDown' || e.key === 's'
                ? 1
                : 0;
          const dc =
            e.key === 'ArrowLeft' || e.key === 'a'
              ? -1
              : e.key === 'ArrowRight' || e.key === 'd'
                ? 1
                : 0;
          return {
            row: (cur.row + dr + GRID_SIZE) % GRID_SIZE,
            col: (cur.col + dc + GRID_SIZE) % GRID_SIZE,
          };
        });
        return;
      }
      if ((e.key === ' ' || e.key === 'Enter') && cursor) {
        e.preventDefault();
        handleCellTap(cursor.row, cursor.col);
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && cursor) {
        e.preventDefault();
        handleRightClick(cursor.row, cursor.col);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab, showVictory, cursor, handleCellTap, handleRightClick, handleUndo, handleReset, handleHint]);

  const openNextArchive = useCallback(() => {
    const nextUnsolved = archive.find((a) => !a.solved && a.id !== puzzle?.id);
    if (nextUnsolved) {
      void loadPuzzleById(nextUnsolved.id);
    } else {
      setTab('archive');
    }
  }, [archive, puzzle?.id, loadPuzzleById]);

  if (loading || !puzzle) {
    return (
      <div className="observatory-bg flex flex-col items-center justify-center h-full gap-3 text-slate-200">
        <div className="w-10 h-10 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
        <p className="text-xs tracking-widest uppercase text-amber-200/80">
          Aligning Observatory Prisms...
        </p>
      </div>
    );
  }

  return (
    <div className="observatory-bg flex flex-col justify-center h-full w-full overflow-hidden text-slate-100">
      <div className="flex flex-col h-full max-h-[840px] w-full max-w-xl mx-auto">
      {/* Compact Top Observatory Header */}
      <header className="shrink-0 px-3 pt-2.5 pb-1.5 flex items-center justify-between gap-2 max-w-2xl w-full mx-auto">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-lg">⚡</span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-sm font-extrabold tracking-tight text-white truncate">
                PRISM PULSE
              </h1>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full border ${TIER_COLORS[puzzle.tier]}`}
              >
                {puzzle.mode === 'custom'
                  ? 'UGC'
                  : puzzle.mode === 'practice'
                    ? 'PRACTICE'
                    : `#${puzzle.dayNumber} · ${puzzle.tier}`}
              </span>
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              &ldquo;{puzzle.title}&rdquo; · {puzzle.subtitle}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {player.streak > 0 && (
            <span
              className="px-2 py-1 rounded-lg bg-orange-500/15 border border-orange-400/35 text-orange-200 text-xs font-bold"
              title="Daily Streak"
            >
              🔥 {player.streak}
            </span>
          )}
          <button
            type="button"
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            onClick={() => {
              const next = !muted;
              setMuted(next);
              audio.setMuted(next);
            }}
            className="w-8 h-8 rounded-lg glass-panel flex items-center justify-center text-xs cursor-pointer hover:border-slate-500"
            title={muted ? 'Sound Off' : 'Sound On'}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button
            type="button"
            aria-label={reduceMotion ? 'Enable full animations' : 'Reduce motion'}
            onClick={() => {
              const next = !reduceMotion;
              setReduceMotion(next);
              try {
                localStorage.setItem('pp_reduce_motion', next ? '1' : '0');
              } catch {
                // ignore
              }
              showToast(next ? 'Reduced motion enabled' : 'Full motion effects enabled');
            }}
            className={`w-8 h-8 rounded-lg glass-panel flex items-center justify-center text-xs cursor-pointer ${
              reduceMotion ? 'border-cyan-400/60 text-cyan-200' : 'text-slate-300'
            }`}
            title="Reduce Motion & Screen Shake"
          >
            {reduceMotion ? '🐢' : '✨'}
          </button>
        </div>
      </header>

      {/* Navigation Pill Bar */}
      <nav className="shrink-0 px-3 pb-2 max-w-2xl w-full mx-auto">
        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl glass-panel text-xs font-bold">
          {(
            [
              ['play', '⚡ Play'],
              ['archive', '📅 Archive'],
              ['rank', `🏆 Rank (${leaderboard.length})`],
              ['forge', '🔮 Forge'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`py-1.5 rounded-lg cursor-pointer transition-all ${
                tab === id
                  ? 'bg-gradient-to-r from-amber-400 to-orange-400 text-slate-950 shadow'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </nav>

      {/* Main Content Area */}
      <main className="flex-1 min-h-0 w-full flex flex-col">
        {tab === 'play' && (
          <div className="flex flex-col flex-1 min-h-0 max-w-2xl w-full mx-auto px-3 pb-3 gap-2">
            {/* Event-Driven HUD Strip */}
            <div className="shrink-0 grid grid-cols-3 gap-2 text-center">
              <div className="glass-panel rounded-xl py-1.5 px-2 flex items-center justify-center gap-1.5">
                <span className="text-[10px] uppercase text-slate-400 font-semibold">Crystals</span>
                <span
                  className={`text-sm font-extrabold ${
                    sim.solved ? 'text-emerald-300' : 'text-cyan-300'
                  }`}
                >
                  {sim.litCount}/{sim.totalTargets}
                </span>
              </div>
              <div className="glass-panel rounded-xl py-1.5 px-2 flex items-center justify-center gap-1.5">
                <span className="text-[10px] uppercase text-slate-400 font-semibold">Pieces</span>
                <span
                  className={`text-sm font-extrabold ${
                    placements.length <= puzzle.par ? 'text-amber-300' : 'text-rose-300'
                  }`}
                >
                  {placements.length} / Par {puzzle.par}
                </span>
              </div>
              <div className="glass-panel rounded-xl py-1.5 px-2 flex items-center justify-center gap-1.5">
                <span className="text-[10px] uppercase text-slate-400 font-semibold">Time</span>
                <span className="text-sm font-extrabold text-slate-100 font-mono">
                  {formatDuration(elapsedMs)}
                </span>
              </div>
            </div>

            {/* 1-Line Auto-Dismiss Onboarding Coach */}
            {showCoach && !hasSolvedCurrent && (
              <div className="shrink-0 text-[11px] text-center text-amber-200/95 bg-amber-400/10 border border-amber-400/25 rounded-lg px-2.5 py-1">
                Tap any dark tile to place a <strong>Mirror</strong> or <strong>Splitter</strong> ·
                Tap again to rotate · Blend colors on multi-pip crystals!
              </div>
            )}

            {/* Central 60fps Optical Canvas */}
            <div className="flex-1 min-h-0 w-full flex items-center justify-center">
              <PrismCanvas
                grid={puzzle.grid}
                placements={placements}
                sim={sim}
                hintPiece={hintPiece}
                heatmap={heatmap}
                showHeatmap={showHeatmap}
                cursor={cursor}
                reduceMotion={reduceMotion}
                feedback={feedback}
                onCellTap={handleCellTap}
                onCellRightClick={handleRightClick}
              />
            </div>

            {/* Tactile Bottom Control Dock */}
            <div className="shrink-0 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-1.5">
                {/* Tool Selector */}
                <div className="flex items-center gap-1 glass-panel rounded-xl p-1 flex-1">
                  <button
                    type="button"
                    onClick={() => setTool('mirror')}
                    className={`flex-1 py-2 px-2 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
                      tool === 'mirror'
                        ? 'bg-amber-400 text-slate-950 shadow'
                        : 'text-slate-300 hover:bg-slate-800/70'
                    }`}
                  >
                    ╱ Mirror
                  </button>
                  <button
                    type="button"
                    onClick={() => setTool('splitter')}
                    className={`flex-1 py-2 px-2 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
                      tool === 'splitter'
                        ? 'bg-cyan-400 text-slate-950 shadow'
                        : 'text-slate-300 hover:bg-slate-800/70'
                    }`}
                  >
                    ⧄ Splitter
                  </button>
                  <button
                    type="button"
                    onClick={() => setTool('erase')}
                    className={`py-2 px-2.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                      tool === 'erase'
                        ? 'bg-rose-500 text-white shadow'
                        : 'text-slate-300 hover:bg-slate-800/70'
                    }`}
                  >
                    ✕
                  </button>
                </div>

                {/* Action Utilities */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleUndo}
                    disabled={history.length === 0}
                    className="py-2 px-2.5 rounded-xl glass-panel text-xs font-bold text-slate-200 disabled:opacity-35 cursor-pointer hover:border-slate-500"
                    title="Undo (Z)"
                  >
                    ↶
                  </button>
                  <button
                    type="button"
                    onClick={handleReset}
                    disabled={placements.length === 0}
                    className="py-2 px-2.5 rounded-xl glass-panel text-xs font-bold text-slate-200 disabled:opacity-35 cursor-pointer hover:border-slate-500"
                    title="Reset Board (R)"
                  >
                    ↺
                  </button>
                  {!hasSolvedCurrent ? (
                    <button
                      type="button"
                      onClick={handleHint}
                      className="py-2 px-3 rounded-xl bg-amber-400/15 border border-amber-400/40 text-amber-200 text-xs font-bold cursor-pointer hover:bg-amber-400/25"
                      title="Show 1 Optimal Piece Hint (H)"
                    >
                      💡 Hint
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowHeatmap((v) => !v)}
                        className={`py-2 px-2.5 rounded-xl text-xs font-bold cursor-pointer border ${
                          showHeatmap
                            ? 'bg-amber-400 text-slate-950 border-amber-300'
                            : 'glass-panel text-amber-200 border-amber-400/40'
                        }`}
                        title="Toggle Subreddit Community Heatmap"
                      >
                        🔥 Heat
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowVictory(true)}
                        className="py-2 px-3 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 text-slate-950 text-xs font-extrabold cursor-pointer"
                      >
                        Share ⭐
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'archive' && (
          <div className="flex-1 overflow-y-auto px-3 pb-4 max-w-2xl w-full mx-auto flex flex-col gap-3">
            <div className="glass-panel rounded-2xl p-3">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-sm font-extrabold text-white">📅 Last 7 Daily Circuits</h2>
                <span className="text-[11px] text-slate-400">New circuit daily 00:00 UTC</span>
              </div>
              <div className="flex flex-col gap-1.5">
                {archive.map((item, idx) => {
                  const isCurrent = item.id === puzzle.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        void loadPuzzleById(item.id);
                      }}
                      className={`flex items-center justify-between p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                        isCurrent
                          ? 'bg-amber-400/15 border-amber-400/60'
                          : 'bg-slate-900/70 border-slate-800 hover:border-cyan-400/50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="text-base">{item.solved ? '✅' : idx === 0 ? '⚡' : '💠'}</span>
                        <div>
                          <div className="text-xs font-bold text-white flex items-center gap-1.5">
                            <span>
                              #{item.dayNumber} · {item.title}
                            </span>
                            {idx === 0 && (
                              <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-400 text-slate-950 font-extrabold">
                                TODAY
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {item.dateStr} · Par {item.par} pieces
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${TIER_COLORS[item.tier]}`}
                      >
                        {item.tier}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Endless Practice Mode */}
            <div className="glass-panel rounded-2xl p-3">
              <h2 className="text-sm font-extrabold text-white mb-1">♾️ Endless Practice Lab</h2>
              <p className="text-xs text-slate-400 mb-2.5">
                Generate fresh verified optical puzzles on demand at any difficulty tier.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {ALL_TIERS.map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => launchPractice(tier)}
                    className={`py-2 px-2 rounded-xl border text-xs font-bold cursor-pointer hover:brightness-125 transition-all ${TIER_COLORS[tier]}`}
                  >
                    {tier} →
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'rank' && (
          <div className="flex-1 overflow-y-auto px-3 pb-4 max-w-2xl w-full mx-auto flex flex-col gap-3">
            {/* Personal Identity & Lifetime Stats */}
            <div className="glass-panel brass-border rounded-2xl p-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {player.snoovatarUrl ? (
                  <img
                    src={player.snoovatarUrl}
                    alt={player.username}
                    className="w-11 h-11 rounded-full bg-slate-800 border border-amber-400/50 object-cover"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-gradient-to-br from-amber-400 to-rose-500 text-slate-950 font-black flex items-center justify-center text-base">
                    {player.username.slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div>
                  <div className="text-sm font-extrabold text-white">u/{player.username}</div>
                  <div className="text-[11px] text-slate-400">
                    {player.parMasters > 0
                      ? `⚡ Par Master × ${player.parMasters}`
                      : 'Solve under Par with 0 hints for Par Master flair!'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 text-center">
                <div>
                  <div className="text-sm font-extrabold text-orange-300">🔥 {player.streak}</div>
                  <div className="text-[10px] text-slate-400">Streak</div>
                </div>
                <div>
                  <div className="text-sm font-extrabold text-cyan-300">{player.totalSolved}</div>
                  <div className="text-[10px] text-slate-400">Solved</div>
                </div>
              </div>
            </div>

            {/* Live Subreddit Leaderboard */}
            <div className="glass-panel rounded-2xl p-3">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-sm font-extrabold text-white">
                  🏆 r/{subredditName} Leaderboard
                </h2>
                <span className="text-[11px] text-slate-400">
                  {heatmap.totalSolvers} solved · {heatmap.parMasterCount} Par Masters
                </span>
              </div>

              {leaderboard.length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">
                  No verified solves on this circuit yet — solve it first to claim #1!
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {leaderboard.map((entry, idx) => {
                    const isMe = entry.username === player.username;
                    const medal =
                      idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
                    return (
                      <div
                        key={entry.username}
                        className={`flex items-center justify-between p-2 rounded-xl border ${
                          isMe
                            ? 'bg-amber-400/15 border-amber-400/50'
                            : 'bg-slate-900/70 border-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-7 text-center text-xs font-extrabold text-amber-300">
                            {medal}
                          </span>
                          {entry.snoovatarUrl ? (
                            <img
                              src={entry.snoovatarUrl}
                              alt={entry.username}
                              className="w-7 h-7 rounded-full bg-slate-800 object-cover"
                            />
                          ) : (
                            <div className="w-7 h-7 rounded-full bg-slate-800 text-cyan-300 text-xs font-bold flex items-center justify-center">
                              {entry.username.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              u/{entry.username}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {'⭐'.repeat(entry.stars)} · {entry.piecesUsed} pcs ·{' '}
                              {formatDuration(entry.elapsedMs)}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-xs font-extrabold text-cyan-300 font-mono">
                            {entry.score}
                          </div>
                          {entry.streak > 0 && (
                            <div className="text-[10px] text-orange-300">🔥 {entry.streak}d</div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'forge' && (
          <ForgeView
            reduceMotion={reduceMotion}
            communityPuzzles={communityPuzzles}
            onPlayCommunityPuzzle={(id) => {
              void loadPuzzleById(id);
            }}
            onPublished={(newSummary) => {
              setCommunityPuzzles((prev) => [newSummary, ...prev]);
            }}
          />
        )}
      </main>

      {/* Victory Modal */}
      {showVictory && (
        <VictoryModal
          puzzle={puzzle}
          piecesUsed={placements.length}
          elapsedMs={elapsedMs}
          hintsUsed={hintsUsed}
          stars={victoryStars}
          streak={player.streak}
          rank={playerRank}
          subredditName={subredditName}
          heatmap={heatmap}
          shareText={victoryShareText}
          onClose={() => setShowVictory(false)}
          onToggleHeatmap={() => setShowHeatmap(true)}
          onNextArchive={openNextArchive}
        />
      )}
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GameApp />
  </StrictMode>
);
