export const GRID_SIZE = 7;

export type Dir = 0 | 1 | 2 | 3; // 0=N, 1=E, 2=S, 3=W

export type PrimaryColor = 1 | 2 | 4; // 1=Coral(R), 2=Cyan(C), 4=Gold(G)
export type ColorMask = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type ColorInfo = {
  mask: ColorMask;
  name: string;
  hex: string;
  coreHex: string;
  glowRgba: string;
  symbol: string;
  emoji: string;
  components: readonly PrimaryColor[];
};

export const COLOR_TABLE: Record<ColorMask, ColorInfo> = {
  1: {
    mask: 1,
    name: 'Coral',
    hex: '#FF4D6D',
    coreHex: '#FFD6DF',
    glowRgba: 'rgba(255, 77, 109, 0.72)',
    symbol: '▲',
    emoji: '🟥',
    components: [1],
  },
  2: {
    mask: 2,
    name: 'Cyan',
    hex: '#22D3EE',
    coreHex: '#CFFAFE',
    glowRgba: 'rgba(34, 211, 238, 0.72)',
    symbol: '●',
    emoji: '🟦',
    components: [2],
  },
  3: {
    mask: 3,
    name: 'Violet',
    hex: '#C084FC',
    coreHex: '#F3E8FF',
    glowRgba: 'rgba(192, 132, 252, 0.78)',
    symbol: '★',
    emoji: '🟪',
    components: [1, 2],
  },
  4: {
    mask: 4,
    name: 'Gold',
    hex: '#FACC15',
    coreHex: '#FEF9C3',
    glowRgba: 'rgba(250, 204, 21, 0.72)',
    symbol: '◆',
    emoji: '🟨',
    components: [4],
  },
  5: {
    mask: 5,
    name: 'Amber',
    hex: '#FB923C',
    coreHex: '#FFEDD5',
    glowRgba: 'rgba(251, 146, 60, 0.78)',
    symbol: '❖',
    emoji: '🟧',
    components: [1, 4],
  },
  6: {
    mask: 6,
    name: 'Emerald',
    hex: '#34D399',
    coreHex: '#D1FAE5',
    glowRgba: 'rgba(52, 211, 153, 0.78)',
    symbol: '⬢',
    emoji: '🟩',
    components: [2, 4],
  },
  7: {
    mask: 7,
    name: 'Prism',
    hex: '#F8FAFC',
    coreHex: '#FFFFFF',
    glowRgba: 'rgba(248, 250, 252, 0.85)',
    symbol: '✦',
    emoji: '⬜',
    components: [1, 2, 4],
  },
};

export type FixedCell =
  | { kind: 'empty' }
  | { kind: 'wall' }
  | { kind: 'emitter'; dir: Dir; color: PrimaryColor }
  | { kind: 'target'; color: ColorMask }
  | { kind: 'portal'; pairId: 0 | 1 };

export type PieceKind = 'mirror' | 'splitter';
export type Orientation = 0 | 1; // 0 = '/', 1 = '\'

export type PlacedPiece = {
  row: number;
  col: number;
  kind: PieceKind;
  orientation: Orientation;
};

export type DifficultyTier =
  | 'CHILL'
  | 'BRIGHT'
  | 'SPECTRUM'
  | 'REFRACT'
  | 'PORTAL'
  | 'PRISMATIC'
  | 'MASTER';

export type PuzzleMode = 'daily' | 'archive' | 'practice' | 'custom';

export type PuzzleDefinition = {
  id: string;
  mode: PuzzleMode;
  dayNumber: number;
  dateStr: string;
  title: string;
  subtitle: string;
  tier: DifficultyTier;
  par: number;
  grid: FixedCell[][];
  /** Verified optimal solution pieces — used for progressive Hints & generator guarantees. */
  solution: PlacedPiece[];
  author?: string;
};

export type BeamSegment = {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
  colorMask: ColorMask;
};

export type TargetStatus = {
  row: number;
  col: number;
  required: ColorMask;
  received: number; // 0..7
  lit: boolean;
  contaminated: boolean; // received includes a bit NOT in required
};

export type ImpactSpark = {
  row: number;
  col: number;
  dir: Dir;
  colorMask: ColorMask;
};

export type SimulationResult = {
  segments: BeamSegment[];
  targets: TargetStatus[];
  litCount: number;
  totalTargets: number;
  solved: boolean;
  portalsUsed: number;
  reflections: number;
  splits: number;
  impacts: ImpactSpark[];
  cellBeamMasks: number[][];
};

export type PlayerStats = {
  username: string;
  snoovatarUrl: string;
  streak: number;
  bestStreak: number;
  totalSolved: number;
  parMasters: number;
  lastSolvedDate: string;
};

export type LeaderboardEntry = {
  username: string;
  snoovatarUrl: string;
  piecesUsed: number;
  elapsedMs: number;
  stars: 1 | 2 | 3;
  hintsUsed: number;
  streak: number;
  score: number;
};

export type HeatmapData = {
  totalSolvers: number;
  parMasterCount: number;
  /** Key: "r,c" -> number of solvers who placed a piece there */
  cellCounts: Record<string, number>;
  /** Distribution of piece counts: pieces -> count */
  pieceDist: Record<string, number>;
};

export type InitPayload = {
  postId: string;
  subredditName: string;
  todayStr: string;
  dayNumber: number;
  postMode: 'daily' | 'custom';
  activePuzzle: PuzzleDefinition;
  archiveSummaries: ArchiveSummary[];
  player: PlayerStats;
  alreadySolved: SolveRecord | null;
  leaderboard: LeaderboardEntry[];
  playerRank: number | null;
  heatmap: HeatmapData;
  communityPuzzles: CustomPuzzleSummary[];
};

export type ArchiveSummary = {
  id: string;
  dateStr: string;
  dayNumber: number;
  tier: DifficultyTier;
  par: number;
  title: string;
  solved: boolean;
};

export type CustomPuzzleSummary = {
  id: string;
  title: string;
  author: string;
  par: number;
  solvers: number;
  postUrl?: string;
};

export type SolveRecord = {
  puzzleId: string;
  piecesUsed: number;
  elapsedMs: number;
  hintsUsed: number;
  stars: 1 | 2 | 3;
  score: number;
  placements: PlacedPiece[];
};

export type SubmitSolveRequest = {
  puzzleId: string;
  mode: PuzzleMode;
  dateStr: string;
  placements: PlacedPiece[];
  elapsedMs: number;
  hintsUsed: number;
};

export type SubmitSolveResponse = {
  ok: true;
  verified: boolean;
  stars: 1 | 2 | 3;
  score: number;
  isNewBest: boolean;
  player: PlayerStats;
  leaderboard: LeaderboardEntry[];
  playerRank: number | null;
  heatmap: HeatmapData;
  shareText: string;
};

export type ShareCommentRequest = {
  puzzleId: string;
  text: string;
};

export type ShareCommentResponse = {
  ok: boolean;
  commentUrl?: string;
  message: string;
};

export type ForgePublishRequest = {
  title: string;
  grid: FixedCell[][];
  solution: PlacedPiece[];
};

export type ForgePublishResponse = {
  ok: boolean;
  puzzleId?: string;
  postUrl?: string;
  message: string;
};
