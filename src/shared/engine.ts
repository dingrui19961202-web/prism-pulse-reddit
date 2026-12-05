import {
  COLOR_TABLE,
  GRID_SIZE,
  type BeamSegment,
  type ColorMask,
  type Dir,
  type FixedCell,
  type ImpactSpark,
  type Orientation,
  type PlacedPiece,
  type PrimaryColor,
  type PuzzleDefinition,
  type SimulationResult,
  type TargetStatus,
} from './types.ts';

export const DIR_DR: readonly [number, number, number, number] = [-1, 0, 1, 0];
export const DIR_DC: readonly [number, number, number, number] = [0, 1, 0, -1];

/** Reflection table for '/' mirror (orientation 0): N<->E, S<->W */
const REFLECT_SLASH: readonly [Dir, Dir, Dir, Dir] = [1, 0, 3, 2];
/** Reflection table for '\' mirror (orientation 1): N<->W, E<->S */
const REFLECT_BACKSLASH: readonly [Dir, Dir, Dir, Dir] = [3, 2, 1, 0];

export const reflectDir = (dir: Dir, orientation: Orientation): Dir => {
  return orientation === 0 ? REFLECT_SLASH[dir] : REFLECT_BACKSLASH[dir];
};

const PRIMARY_TO_IDX: Record<PrimaryColor, number> = {
  1: 0,
  2: 1,
  4: 2,
};

export const inBounds = (r: number, c: number): boolean =>
  r >= 0 && r < GRID_SIZE && c >= 0 && c < GRID_SIZE;

export const getCell = (grid: FixedCell[][], r: number, c: number): FixedCell => {
  const row = grid[r];
  if (!row) return { kind: 'wall' };
  const cell = row[c];
  return cell ?? { kind: 'wall' };
};

export const countBits = (mask: number): number => {
  let n = mask;
  let c = 0;
  while (n > 0) {
    c += n & 1;
    n >>= 1;
  }
  return c;
};

export const toColorMask = (mask: number): ColorMask => {
  const clamped = mask & 7;
  if (
    clamped === 1 ||
    clamped === 2 ||
    clamped === 3 ||
    clamped === 4 ||
    clamped === 5 ||
    clamped === 6 ||
    clamped === 7
  ) {
    return clamped;
  }
  return 1;
};

type PortalPos = { row: number; col: number };

const findPortalPairs = (grid: FixedCell[][]): Map<number, PortalPos[]> => {
  const pairs = new Map<number, PortalPos[]>();
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const cell = getCell(grid, r, c);
      if (cell.kind === 'portal') {
        const list = pairs.get(cell.pairId) ?? [];
        list.push({ row: r, col: c });
        pairs.set(cell.pairId, list);
      }
    }
  }
  return pairs;
};

/**
 * Deterministic, loop-safe optical raytracer shared between browser client and Devvit server.
 * Beams originate from emitters at cell centers, pass through targets (mixing colors additively
 * via bitwise OR), reflect off mirrors, split 50/50 straight+90° through splitters, and teleport
 * across matching portal rings preserving direction.
 */
export const simulateBoard = (
  grid: FixedCell[][],
  placements: readonly PlacedPiece[]
): SimulationResult => {
  const pieceMap = new Map<number, PlacedPiece>();
  for (const p of placements) {
    if (!inBounds(p.row, p.col)) continue;
    const base = getCell(grid, p.row, p.col);
    if (base.kind !== 'empty') continue;
    pieceMap.set(p.row * GRID_SIZE + p.col, p);
  }

  const portalPairs = findPortalPairs(grid);
  const targetReceived = new Map<number, number>();
  const targetDefs: Array<{ row: number; col: number; color: ColorMask }> = [];
  const cellBeamMasks: number[][] = Array.from({ length: GRID_SIZE }, () =>
    Array.from({ length: GRID_SIZE }, () => 0)
  );

  type Ray = {
    r: number;
    c: number;
    dir: Dir;
    color: PrimaryColor;
    justTeleported: boolean;
  };

  const queue: Ray[] = [];

  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const cell = getCell(grid, r, c);
      if (cell.kind === 'emitter') {
        queue.push({ r, c, dir: cell.dir, color: cell.color, justTeleported: false });
        const rowMasks = cellBeamMasks[r];
        if (rowMasks) rowMasks[c] = (rowMasks[c] ?? 0) | cell.color;
      } else if (cell.kind === 'target') {
        targetDefs.push({ row: r, col: c, color: cell.color });
        targetReceived.set(r * GRID_SIZE + c, 0);
      }
    }
  }

  // Edge key -> accumulated color bitmask for clean blended rendering
  const edgeMasks = new Map<string, { r1: number; c1: number; r2: number; c2: number; mask: number }>();
  const impactMap = new Map<string, { row: number; col: number; dir: Dir; mask: number }>();

  const addSegment = (r1: number, c1: number, r2: number, c2: number, color: PrimaryColor) => {
    // Normalize undirected edge so opposing beams merge seamlessly
    const forward = r1 < r2 || (r1 === r2 && c1 <= c2);
    const a1 = forward ? r1 : r2;
    const b1 = forward ? c1 : c2;
    const a2 = forward ? r2 : r1;
    const b2 = forward ? c2 : c1;
    const key = `${a1},${b1}-${a2},${b2}`;
    const existing = edgeMasks.get(key);
    if (existing) {
      existing.mask |= color;
    } else {
      edgeMasks.set(key, { r1: a1, c1: b1, r2: a2, c2: b2, mask: color });
    }
  };

  const addImpact = (row: number, col: number, dir: Dir, color: PrimaryColor) => {
    const key = `${row},${col},${dir}`;
    const existing = impactMap.get(key);
    if (existing) {
      existing.mask |= color;
    } else {
      impactMap.set(key, { row, col, dir, mask: color });
    }
  };

  // Visited states: (r * 7 + c) * 12 + dir * 3 + colorIdx (max 588 states -> strictly finite)
  const visitedOut = new Uint8Array(GRID_SIZE * GRID_SIZE * 12);
  let portalsUsed = 0;
  let reflections = 0;
  let splits = 0;

  let head = 0;
  const MAX_STEPS = 2000;
  let steps = 0;

  while (head < queue.length && steps < MAX_STEPS) {
    steps++;
    const ray = queue[head++];
    if (!ray) break;

    const stateIdx = (ray.r * GRID_SIZE + ray.c) * 12 + ray.dir * 3 + PRIMARY_TO_IDX[ray.color];
    if (visitedOut[stateIdx] === 1) continue;
    visitedOut[stateIdx] = 1;

    const nr = ray.r + DIR_DR[ray.dir];
    const nc = ray.c + DIR_DC[ray.dir];

    // Leaving the board -> draw half-step exit beam to border and spark
    if (!inBounds(nr, nc)) {
      addSegment(
        ray.r,
        ray.c,
        ray.r + DIR_DR[ray.dir] * 0.5,
        ray.c + DIR_DC[ray.dir] * 0.5,
        ray.color
      );
      continue;
    }

    const nextCell = getCell(grid, nr, nc);

    // Solid obstacles stop at the face of the wall/emitter
    if (nextCell.kind === 'wall' || nextCell.kind === 'emitter') {
      addSegment(
        ray.r,
        ray.c,
        ray.r + DIR_DR[ray.dir] * 0.52,
        ray.c + DIR_DC[ray.dir] * 0.52,
        ray.color
      );
      addImpact(nr, nc, ray.dir, ray.color);
      continue;
    }

    // Beam enters center of (nr, nc)
    addSegment(ray.r, ray.c, nr, nc, ray.color);
    const nextRowMasks = cellBeamMasks[nr];
    if (nextRowMasks) nextRowMasks[nc] = (nextRowMasks[nc] ?? 0) | ray.color;

    if (nextCell.kind === 'target') {
      const tKey = nr * GRID_SIZE + nc;
      targetReceived.set(tKey, (targetReceived.get(tKey) ?? 0) | ray.color);
      queue.push({ r: nr, c: nc, dir: ray.dir, color: ray.color, justTeleported: false });
      continue;
    }

    if (nextCell.kind === 'portal') {
      const pair = portalPairs.get(nextCell.pairId);
      if (pair && pair.length === 2) {
        const p0 = pair[0];
        const p1 = pair[1];
        if (p0 && p1) {
          const exit = p0.row === nr && p0.col === nc ? p1 : p0;
          portalsUsed++;
          const exitRowMasks = cellBeamMasks[exit.row];
          if (exitRowMasks) exitRowMasks[exit.col] = (exitRowMasks[exit.col] ?? 0) | ray.color;
          queue.push({
            r: exit.row,
            c: exit.col,
            dir: ray.dir,
            color: ray.color,
            justTeleported: true,
          });
          continue;
        }
      }
      // Unpaired portal acts like empty cell
      queue.push({ r: nr, c: nc, dir: ray.dir, color: ray.color, justTeleported: false });
      continue;
    }

    // Empty cell — check if player placed a piece
    const piece = pieceMap.get(nr * GRID_SIZE + nc);
    if (!piece) {
      queue.push({ r: nr, c: nc, dir: ray.dir, color: ray.color, justTeleported: false });
      continue;
    }

    if (piece.kind === 'mirror') {
      reflections++;
      const outDir = reflectDir(ray.dir, piece.orientation);
      queue.push({ r: nr, c: nc, dir: outDir, color: ray.color, justTeleported: false });
    } else {
      // Half-silvered splitter: straight + 90° reflection
      splits++;
      const outDir = reflectDir(ray.dir, piece.orientation);
      queue.push({ r: nr, c: nc, dir: ray.dir, color: ray.color, justTeleported: false });
      queue.push({ r: nr, c: nc, dir: outDir, color: ray.color, justTeleported: false });
    }
  }

  const targets: TargetStatus[] = targetDefs.map((t) => {
    const received = targetReceived.get(t.row * GRID_SIZE + t.col) ?? 0;
    const contaminated = (received & ~t.color) !== 0;
    const lit = received === t.color;
    return {
      row: t.row,
      col: t.col,
      required: t.color,
      received,
      lit,
      contaminated,
    };
  });

  const litCount = targets.filter((t) => t.lit).length;
  const totalTargets = targets.length;
  const solved = totalTargets > 0 && litCount === totalTargets;

  const segments: BeamSegment[] = [];
  for (const edge of edgeMasks.values()) {
    segments.push({
      r1: edge.r1,
      c1: edge.c1,
      r2: edge.r2,
      c2: edge.c2,
      colorMask: toColorMask(edge.mask),
    });
  }

  const impacts: ImpactSpark[] = [];
  for (const imp of impactMap.values()) {
    impacts.push({
      row: imp.row,
      col: imp.col,
      dir: imp.dir,
      colorMask: toColorMask(imp.mask),
    });
  }

  return {
    segments,
    targets,
    litCount,
    totalTargets,
    solved,
    portalsUsed,
    reflections,
    splits,
    impacts,
    cellBeamMasks,
  };
};

export const computeStarsAndScore = (
  par: number,
  piecesUsed: number,
  elapsedMs: number,
  hintsUsed: number
): { stars: 1 | 2 | 3; score: number } => {
  let stars: 1 | 2 | 3 = 1;
  if (piecesUsed <= par && hintsUsed === 0) {
    stars = 3;
  } else if (piecesUsed <= par + 1 && hintsUsed <= 1) {
    stars = 2;
  }

  // Score rewards stars first, then par efficiency, then speed (capped at 10 minutes)
  const clampedSec = Math.min(600, Math.max(1, Math.round(elapsedMs / 1000)));
  const piecePenalty = Math.max(0, piecesUsed - par) * 180;
  const underParBonus = Math.max(0, par - piecesUsed) * 250;
  const hintPenalty = hintsUsed * 250;
  const speedBonus = Math.max(0, 600 - clampedSec);
  const score = Math.max(
    100,
    stars * 1000 + underParBonus + speedBonus - piecePenalty - hintPenalty
  );

  return { stars, score };
};

export const formatDuration = (ms: number): string => {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
};

/**
 * Generates a spoiler-free visual Reddit comment card showing the glowing beam silhouette
 * without revealing mirror orientations, designed to spark comment-thread rivalry.
 */
export const buildSpoilerFreeShareText = (
  puzzle: PuzzleDefinition,
  sim: SimulationResult,
  piecesUsed: number,
  elapsedMs: number,
  hintsUsed: number,
  stars: 1 | 2 | 3,
  streak: number,
  rank: number | null,
  subredditName?: string
): string => {
  const starStr = '⭐'.repeat(stars) + '☆'.repeat(3 - stars);
  const badge =
    piecesUsed < puzzle.par && hintsUsed === 0
      ? '🏆 UNDER PAR GENIUS'
      : stars === 3
        ? '👑 PAR MASTER'
        : stars === 2
          ? '✨ SHARP OPTICS'
          : '⚡ CIRCUIT LIT';

  const lines: string[] = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    let line = '';
    for (let c = 0; c < GRID_SIZE; c++) {
      const cell = getCell(puzzle.grid, r, c);
      const mask = sim.cellBeamMasks[r]?.[c] ?? 0;
      if (cell.kind === 'wall') {
        line += '⬛';
      } else if (cell.kind === 'emitter') {
        line += '🔆';
      } else if (cell.kind === 'target') {
        line += '🎯';
      } else if (cell.kind === 'portal') {
        line += '🌀';
      } else if (mask > 0) {
        line += COLOR_TABLE[toColorMask(mask)].emoji;
      } else {
        line += '▫️';
      }
    }
    lines.push(line);
  }

  const headerTitle =
    puzzle.mode === 'custom'
      ? `**PRISM PULSE · Community Puzzle "${puzzle.title}"**`
      : `**PRISM PULSE #${puzzle.dayNumber}** (${puzzle.tier})`;

  const metaParts = [
    `${badge} ${starStr}`,
    `Pieces: **${piecesUsed}/${puzzle.par}**`,
    `Time: **${formatDuration(elapsedMs)}**`,
  ];
  if (hintsUsed > 0) metaParts.push(`Hints: ${hintsUsed}`);
  if (streak > 0) metaParts.push(`🔥 ${streak}-day streak`);
  if (rank !== null) {
    metaParts.push(subredditName ? `🏅 #${rank} in r/${subredditName}` : `🏅 Rank #${rank}`);
  }

  return [
    `⚡ ${headerTitle}`,
    metaParts.join(' · '),
    '',
    ...lines,
    '',
    `*(Spoiler-free beam silhouette — can you beat Par ${puzzle.par} with 0 hints?)*`,
  ].join('\n');
};

export const validateCustomPuzzle = (
  grid: FixedCell[][],
  solution: PlacedPiece[]
): { ok: true; par: number } | { ok: false; reason: string } => {
  if (grid.length !== GRID_SIZE) return { ok: false, reason: 'Grid must be 7×7.' };
  let emitters = 0;
  let targets = 0;
  const portalCounts: Record<number, number> = { 0: 0, 1: 0 };

  for (let r = 0; r < GRID_SIZE; r++) {
    const row = grid[r];
    if (!row || row.length !== GRID_SIZE) return { ok: false, reason: 'Invalid grid row.' };
    for (let c = 0; c < GRID_SIZE; c++) {
      const cell = row[c];
      if (!cell) return { ok: false, reason: 'Missing cell.' };
      if (cell.kind === 'emitter') emitters++;
      if (cell.kind === 'target') targets++;
      if (cell.kind === 'portal') portalCounts[cell.pairId] = (portalCounts[cell.pairId] ?? 0) + 1;
    }
  }

  if (emitters < 1 || emitters > 3) {
    return { ok: false, reason: 'Place between 1 and 3 laser emitters.' };
  }
  if (targets < 1 || targets > 6) {
    return { ok: false, reason: 'Place between 1 and 6 crystal targets.' };
  }
  if ((portalCounts[0] ?? 0) !== 0 && (portalCounts[0] ?? 0) !== 2) {
    return { ok: false, reason: 'Portal A must have either 0 or exactly 2 linked rings.' };
  }
  if ((portalCounts[1] ?? 0) !== 0 && (portalCounts[1] ?? 0) !== 2) {
    return { ok: false, reason: 'Portal B must have either 0 or exactly 2 linked rings.' };
  }
  if (solution.length < 1 || solution.length > 12) {
    return { ok: false, reason: 'Solve your puzzle with 1 to 12 pieces to verify it.' };
  }

  const emptySim = simulateBoard(grid, []);
  if (emptySim.solved) {
    return { ok: false, reason: 'Puzzle is already solved with 0 pieces — add a bend or wall!' };
  }

  const solvedSim = simulateBoard(grid, solution);
  if (!solvedSim.solved) {
    return { ok: false, reason: 'Test-solve your circuit completely before publishing.' };
  }

  return { ok: true, par: solution.length };
};
