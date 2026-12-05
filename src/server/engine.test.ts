import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildSpoilerFreeShareText,
  computeStarsAndScore,
  simulateBoard,
  validateCustomPuzzle,
} from '../shared/engine.ts';
import { getDailyPuzzle, getPracticePuzzle, shiftUtcDateString } from '../shared/generator.ts';
import { GRID_SIZE, type FixedCell, type PlacedPiece } from '../shared/types.ts';

const blankGrid = (): FixedCell[][] =>
  Array.from({ length: GRID_SIZE }, () =>
    Array.from({ length: GRID_SIZE }, (): FixedCell => ({ kind: 'empty' }))
  );

void describe('Prism Pulse optical engine', () => {
  void it('mixes Coral (1) and Cyan (2) beams additively into Violet (3) and enforces exact color match', () => {
    const grid = blankGrid();
    grid[2]![0] = { kind: 'emitter', dir: 1, color: 1 }; // Coral going East on row 2
    grid[0]![3] = { kind: 'emitter', dir: 2, color: 2 }; // Cyan going South on col 3
    grid[2]![3] = { kind: 'target', color: 3 }; // Violet target at intersection (2,3)

    const solvedSim = simulateBoard(grid, []);
    assert.equal(solvedSim.solved, true);
    assert.equal(solvedSim.litCount, 1);
    assert.equal(solvedSim.targets[0]?.received, 3);

    // If target required only Coral (1), receiving Coral+Cyan (3) must mark it contaminated and unsolved
    grid[2]![3] = { kind: 'target', color: 1 };
    const contaminatedSim = simulateBoard(grid, []);
    assert.equal(contaminatedSim.solved, false);
    assert.equal(contaminatedSim.targets[0]?.contaminated, true);
  });

  void it('handles half-silvered splitters, mirrors, portals, and terminates cleanly on closed mirror loops', () => {
    const grid = blankGrid();
    grid[0]![1] = { kind: 'emitter', dir: 2, color: 1 };
    grid[3]![1] = { kind: 'portal', pairId: 0 };
    grid[1]![5] = { kind: 'portal', pairId: 0 };
    grid[4]![5] = { kind: 'target', color: 1 };

    const sim = simulateBoard(grid, []);
    assert.equal(sim.solved, true);
    assert.equal(sim.portalsUsed, 1);

    // Infinite 4-mirror square loop must terminate without hanging
    const loopGrid = blankGrid();
    loopGrid[1]![0] = { kind: 'emitter', dir: 1, color: 2 };
    const loopPieces: PlacedPiece[] = [
      { row: 1, col: 2, kind: 'splitter', orientation: 1 },
      { row: 1, col: 5, kind: 'mirror', orientation: 1 },
      { row: 5, col: 5, kind: 'mirror', orientation: 0 },
      { row: 5, col: 2, kind: 'mirror', orientation: 1 },
    ];
    const loopSim = simulateBoard(loopGrid, loopPieces);
    assert.ok(loopSim.segments.length > 0);
  });

  void it('generates 365 consecutive guaranteed-solvable daily puzzles with non-redundant par', () => {
    let cur = '2026-01-01';
    let blendDays = 0;
    let portalDays = 0;

    for (let i = 0; i < 365; i++) {
      const puzzle = getDailyPuzzle(cur);
      const startSim = simulateBoard(puzzle.grid, []);
      assert.equal(
        startSim.solved,
        false,
        `Daily ${cur} (${puzzle.tier}) was trivially solved with 0 pieces`
      );

      const solvedSim = simulateBoard(puzzle.grid, puzzle.solution);
      assert.equal(
        solvedSim.solved,
        true,
        `Daily ${cur} (${puzzle.tier}) failed to solve with its own solution`
      );
      assert.equal(puzzle.par, puzzle.solution.length);

      if (solvedSim.targets.some((t) => t.required === 3 || t.required === 5 || t.required === 6 || t.required === 7)) {
        blendDays++;
      }
      if (solvedSim.portalsUsed > 0) {
        portalDays++;
      }

      cur = shiftUtcDateString(cur, 1);
    }

    assert.ok(blendDays >= 180, `Expected rich color-blend days, got ${blendDays}`);
    assert.ok(portalDays >= 100, `Expected portal days on Fri-Sun, got ${portalDays}`);
  });

  void it('generates practice puzzles, computes stars/scores, builds share text, and validates custom UGC', () => {
    const p = getPracticePuzzle(42, 'PRISMATIC');
    const sim = simulateBoard(p.grid, p.solution);
    assert.equal(sim.solved, true);

    const { stars, score } = computeStarsAndScore(p.par, p.par, 38_000, 0);
    assert.equal(stars, 3);
    assert.ok(score > 3000);

    const share = buildSpoilerFreeShareText(p, sim, p.par, 38_000, 0, stars, 5, 1, 'prismpulse');
    assert.ok(share.includes('PAR MASTER'));
    assert.ok(share.includes('🔥 5-day streak'));

    const customCheck = validateCustomPuzzle(p.grid, p.solution);
    assert.equal(customCheck.ok, true);
  });
});
