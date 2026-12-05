import { useMemo, useState } from 'react';
import { showToast } from '@devvit/web/client';
import { simulateBoard, validateCustomPuzzle } from '../../shared/engine.ts';
import {
  COLOR_TABLE,
  GRID_SIZE,
  type ColorMask,
  type CustomPuzzleSummary,
  type Dir,
  type FixedCell,
  type PieceKind,
  type PlacedPiece,
  type PrimaryColor,
} from '../../shared/types.ts';
import { publishForgedPuzzle } from './apiClient.ts';
import { audio } from './audio.ts';
import { PrismCanvas, type FeedbackSignal } from './PrismCanvas.tsx';

type Brush = 'wall' | 'emitter' | 'target' | 'portal' | 'erase';

const blankGrid = (): FixedCell[][] =>
  Array.from({ length: GRID_SIZE }, () =>
    Array.from({ length: GRID_SIZE }, (): FixedCell => ({ kind: 'empty' }))
  );

const starterForgeGrid = (): FixedCell[][] => {
  const g = blankGrid();
  g[1]![0] = { kind: 'emitter', dir: 1, color: 1 };
  g[0]![5] = { kind: 'emitter', dir: 2, color: 2 };
  g[3]![3] = { kind: 'target', color: 3 };
  g[5]![5] = { kind: 'target', color: 2 };
  g[2]![2] = { kind: 'wall' };
  return g;
};

type ForgeViewProps = {
  reduceMotion: boolean;
  communityPuzzles: CustomPuzzleSummary[];
  onPlayCommunityPuzzle: (puzzleId: string) => void;
  onPublished: (newSummary: CustomPuzzleSummary) => void;
};

export const ForgeView = ({
  reduceMotion,
  communityPuzzles,
  onPlayCommunityPuzzle,
  onPublished,
}: ForgeViewProps) => {
  const [phase, setPhase] = useState<'design' | 'test'>('design');
  const [grid, setGrid] = useState<FixedCell[][]>(() => starterForgeGrid());
  const [brush, setBrush] = useState<Brush>('target');
  const [emitterColor, setEmitterColor] = useState<PrimaryColor>(1);
  const [targetColor, setTargetColor] = useState<ColorMask>(3);
  const [testTool, setTestTool] = useState<PieceKind>('mirror');
  const [solution, setSolution] = useState<PlacedPiece[]>([]);
  const [title, setTitle] = useState('Prism Gauntlet');
  const [publishing, setPublishing] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackSignal | null>(null);

  const sim = useMemo(() => simulateBoard(grid, phase === 'test' ? solution : []), [
    grid,
    solution,
    phase,
  ]);

  const validation = useMemo(() => validateCustomPuzzle(grid, solution), [grid, solution]);

  const emitJuice = (tier: 'small' | 'medium' | 'large', row: number, col: number, hex: string) => {
    setFeedback({ id: Date.now() + Math.random(), tier, row, col, colorHex: hex });
  };

  const handleCellTap = (row: number, col: number) => {
    if (phase === 'design') {
      setSolution([]);
      setGrid((prev) => {
        const next = prev.map((r) => r.map((c) => ({ ...c })));
        const current = next[row]?.[col] ?? { kind: 'empty' };

        if (brush === 'erase') {
          next[row]![col] = { kind: 'empty' };
          audio.playRemove();
          return next;
        }

        if (brush === 'wall') {
          next[row]![col] = current.kind === 'wall' ? { kind: 'empty' } : { kind: 'wall' };
          audio.playPlace(false);
          emitJuice('small', row, col, '#94A3B8');
          return next;
        }

        if (brush === 'emitter') {
          if (current.kind === 'emitter') {
            const nextDir = ((current.dir + 1) % 4) as Dir;
            next[row]![col] = { kind: 'emitter', dir: nextDir, color: emitterColor };
            audio.playRotate();
          } else {
            next[row]![col] = { kind: 'emitter', dir: 1, color: emitterColor };
            audio.playPlace(false);
          }
          emitJuice('small', row, col, COLOR_TABLE[emitterColor].hex);
          return next;
        }

        if (brush === 'target') {
          if (current.kind === 'target' && current.color === targetColor) {
            next[row]![col] = { kind: 'empty' };
            audio.playRemove();
          } else {
            next[row]![col] = { kind: 'target', color: targetColor };
            audio.playPlace(true);
            emitJuice('small', row, col, COLOR_TABLE[targetColor].hex);
          }
          return next;
        }

        if (brush === 'portal') {
          if (current.kind === 'portal') {
            next[row]![col] = { kind: 'empty' };
            audio.playRemove();
            return next;
          }
          // Keep at most 2 portals of pair 0 (oldest removed if placing 3rd)
          const existingPortals: Array<{ r: number; c: number }> = [];
          for (let r = 0; r < GRID_SIZE; r++) {
            for (let c = 0; c < GRID_SIZE; c++) {
              if (next[r]?.[c]?.kind === 'portal') existingPortals.push({ r, c });
            }
          }
          if (existingPortals.length >= 2 && existingPortals[0]) {
            next[existingPortals[0].r]![existingPortals[0].c] = { kind: 'empty' };
          }
          next[row]![col] = { kind: 'portal', pairId: 0 };
          audio.playPlace(true);
          emitJuice('small', row, col, '#F5C451');
          return next;
        }

        return next;
      });
      return;
    }

    // Test-solve phase: place / rotate / remove mirrors & splitters
    const base = grid[row]?.[col];
    if (!base || base.kind !== 'empty') {
      audio.playBlocked();
      return;
    }

    setSolution((prev) => {
      const idx = prev.findIndex((p) => p.row === row && p.col === col);
      let next: PlacedPiece[];
      if (idx === -1) {
        next = [...prev, { row, col, kind: testTool, orientation: 0 }];
        audio.playPlace(testTool === 'splitter');
        emitJuice('small', row, col, testTool === 'splitter' ? '#38BDF8' : '#F5C451');
      } else {
        const existing = prev[idx]!;
        if (existing.kind !== testTool) {
          next = prev.map((p, i) => (i === idx ? { ...p, kind: testTool, orientation: 0 } : p));
          audio.playPlace(testTool === 'splitter');
        } else if (existing.orientation === 0) {
          next = prev.map((p, i) => (i === idx ? { ...p, orientation: 1 } : p));
          audio.playRotate();
        } else {
          next = prev.filter((_, i) => i !== idx);
          audio.playRemove();
        }
      }
      const nextSim = simulateBoard(grid, next);
      if (nextSim.solved) {
        audio.playSolved(true);
        emitJuice('large', row, col, '#FACC15');
      }
      return next;
    });
  };

  const handleRightClick = (row: number, col: number) => {
    if (phase === 'design') {
      setGrid((prev) => {
        const next = prev.map((r) => r.map((c) => ({ ...c })));
        next[row]![col] = { kind: 'empty' };
        return next;
      });
      audio.playRemove();
    } else {
      setSolution((prev) => prev.filter((p) => !(p.row === row && p.col === col)));
      audio.playRemove();
    }
  };

  const handlePublish = async () => {
    if (!validation.ok || publishing) return;
    setPublishing(true);
    try {
      const res = await publishForgedPuzzle({
        title,
        grid,
        solution,
      });
      showToast(res.message);
      if (res.ok && res.puzzleId) {
        onPublished({
          id: res.puzzleId,
          title: title.trim() || 'Untitled Prism',
          author: 'you',
          par: validation.par,
          solvers: 0,
          ...(res.postUrl ? { postUrl: res.postUrl } : {}),
        });
      }
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div className="flex flex-col gap-2.5 w-full max-w-2xl mx-auto h-full overflow-y-auto px-2 pb-4">
      {/* Phase switcher */}
      <div className="flex items-center justify-between gap-2 glass-panel rounded-xl px-3 py-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              phase === 'design'
                ? 'bg-amber-400 text-slate-950'
                : 'bg-slate-800/80 text-slate-300 hover:text-white'
            }`}
            onClick={() => setPhase('design')}
          >
            1. Design Board
          </button>
          <button
            type="button"
            className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
              phase === 'test'
                ? 'bg-cyan-400 text-slate-950'
                : 'bg-slate-800/80 text-slate-300 hover:text-white'
            }`}
            onClick={() => setPhase('test')}
          >
            2. Test-Solve ({sim.litCount}/{sim.totalTargets})
          </button>
        </div>
        <button
          type="button"
          className="text-xs text-slate-400 hover:text-white cursor-pointer px-2 py-1"
          onClick={() => {
            setGrid(blankGrid());
            setSolution([]);
            setPhase('design');
          }}
        >
          Clear
        </button>
      </div>

      {/* Live Forge Canvas */}
      <div className="w-full max-w-[360px] aspect-square mx-auto">
        <PrismCanvas
          grid={grid}
          placements={phase === 'test' ? solution : []}
          sim={sim}
          hintPiece={null}
          heatmap={null}
          showHeatmap={false}
          cursor={null}
          reduceMotion={reduceMotion}
          feedback={feedback}
          onCellTap={handleCellTap}
          onCellRightClick={handleRightClick}
        />
      </div>

      {/* Brush or Test Toolbar */}
      {phase === 'design' ? (
        <div className="glass-panel rounded-xl p-2.5 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {(
              [
                ['emitter', '🔆 Emitter (tap rotates)'],
                ['target', '🎯 Target'],
                ['wall', '⬛ Wall'],
                ['portal', '🌀 Portal Pair'],
                ['erase', '✕ Erase'],
              ] as const
            ).map(([b, label]) => (
              <button
                key={b}
                type="button"
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  brush === b
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
                onClick={() => setBrush(b)}
              >
                {label}
              </button>
            ))}
          </div>

          {brush === 'emitter' && (
            <div className="flex items-center justify-center gap-2 text-xs">
              <span className="text-slate-400">Beam Color:</span>
              {([1, 2, 4] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`px-2.5 py-1 rounded-md font-bold cursor-pointer border ${
                    emitterColor === c ? 'border-white scale-105' : 'border-transparent opacity-70'
                  }`}
                  style={{ backgroundColor: COLOR_TABLE[c].hex, color: '#090E1C' }}
                  onClick={() => setEmitterColor(c)}
                >
                  {COLOR_TABLE[c].symbol} {COLOR_TABLE[c].name}
                </button>
              ))}
            </div>
          )}

          {brush === 'target' && (
            <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs">
              <span className="text-slate-400">Crystal:</span>
              {([1, 2, 4, 3, 5, 6, 7] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`px-2 py-1 rounded-md font-bold cursor-pointer border ${
                    targetColor === c ? 'border-white scale-105' : 'border-transparent opacity-70'
                  }`}
                  style={{ backgroundColor: COLOR_TABLE[c].hex, color: '#090E1C' }}
                  onClick={() => setTargetColor(c)}
                >
                  {COLOR_TABLE[c].symbol} {COLOR_TABLE[c].name}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="glass-panel rounded-xl p-2.5 flex flex-col gap-2">
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                testTool === 'mirror'
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-800 text-slate-300'
              }`}
              onClick={() => setTestTool('mirror')}
            >
              Mirror (/)
            </button>
            <button
              type="button"
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                testTool === 'splitter'
                  ? 'bg-cyan-400 text-slate-950'
                  : 'bg-slate-800 text-slate-300'
              }`}
              onClick={() => setTestTool('splitter')}
            >
              Splitter (⧄)
            </button>
            <button
              type="button"
              className="px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
              onClick={() => setSolution([])}
            >
              Reset Pieces
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-2">
            <input
              type="text"
              maxLength={42}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Name your optical puzzle..."
              className="w-full sm:flex-1 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-400"
            />
            <button
              type="button"
              disabled={!validation.ok || publishing}
              onClick={() => {
                void handlePublish();
              }}
              className={`w-full sm:w-auto px-4 py-2 rounded-lg text-xs font-extrabold transition-all ${
                validation.ok && !publishing
                  ? 'bg-gradient-to-r from-emerald-400 to-cyan-400 text-slate-950 cursor-pointer hover:brightness-110'
                  : 'bg-slate-800 text-slate-500 cursor-not-allowed'
              }`}
            >
              {publishing
                ? 'Publishing...'
                : validation.ok
                  ? `🚀 Publish as Reddit Post (Par ${validation.par})`
                  : 'Solve to Unlock Publish'}
            </button>
          </div>
          {!validation.ok && (
            <p className="text-[11px] text-amber-300/90 text-center">{validation.reason}</p>
          )}
        </div>
      )}

      {/* Community Forged Puzzles Gallery */}
      <div className="glass-panel rounded-xl p-3">
        <div className="text-xs font-bold text-slate-200 mb-2 flex items-center justify-between">
          <span>🔮 Community-Forged Puzzles</span>
          <span className="text-slate-400 font-normal">{communityPuzzles.length} live</span>
        </div>
        {communityPuzzles.length === 0 ? (
          <p className="text-xs text-slate-400">
            Be the first Redditor to forge and publish a custom optical challenge for this subreddit!
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {communityPuzzles.map((cp) => (
              <button
                key={cp.id}
                type="button"
                onClick={() => onPlayCommunityPuzzle(cp.id)}
                className="flex items-center justify-between p-2.5 rounded-lg bg-slate-900/80 border border-slate-700/70 hover:border-cyan-400/60 text-left cursor-pointer transition-colors"
              >
                <div>
                  <div className="text-xs font-bold text-white">{cp.title}</div>
                  <div className="text-[11px] text-slate-400">
                    by u/{cp.author} · Par {cp.par}
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-cyan-300">
                  {cp.solvers} solved →
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
