import { useEffect, useRef } from 'react';
import {
  COLOR_TABLE,
  GRID_SIZE,
  type Dir,
  type FixedCell,
  type HeatmapData,
  type PlacedPiece,
  type SimulationResult,
} from '../../shared/types.ts';

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
};

type CellPop = {
  row: number;
  col: number;
  t: number; // 0..1
};

type RingWave = {
  row: number;
  col: number;
  t: number;
  color: string;
};

export type FeedbackSignal = {
  id: number;
  tier: 'small' | 'medium' | 'large';
  row: number;
  col: number;
  colorHex: string;
};

type PrismCanvasProps = {
  grid: FixedCell[][];
  placements: readonly PlacedPiece[];
  sim: SimulationResult;
  hintPiece: PlacedPiece | null;
  heatmap: HeatmapData | null;
  showHeatmap: boolean;
  cursor: { row: number; col: number } | null;
  reduceMotion: boolean;
  feedback: FeedbackSignal | null;
  onCellTap: (row: number, col: number) => void;
  onCellRightClick: (row: number, col: number) => void;
};

const easeOutBack = (x: number): number => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

const drawSymbol = (
  ctx: CanvasRenderingContext2D,
  symbol: string,
  cx: number,
  cy: number,
  fontSize: number,
  fill: string
) => {
  ctx.save();
  ctx.font = `700 ${Math.round(fontSize)}px Inter, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = fill;
  ctx.fillText(symbol, cx, cy + 0.5);
  ctx.restore();
};

const drawRoundedRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
};

const dirToAngle = (dir: Dir): number => {
  if (dir === 0) return -Math.PI / 2;
  if (dir === 1) return 0;
  if (dir === 2) return Math.PI / 2;
  return Math.PI;
};

export const PrismCanvas = ({
  grid,
  placements,
  sim,
  hintPiece,
  heatmap,
  showHeatmap,
  cursor,
  reduceMotion,
  feedback,
  onCellTap,
  onCellRightClick,
}: PrismCanvasProps) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Live animation state kept in refs for silky 60fps with zero React re-renders
  const stateRef = useRef({
    grid,
    placements,
    sim,
    hintPiece,
    heatmap,
    showHeatmap,
    cursor,
    reduceMotion,
  });

  useEffect(() => {
    stateRef.current = {
      grid,
      placements,
      sim,
      hintPiece,
      heatmap,
      showHeatmap,
      cursor,
      reduceMotion,
    };
  }, [grid, placements, sim, hintPiece, heatmap, showHeatmap, cursor, reduceMotion]);

  const juiceRef = useRef({
    trauma: 0,
    shakePhase: 0,
    hitStopLeft: 0,
    hitStopId: 0,
    particles: [] as Particle[],
    pops: new Map<string, CellPop>(),
    waves: [] as RingWave[],
    hoverCell: null as { row: number; col: number } | null,
    lastFeedbackId: 0,
    sizePx: 420,
    padPx: 14,
  });

  // React to discrete game-feel feedback events (small / medium / large tiers)
  useEffect(() => {
    if (!feedback || feedback.id === juiceRef.current.lastFeedbackId) return;
    juiceRef.current.lastFeedbackId = feedback.id;
    const j = juiceRef.current;

    const cellPx = (j.sizePx - j.padPx * 2) / GRID_SIZE;
    const cx = j.padPx + (feedback.col + 0.5) * cellPx;
    const cy = j.padPx + (feedback.row + 0.5) * cellPx;

    j.pops.set(`${feedback.row},${feedback.col}`, {
      row: feedback.row,
      col: feedback.col,
      t: 0,
    });

    if (feedback.tier === 'small') {
      j.trauma = Math.min(1, j.trauma + 0.12);
      spawnParticles(j.particles, cx, cy, 4, feedback.colorHex, 95);
    } else if (feedback.tier === 'medium') {
      j.trauma = Math.min(1, j.trauma + 0.34);
      j.waves.push({ row: feedback.row, col: feedback.col, t: 0, color: feedback.colorHex });
      spawnParticles(j.particles, cx, cy, 12, feedback.colorHex, 145);
    } else {
      // Large tier (circuit solved!): trauma + 90ms real-time hit-stop + celebratory spectral burst
      j.trauma = Math.min(1, j.trauma + 0.72);
      j.hitStopId += 1;
      j.hitStopLeft = stateRef.current.reduceMotion ? 0 : 0.09;
      j.waves.push({ row: feedback.row, col: feedback.col, t: 0, color: '#FACC15' });
      const palette = ['#FF4D6D', '#22D3EE', '#C084FC', '#FACC15', '#34D399'];
      for (const hex of palette) {
        spawnParticles(j.particles, cx, cy, 7, hex, 210);
      }
    }
  }, [feedback]);

  // Resize observer keeps canvas razor-sharp on any mobile or desktop viewport
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const syncSize = () => {
      const rect = container.getBoundingClientRect();
      const side = Math.max(240, Math.floor(Math.min(rect.width, rect.height)));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(side * dpr);
      canvas.height = Math.round(side * dpr);
      canvas.style.width = `${side}px`;
      canvas.style.height = `${side}px`;
      juiceRef.current.sizePx = side;
      juiceRef.current.padPx = Math.max(10, Math.round(side * 0.032));
    };

    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(container);
    return () => ro.disconnect();
  }, []);

  // Main 60fps render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;

    const frame = (now: number) => {
      const realDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const j = juiceRef.current;
      const st = stateRef.current;

      // Hit-stop slows simulation effects (particles/waves), while camera shake decays in REAL time
      let simScale = 1.0;
      if (j.hitStopLeft > 0) {
        j.hitStopLeft = Math.max(0, j.hitStopLeft - realDt);
        simScale = 0.08;
      }
      const simDt = realDt * simScale;
      elapsed += simDt;

      // Trauma decay (smooth summed sines — never noisy random jitter)
      let shakeX = 0;
      let shakeY = 0;
      if (j.trauma > 0) {
        j.trauma = Math.max(0, j.trauma - 1.35 * realDt);
        if (!st.reduceMotion) {
          j.shakePhase += realDt * 34;
          const mag = j.trauma * j.trauma * 9;
          shakeX = mag * Math.sin(j.shakePhase * 1.7);
          shakeY = mag * Math.sin(j.shakePhase * 2.3);
        }
      }

      // Advance pop tweens (real-time so UI feels snappy)
      for (const [k, pop] of j.pops.entries()) {
        pop.t += realDt / 0.2;
        if (pop.t >= 1) j.pops.delete(k);
      }

      // Advance ring waves
      for (let i = j.waves.length - 1; i >= 0; i--) {
        const w = j.waves[i];
        if (!w) continue;
        w.t += simDt / 0.55;
        if (w.t >= 1) j.waves.splice(i, 1);
      }

      // Advance particles
      for (let i = j.particles.length - 1; i >= 0; i--) {
        const p = j.particles[i];
        if (!p) continue;
        p.life += simDt;
        if (p.life >= p.maxLife) {
          j.particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * simDt;
        p.y += p.vy * simDt;
        p.vx *= 1 - 2.6 * simDt;
        p.vy *= 1 - 2.6 * simDt;
      }

      // Render frame
      const side = j.sizePx;
      const pad = j.padPx;
      const dpr = canvas.width / Math.max(1, side);
      const boardPx = side - pad * 2;
      const cellPx = boardPx / GRID_SIZE;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, side, side);
      ctx.translate(shakeX, shakeY);

      // Outer brass observatory frame
      drawRoundedRect(ctx, 2, 2, side - 4, side - 4, 18);
      const frameGrad = ctx.createLinearGradient(0, 0, side, side);
      frameGrad.addColorStop(0, '#0D1529');
      frameGrad.addColorStop(1, '#080D1B');
      ctx.fillStyle = frameGrad;
      ctx.fill();
      ctx.strokeStyle = st.sim.solved
        ? 'rgba(250, 204, 21, 0.72)'
        : 'rgba(245, 196, 81, 0.28)';
      ctx.lineWidth = st.sim.solved ? 2.5 : 1.5;
      ctx.stroke();

      // Lookup maps
      const pieceMap = new Map<string, PlacedPiece>();
      for (const p of st.placements) {
        pieceMap.set(`${p.row},${p.col}`, p);
      }
      const targetMap = new Map<string, (typeof st.sim.targets)[number]>();
      for (const t of st.sim.targets) {
        targetMap.set(`${t.row},${t.col}`, t);
      }

      // 1. Draw recessed observatory tiles + optional subreddit heatmap
      const maxHeat = st.heatmap
        ? Math.max(1, ...Object.values(st.heatmap.cellCounts))
        : 1;

      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          const x = pad + c * cellPx;
          const y = pad + r * cellPx;
          const inset = Math.max(2, cellPx * 0.055);
          const cell = st.grid[r]?.[c] ?? { kind: 'empty' };
          const isHover = j.hoverCell?.row === r && j.hoverCell?.col === c;
          const isCursor = st.cursor?.row === r && st.cursor?.col === c;

          drawRoundedRect(
            ctx,
            x + inset,
            y + inset,
            cellPx - inset * 2,
            cellPx - inset * 2,
            Math.max(6, cellPx * 0.14)
          );

          if (cell.kind === 'wall') {
            const wg = ctx.createLinearGradient(x, y, x + cellPx, y + cellPx);
            wg.addColorStop(0, '#24304B');
            wg.addColorStop(1, '#12192B');
            ctx.fillStyle = wg;
            ctx.fill();
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
            ctx.lineWidth = 1.2;
            ctx.stroke();
            // Subtle obsidian facet lines
            ctx.beginPath();
            ctx.moveTo(x + inset + 6, y + inset + 6);
            ctx.lineTo(x + cellPx - inset - 6, y + cellPx - inset - 6);
            ctx.moveTo(x + cellPx - inset - 6, y + inset + 6);
            ctx.lineTo(x + inset + 6, y + cellPx - inset - 6);
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
            ctx.lineWidth = 1;
            ctx.stroke();
          } else {
            ctx.fillStyle = isHover && cell.kind === 'empty'
              ? 'rgba(34, 211, 238, 0.10)'
              : 'rgba(20, 30, 54, 0.72)';
            ctx.fill();
            ctx.strokeStyle = isCursor
              ? 'rgba(250, 204, 21, 0.85)'
              : isHover && cell.kind === 'empty'
                ? 'rgba(34, 211, 238, 0.42)'
                : 'rgba(148, 163, 184, 0.11)';
            ctx.lineWidth = isCursor ? 2 : 1;
            ctx.stroke();

            // Community heatmap overlay
            if (st.showHeatmap && st.heatmap && st.heatmap.totalSolvers > 0 && cell.kind === 'empty') {
              const count = st.heatmap.cellCounts[`${r},${c}`] ?? 0;
              if (count > 0) {
                const ratio = count / maxHeat;
                const pct = Math.round((count / st.heatmap.totalSolvers) * 100);
                drawRoundedRect(
                  ctx,
                  x + inset,
                  y + inset,
                  cellPx - inset * 2,
                  cellPx - inset * 2,
                  Math.max(6, cellPx * 0.14)
                );
                ctx.fillStyle = `rgba(245, 158, 11, ${0.14 + ratio * 0.36})`;
                ctx.fill();
                ctx.font = `700 ${Math.max(9, Math.round(cellPx * 0.2))}px Inter, sans-serif`;
                ctx.fillStyle = 'rgba(254, 243, 199, 0.92)';
                ctx.textAlign = 'right';
                ctx.textBaseline = 'top';
                ctx.fillText(`${pct}%`, x + cellPx - inset - 4, y + inset + 3);
              }
            }
          }
        }
      }

      // 2. Draw glowing optical laser beams (volumetric multi-layer + drifting photon motes)
      ctx.save();
      ctx.lineCap = 'round';
      for (const seg of st.sim.segments) {
        const info = COLOR_TABLE[seg.colorMask];
        const x1 = pad + (seg.c1 + 0.5) * cellPx;
        const y1 = pad + (seg.r1 + 0.5) * cellPx;
        const x2 = pad + (seg.c2 + 0.5) * cellPx;
        const y2 = pad + (seg.r2 + 0.5) * cellPx;

        // Outer volumetric glow
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = info.glowRgba;
        ctx.lineWidth = Math.max(9, cellPx * 0.24);
        ctx.globalAlpha = 0.28 + (st.reduceMotion ? 0 : 0.06 * Math.sin(elapsed * 5));
        ctx.stroke();

        // Mid saturated beam
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = info.hex;
        ctx.lineWidth = Math.max(4, cellPx * 0.105);
        ctx.globalAlpha = 0.9;
        ctx.stroke();

        // White-hot core
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = info.coreHex;
        ctx.lineWidth = Math.max(1.8, cellPx * 0.042);
        ctx.globalAlpha = 0.95;
        ctx.stroke();

        // Photon motes traveling smoothly along segment
        if (!st.reduceMotion) {
          const moteT = (elapsed * 1.45) % 1;
          const mx = x1 + (x2 - x1) * moteT;
          const my = y1 + (y2 - y1) * moteT;
          ctx.beginPath();
          ctx.arc(mx, my, Math.max(2, cellPx * 0.055), 0, Math.PI * 2);
          ctx.fillStyle = '#FFFFFF';
          ctx.globalAlpha = 0.85;
          ctx.fill();
        }
      }
      ctx.restore();

      // 2b. Spectral interference halos where 2+ primary beam colors intersect!
      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          const mask = st.sim.cellBeamMasks[r]?.[c] ?? 0;
          if (mask === 3 || mask === 5 || mask === 6 || mask === 7) {
            const blendInfo = COLOR_TABLE[mask];
            const bx = pad + (c + 0.5) * cellPx;
            const by = pad + (r + 0.5) * cellPx;
            const pulse = st.reduceMotion ? 1 : 0.88 + 0.16 * Math.sin(elapsed * 6 + r + c);
            const grad = ctx.createRadialGradient(bx, by, 1, bx, by, cellPx * 0.34 * pulse);
            grad.addColorStop(0, '#FFFFFF');
            grad.addColorStop(0.35, blendInfo.hex);
            grad.addColorStop(1, 'rgba(9, 14, 28, 0)');
            ctx.save();
            ctx.globalAlpha = 0.72;
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(bx, by, cellPx * 0.34 * pulse, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }

      // 2c. Subtle dashed resonance arc linking twin portals when hovered
      if (j.hoverCell) {
        const hovered = st.grid[j.hoverCell.row]?.[j.hoverCell.col];
        if (hovered && hovered.kind === 'portal') {
          const twins: Array<{ r: number; c: number }> = [];
          for (let r = 0; r < GRID_SIZE; r++) {
            for (let c = 0; c < GRID_SIZE; c++) {
              const cell = st.grid[r]?.[c];
              if (cell?.kind === 'portal' && cell.pairId === hovered.pairId) {
                twins.push({ r, c });
              }
            }
          }
          if (twins.length === 2 && twins[0] && twins[1]) {
            const ax = pad + (twins[0].c + 0.5) * cellPx;
            const ay = pad + (twins[0].r + 0.5) * cellPx;
            const bx = pad + (twins[1].c + 0.5) * cellPx;
            const by = pad + (twins[1].r + 0.5) * cellPx;
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(bx, by);
            ctx.strokeStyle = 'rgba(245, 196, 81, 0.55)';
            ctx.lineWidth = 1.8;
            ctx.setLineDash([6, 5]);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.restore();
          }
        }
      }

      // 3. Draw impact glow dots on walls
      for (const imp of st.sim.impacts) {
        const info = COLOR_TABLE[imp.colorMask];
        const ix = pad + (imp.col + 0.5) * cellPx;
        const iy = pad + (imp.row + 0.5) * cellPx;
        const off = cellPx * 0.44;
        const dx = imp.dir === 1 ? -off : imp.dir === 3 ? off : 0;
        const dy = imp.dir === 2 ? -off : imp.dir === 0 ? off : 0;
        ctx.beginPath();
        ctx.arc(ix + dx, iy + dy, Math.max(3, cellPx * 0.08), 0, Math.PI * 2);
        ctx.fillStyle = info.coreHex;
        ctx.fill();
      }

      // 4. Draw fixed elements (Emitters, Portals, Targets)
      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          const cell = st.grid[r]?.[c];
          if (!cell || cell.kind === 'empty' || cell.kind === 'wall') continue;
          const cx = pad + (c + 0.5) * cellPx;
          const cy = pad + (r + 0.5) * cellPx;

          if (cell.kind === 'emitter') {
            const info = COLOR_TABLE[cell.color];
            const rad = cellPx * 0.34;
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(dirToAngle(cell.dir));

            // Brass emitter housing
            ctx.beginPath();
            ctx.arc(0, 0, rad, 0, Math.PI * 2);
            ctx.fillStyle = '#1E293B';
            ctx.fill();
            ctx.strokeStyle = '#F5C451';
            ctx.lineWidth = 2.2;
            ctx.stroke();

            // Directional aperture nozzle pointing +X
            ctx.beginPath();
            ctx.moveTo(rad * 0.45, -rad * 0.42);
            ctx.lineTo(rad * 1.15, -rad * 0.24);
            ctx.lineTo(rad * 1.15, rad * 0.24);
            ctx.lineTo(rad * 0.45, rad * 0.42);
            ctx.closePath();
            ctx.fillStyle = info.hex;
            ctx.fill();

            // Glowing crystal lens core
            ctx.beginPath();
            ctx.arc(0, 0, rad * 0.56, 0, Math.PI * 2);
            ctx.fillStyle = info.hex;
            ctx.fill();
            ctx.restore();

            drawSymbol(ctx, info.symbol, cx, cy, cellPx * 0.25, '#090E1C');
          } else if (cell.kind === 'portal') {
            const ringColor = cell.pairId === 0 ? '#F5C451' : '#38BDF8';
            const rad = cellPx * 0.34;
            ctx.save();
            ctx.translate(cx, cy);
            const rot = st.reduceMotion ? 0 : elapsed * (cell.pairId === 0 ? 1.5 : -1.5);
            ctx.rotate(rot);

            // Outer celestial brass ring
            ctx.beginPath();
            ctx.arc(0, 0, rad, 0, Math.PI * 2);
            ctx.strokeStyle = ringColor;
            ctx.lineWidth = 2.5;
            ctx.setLineDash([rad * 0.9, rad * 0.35]);
            ctx.stroke();
            ctx.setLineDash([]);

            // Inner glowing vortex
            const vg = ctx.createRadialGradient(0, 0, 1, 0, 0, rad * 0.78);
            vg.addColorStop(0, 'rgba(255,255,255,0.22)');
            vg.addColorStop(0.6, cell.pairId === 0 ? 'rgba(245,196,81,0.34)' : 'rgba(56,189,248,0.34)');
            vg.addColorStop(1, 'rgba(9,14,28,0)');
            ctx.fillStyle = vg;
            ctx.beginPath();
            ctx.arc(0, 0, rad * 0.78, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            drawSymbol(ctx, cell.pairId === 0 ? 'A' : 'B', cx, cy, cellPx * 0.22, '#FEF9C3');
          } else if (cell.kind === 'target') {
            const tState = targetMap.get(`${r},${c}`);
            const info = COLOR_TABLE[cell.color];
            const lit = tState?.lit ?? false;
            const contaminated = tState?.contaminated ?? false;
            const pop = j.pops.get(`${r},${c}`);
            const popScale = pop ? 1 + 0.24 * Math.sin(pop.t * Math.PI) : 1;

            ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(popScale, popScale);

            const rad = cellPx * 0.31;

            // Lit aura
            if (lit) {
              ctx.beginPath();
              ctx.arc(0, 0, rad * 1.42, 0, Math.PI * 2);
              ctx.fillStyle = info.glowRgba;
              ctx.globalAlpha = 0.32 + (st.reduceMotion ? 0 : 0.1 * Math.sin(elapsed * 6));
              ctx.fill();
              ctx.globalAlpha = 1;
            }

            // Diamond crystal resonator shell
            ctx.beginPath();
            ctx.moveTo(0, -rad);
            ctx.lineTo(rad, 0);
            ctx.lineTo(0, rad);
            ctx.lineTo(-rad, 0);
            ctx.closePath();

            ctx.fillStyle = lit ? info.hex : 'rgba(15, 23, 42, 0.92)';
            ctx.fill();
            ctx.strokeStyle = contaminated
              ? '#EF4444'
              : lit
                ? '#FFFFFF'
                : info.hex;
            ctx.lineWidth = lit ? 2.6 : 2.1;
            ctx.stroke();

            drawSymbol(
              ctx,
              info.symbol,
              0,
              0,
              cellPx * 0.24,
              lit ? '#090E1C' : info.hex
            );

            // Inline color recipe pips under blended targets (zero-guesswork UX!)
            if (info.components.length >= 2) {
              const spacing = cellPx * 0.17;
              const startX = -((info.components.length - 1) * spacing) / 2;
              const pipY = rad + cellPx * 0.1;
              info.components.forEach((comp, idx) => {
                const compInfo = COLOR_TABLE[comp];
                const hasComp = ((tState?.received ?? 0) & comp) !== 0;
                ctx.beginPath();
                ctx.arc(startX + idx * spacing, pipY, Math.max(2.6, cellPx * 0.055), 0, Math.PI * 2);
                ctx.fillStyle = hasComp ? compInfo.hex : 'rgba(15,23,42,0.95)';
                ctx.fill();
                ctx.strokeStyle = compInfo.hex;
                ctx.lineWidth = 1.4;
                ctx.stroke();
              });
            }

            // Contamination X indicator if wrong extra beam hits a pure target
            if (contaminated) {
              drawSymbol(ctx, '!', rad * 0.85, -rad * 0.85, cellPx * 0.22, '#FCA5A5');
            }
            ctx.restore();
          }
        }
      }

      // 5. Draw Ghost Hint overlay (if active)
      if (st.hintPiece && !pieceMap.has(`${st.hintPiece.row},${st.hintPiece.col}`)) {
        const hx = pad + (st.hintPiece.col + 0.5) * cellPx;
        const hy = pad + (st.hintPiece.row + 0.5) * cellPx;
        ctx.save();
        ctx.translate(hx, hy);
        ctx.globalAlpha = 0.52 + (st.reduceMotion ? 0 : 0.28 * Math.sin(elapsed * 5));
        drawPieceGeometry(ctx, st.hintPiece.kind, st.hintPiece.orientation, cellPx, true);
        ctx.restore();
      }

      // 6. Draw Player Placed Pieces (Mirrors & Half-Silvered Splitters) with squash-and-stretch pops
      for (const piece of st.placements) {
        const cx = pad + (piece.col + 0.5) * cellPx;
        const cy = pad + (piece.row + 0.5) * cellPx;
        const pop = j.pops.get(`${piece.row},${piece.col}`);
        let sx = 1;
        let sy = 1;
        if (pop) {
          const e = easeOutBack(Math.min(1, pop.t));
          sx = 0.72 + 0.28 * e;
          sy = 1.24 - 0.24 * e;
        }
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(sx, sy);
        drawPieceGeometry(ctx, piece.kind, piece.orientation, cellPx, false);
        ctx.restore();
      }

      // 7. Draw expanding crystal shockwave rings
      for (const w of j.waves) {
        const cx = pad + (w.col + 0.5) * cellPx;
        const cy = pad + (w.row + 0.5) * cellPx;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, cellPx * (0.25 + w.t * 0.9), 0, Math.PI * 2);
        ctx.strokeStyle = w.color;
        ctx.globalAlpha = Math.max(0, 1 - w.t);
        ctx.lineWidth = 2.5 * (1 - w.t);
        ctx.stroke();
        ctx.restore();
      }

      // 8. Draw spark particles
      for (const p of j.particles) {
        const alpha = Math.max(0, 1 - p.life / p.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.5 + 0.5 * alpha), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const eventToCell = (clientX: number, clientY: number): { row: number; col: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left - juiceRef.current.padPx;
    const y = clientY - rect.top - juiceRef.current.padPx;
    const boardPx = juiceRef.current.sizePx - juiceRef.current.padPx * 2;
    const col = Math.floor((x / boardPx) * GRID_SIZE);
    const row = Math.floor((y / boardPx) * GRID_SIZE);
    if (row < 0 || row >= GRID_SIZE || col < 0 || col >= GRID_SIZE) return null;
    return { row, col };
  };

  return (
    <div
      ref={containerRef}
      className="relative flex items-center justify-center w-full h-full min-h-[260px]"
    >
      <canvas
        ref={canvasRef}
        className="block rounded-2xl cursor-pointer touch-manipulation"
        onPointerMove={(e) => {
          juiceRef.current.hoverCell = eventToCell(e.clientX, e.clientY);
        }}
        onPointerLeave={() => {
          juiceRef.current.hoverCell = null;
        }}
        onClick={(e) => {
          const hit = eventToCell(e.clientX, e.clientY);
          if (hit) onCellTap(hit.row, hit.col);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          const hit = eventToCell(e.clientX, e.clientY);
          if (hit) onCellRightClick(hit.row, hit.col);
        }}
      />
    </div>
  );
};

const drawPieceGeometry = (
  ctx: CanvasRenderingContext2D,
  kind: 'mirror' | 'splitter',
  orientation: 0 | 1,
  cellPx: number,
  isGhost: boolean
) => {
  const half = cellPx * 0.33;
  const angle = orientation === 0 ? -Math.PI / 4 : Math.PI / 4;
  ctx.rotate(angle);

  if (kind === 'mirror') {
    // Solid silver-brass optical mirror bar
    const thickness = Math.max(5.5, cellPx * 0.13);
    drawRoundedRect(ctx, -half, -thickness / 2, half * 2, thickness, thickness / 2);
    if (isGhost) {
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      const grad = ctx.createLinearGradient(-half, 0, half, 0);
      grad.addColorStop(0, '#CBD5E1');
      grad.addColorStop(0.5, '#FFFFFF');
      grad.addColorStop(1, '#94A3B8');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = '#F5C451';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Brass end-caps
      ctx.fillStyle = '#F5C451';
      ctx.beginPath();
      ctx.arc(-half, 0, thickness * 0.55, 0, Math.PI * 2);
      ctx.arc(half, 0, thickness * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Half-silvered prism splitter: translucent crystalline diamond housing + glowing diagonal seam
    const d = cellPx * 0.3;
    ctx.beginPath();
    ctx.moveTo(0, -d * 0.72);
    ctx.lineTo(d * 1.1, 0);
    ctx.lineTo(0, d * 0.72);
    ctx.lineTo(-d * 1.1, 0);
    ctx.closePath();

    if (isGhost) {
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.fill();
      ctx.strokeStyle = '#7DD3FC';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Central semi-reflective prism plane
      ctx.beginPath();
      ctx.moveTo(-d * 1.05, 0);
      ctx.lineTo(d * 1.05, 0);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  }
};

const spawnParticles = (
  list: Particle[],
  x: number,
  y: number,
  count: number,
  color: string,
  speed: number
) => {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.4 + Math.random() * 0.75);
    list.push({
      x,
      y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      life: 0,
      maxLife: 0.28 + Math.random() * 0.26,
      color,
      size: 2 + Math.random() * 2.5,
    });
  }
};
