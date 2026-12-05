import './index.css';

import { context, requestExpandedMode } from '@devvit/web/client';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { getDailyPuzzle, getUtcDateString } from '../shared/generator.ts';
import type { InitPayload } from '../shared/types.ts';
import { fetchInit } from './game/apiClient.ts';

const PrismHeroCanvas = () => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = 320;
    const h = 152;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = w * dpr;
    canvas.height = h * dpr;

    let raf = 0;
    const start = performance.now();

    const render = (now: number) => {
      const t = (now - start) / 1000;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      // Subtle background observatory grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      for (let x = 20; x < w; x += 28) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 16; y < h; y += 28) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      const px = 148;
      const py = 76;

      // Incoming white-gold beam from left emitter
      const drawBeam = (
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        color: string,
        glow: string
      ) => {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = glow;
        ctx.lineWidth = 12;
        ctx.globalAlpha = 0.28 + 0.07 * Math.sin(t * 4);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = color;
        ctx.lineWidth = 4;
        ctx.globalAlpha = 0.92;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.6;
        ctx.globalAlpha = 0.95;
        ctx.stroke();

        // Streaming photon dot
        const prog = (t * 1.1) % 1;
        ctx.beginPath();
        ctx.arc(x1 + (x2 - x1) * prog, y1 + (y2 - y1) * prog, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.restore();
      };

      drawBeam(22, py, px - 6, py, '#FACC15', 'rgba(250, 204, 21, 0.8)');

      // Refracted spectral fan exiting right into three glowing crystal targets
      const fan: Array<{ y: number; hex: string; glow: string; sym: string }> = [
        { y: 28, hex: '#FF4D6D', glow: 'rgba(255, 77, 109, 0.8)', sym: '▲' },
        { y: 76, hex: '#C084FC', glow: 'rgba(192, 132, 252, 0.85)', sym: '★' },
        { y: 124, hex: '#22D3EE', glow: 'rgba(34, 211, 238, 0.8)', sym: '●' },
      ];

      fan.forEach((ray, i) => {
        const wobble = Math.sin(t * 2.2 + i * 1.4) * 3;
        drawBeam(px + 8, py, 286, ray.y + wobble, ray.hex, ray.glow);

        // Glowing target crystal
        ctx.save();
        ctx.translate(286, ray.y + wobble);
        ctx.beginPath();
        ctx.moveTo(0, -13);
        ctx.lineTo(13, 0);
        ctx.lineTo(0, 13);
        ctx.lineTo(-13, 0);
        ctx.closePath();
        ctx.fillStyle = ray.hex;
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.font = '700 10px Inter, sans-serif';
        ctx.fillStyle = '#090E1C';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ray.sym, 0, 0.5);
        ctx.restore();
      });

      // Left brass emitter
      ctx.save();
      ctx.translate(22, py);
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#1E293B';
      ctx.fill();
      ctx.strokeStyle = '#F5C451';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#FACC15';
      ctx.fill();
      ctx.restore();

      // Center floating refractive glass prism
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.sin(t * 1.1) * 0.14);
      ctx.beginPath();
      ctx.moveTo(0, -30);
      ctx.lineTo(28, 22);
      ctx.lineTo(-28, 22);
      ctx.closePath();
      const pg = ctx.createLinearGradient(-24, -24, 24, 24);
      pg.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
      pg.addColorStop(0.5, 'rgba(56, 189, 248, 0.22)');
      pg.addColorStop(1, 'rgba(192, 132, 252, 0.32)');
      ctx.fillStyle = pg;
      ctx.fill();
      ctx.strokeStyle = '#F5C451';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Inner specular gleam
      ctx.beginPath();
      ctx.moveTo(-4, -18);
      ctx.lineTo(14, 14);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();

      ctx.restore();
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <canvas
      ref={ref}
      className="w-[300px] sm:w-[320px] h-[142px] sm:h-[152px] rounded-xl border border-amber-300/20 bg-slate-950/60"
    />
  );
};

const safeContextUsername = (): string => {
  try {
    return context?.username ?? 'player';
  } catch {
    return 'player';
  }
};

export const Splash = () => {
  const [init, setInit] = useState<InitPayload | null>(null);
  const fallbackPuzzle = getDailyPuzzle(getUtcDateString(), 'daily');

  useEffect(() => {
    let active = true;
    void fetchInit().then((data) => {
      if (active) setInit(data);
    });
    return () => {
      active = false;
    };
  }, []);

  const puzzle = init?.activePuzzle ?? fallbackPuzzle;
  const solvers = init?.heatmap.totalSolvers ?? 0;
  const streak = init?.player.streak ?? 0;
  const solved = init?.alreadySolved;
  const username = init?.player.username ?? safeContextUsername();

  return (
    <div className="observatory-bg flex flex-col items-center justify-between min-h-full w-full px-4 py-4 text-slate-100">
      {/* Top badge bar */}
      <div className="flex items-center justify-between w-full max-w-md text-xs">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-400/15 border border-amber-400/35 text-amber-200 font-semibold tracking-wide">
          ⚡ {puzzle.mode === 'custom' ? 'COMMUNITY UGC' : `DAILY #${puzzle.dayNumber}`} ·{' '}
          {puzzle.tier}
        </span>
        <span className="inline-flex items-center gap-1.5 text-slate-300 font-medium">
          {streak > 0 ? `🔥 ${streak}d streak` : `u/${username}`}
        </span>
      </div>

      {/* Hero Prism Visual + Title */}
      <div className="flex flex-col items-center gap-2.5 my-2">
        <PrismHeroCanvas />
        <div className="text-center">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight bg-gradient-to-r from-amber-200 via-white to-cyan-300 bg-clip-text text-transparent">
            PRISM PULSE
          </h1>
          <p className="text-sm text-amber-200/90 font-medium mt-0.5">
            &ldquo;{puzzle.title}&rdquo; · Par {puzzle.par} Pieces
          </p>
          <p className="text-xs text-slate-400 mt-0.5 max-w-xs mx-auto">
            Bounce, split &amp; blend laser beams to ignite every crystal. New verified circuit daily.
          </p>
        </div>
      </div>

      {/* Live Stats Strip + Primary CTA */}
      <div className="flex flex-col items-center gap-2.5 w-full max-w-sm">
        <div className="grid grid-cols-3 gap-2 w-full text-center">
          <div className="glass-panel rounded-xl py-1.5 px-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Par</div>
            <div className="text-sm font-bold text-amber-300">{puzzle.par} pcs</div>
          </div>
          <div className="glass-panel rounded-xl py-1.5 px-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Solvers</div>
            <div className="text-sm font-bold text-cyan-300">{solvers}</div>
          </div>
          <div className="glass-panel rounded-xl py-1.5 px-2">
            <div className="text-[10px] uppercase tracking-wider text-slate-400">Status</div>
            <div className="text-sm font-bold text-emerald-300">
              {solved ? `${'⭐'.repeat(solved.stars)}` : 'Unsolved'}
            </div>
          </div>
        </div>

        <button
          type="button"
          className="cta-glow w-full py-3 px-6 rounded-full bg-gradient-to-r from-amber-400 via-orange-400 to-rose-500 text-slate-950 font-extrabold text-sm tracking-wide cursor-pointer transition-transform active:scale-95 hover:brightness-110"
          onClick={(e) => {
            try {
              void requestExpandedMode(e.nativeEvent, 'game');
            } catch {
              // Standalone preview outside Reddit iframe
            }
          }}
        >
          {solved ? 'VIEW SOLUTION & ARCHIVE →' : "PLAY TODAY'S PUZZLE →"}
        </button>

        <div className="text-[11px] text-slate-400 flex items-center gap-3">
          <span>🎯 Daily Par &amp; Streaks</span>
          <span>·</span>
          <span>🔥 Subreddit Heatmap</span>
          <span>·</span>
          <span>🔮 Forge UGC</span>
        </div>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
