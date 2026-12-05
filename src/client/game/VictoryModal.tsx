import { useState } from 'react';
import { showShareSheet, showToast } from '@devvit/web/client';
import { formatDuration } from '../../shared/engine.ts';
import type { HeatmapData, PuzzleDefinition } from '../../shared/types.ts';
import { shareResultToComments } from './apiClient.ts';

type VictoryModalProps = {
  puzzle: PuzzleDefinition;
  piecesUsed: number;
  elapsedMs: number;
  hintsUsed: number;
  stars: 1 | 2 | 3;
  streak: number;
  rank: number | null;
  subredditName: string;
  heatmap: HeatmapData;
  shareText: string;
  onClose: () => void;
  onToggleHeatmap: () => void;
  onNextArchive: () => void;
};

export const VictoryModal = ({
  puzzle,
  piecesUsed,
  elapsedMs,
  hintsUsed,
  stars,
  streak,
  rank,
  subredditName,
  heatmap,
  shareText,
  onClose,
  onToggleHeatmap,
  onNextArchive,
}: VictoryModalProps) => {
  const [commenting, setCommenting] = useState(false);
  const [commented, setCommented] = useState(false);

  const badgeTitle =
    piecesUsed < puzzle.par && hintsUsed === 0
      ? 'UNDER PAR GENIUS'
      : stars === 3
        ? 'PAR MASTER'
        : stars === 2
          ? 'SHARP OPTICS'
          : 'CIRCUIT LIT';

  const copyFallback = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      showToast('Spoiler-free result copied to clipboard!');
    } catch {
      showToast('Result ready to share!');
    }
  };

  const handleCommentShare = async () => {
    if (commenting || commented) return;
    setCommenting(true);
    try {
      const res = await shareResultToComments({
        puzzleId: puzzle.id,
        text: shareText,
      });
      if (res.ok) {
        setCommented(true);
        showToast(res.message);
      } else {
        await copyFallback();
      }
    } finally {
      setCommenting(false);
    }
  };

  const handleNativeShare = async () => {
    try {
      await showShareSheet({
        title: `Prism Pulse #${puzzle.dayNumber} — ${badgeTitle}`,
        text: shareText,
      });
    } catch {
      await copyFallback();
    }
  };

  // Piece-count histogram bars for subreddit comparison
  const distEntries = Object.entries(heatmap.pieceDist)
    .map(([k, v]) => ({ pieces: Number(k), count: v }))
    .filter((x) => Number.isFinite(x.pieces))
    .sort((a, b) => a.pieces - b.pieces)
    .slice(0, 6);
  const maxBar = Math.max(1, ...distEntries.map((d) => d.count));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Puzzle Solved"
    >
      <div className="glass-panel brass-border rounded-2xl w-full max-w-md p-4 flex flex-col gap-3 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
              {badgeTitle}
            </div>
            <h2 className="text-xl font-extrabold text-white">
              {puzzle.mode === 'custom'
                ? puzzle.title
                : `Prism Pulse #${puzzle.dayNumber} Cleared!`}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white text-sm px-2 py-1 rounded-lg bg-slate-800/70 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Stars */}
        <div className="flex items-center justify-center gap-2 py-1 text-3xl">
          {[1, 2, 3].map((n) => (
            <span
              key={n}
              className={n <= stars ? 'drop-shadow-[0_0_10px_rgba(250,204,21,0.75)]' : 'opacity-25'}
            >
              ⭐
            </span>
          ))}
        </div>

        {/* Core Stats */}
        <div className="grid grid-cols-4 gap-1.5 text-center">
          <div className="bg-slate-900/80 rounded-xl p-2 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase">Pieces</div>
            <div className="text-sm font-extrabold text-amber-300">
              {piecesUsed}/{puzzle.par}
            </div>
          </div>
          <div className="bg-slate-900/80 rounded-xl p-2 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase">Time</div>
            <div className="text-sm font-extrabold text-cyan-300">{formatDuration(elapsedMs)}</div>
          </div>
          <div className="bg-slate-900/80 rounded-xl p-2 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase">Streak</div>
            <div className="text-sm font-extrabold text-orange-300">🔥 {streak}d</div>
          </div>
          <div className="bg-slate-900/80 rounded-xl p-2 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase">Rank</div>
            <div className="text-sm font-extrabold text-emerald-300">
              {rank !== null ? `#${rank}` : '—'}
            </div>
          </div>
        </div>

        {/* Live Subreddit Piece Distribution */}
        {distEntries.length > 0 && (
          <div className="bg-slate-900/70 rounded-xl p-2.5 border border-slate-800">
            <div className="flex items-center justify-between text-[11px] text-slate-300 mb-1.5">
              <span className="font-semibold">r/{subredditName} Piece Distribution</span>
              <span className="text-slate-400">{heatmap.totalSolvers} solved</span>
            </div>
            <div className="flex flex-col gap-1">
              {distEntries.map((d) => {
                const isMine = d.pieces === piecesUsed;
                const widthPct = Math.max(10, Math.round((d.count / maxBar) * 100));
                return (
                  <div key={d.pieces} className="flex items-center gap-2 text-[11px]">
                    <span className="w-11 text-right text-slate-400 font-mono">
                      {d.pieces} pcs
                    </span>
                    <div className="flex-1 bg-slate-800/90 rounded-full h-3.5 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          isMine
                            ? 'bg-gradient-to-r from-amber-400 to-rose-400'
                            : 'bg-cyan-500/60'
                        }`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <span className="w-7 text-slate-300 font-semibold">{d.count}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Spoiler-free Emoji Preview */}
        <pre className="bg-slate-950/90 rounded-xl p-2.5 text-[11px] leading-snug text-slate-200 font-mono overflow-x-auto border border-slate-800 whitespace-pre-wrap">
          {shareText}
        </pre>

        {/* Action Buttons */}
        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={commenting}
            onClick={() => {
              void handleCommentShare();
            }}
            className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-amber-400 via-orange-400 to-rose-500 text-slate-950 font-extrabold text-xs tracking-wide cursor-pointer hover:brightness-110 transition-all"
          >
            {commented
              ? '✅ Posted to Reddit Comments!'
              : commenting
                ? 'Posting to Comments...'
                : '💬 Post Spoiler-Free Result to Comments'}
          </button>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                void handleNativeShare();
              }}
              className="py-2 px-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white cursor-pointer"
            >
              📤 Share
            </button>
            <button
              type="button"
              onClick={() => {
                onToggleHeatmap();
                onClose();
              }}
              className="py-2 px-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-amber-300 cursor-pointer"
            >
              🔥 Heatmap
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onNextArchive();
              }}
              className="py-2 px-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-xs font-bold text-cyan-200 cursor-pointer"
            >
              Next →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
