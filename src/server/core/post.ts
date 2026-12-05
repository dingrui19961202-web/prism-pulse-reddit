import { context, reddit } from '@devvit/web/server';
import { getDailyPuzzle, getUtcDateString } from '../../shared/generator.ts';

export const createDailyPost = async (dateOverride?: string) => {
  const dateStr = dateOverride ?? getUtcDateString();
  const puzzle = getDailyPuzzle(dateStr, 'daily');
  const subredditName = context.subredditName;

  return await reddit.submitCustomPost({
    subredditName,
    title: `⚡ Prism Pulse #${puzzle.dayNumber}: "${puzzle.title}" (${puzzle.tier} · Par ${puzzle.par})`,
    postData: {
      mode: 'daily',
      dateStr,
      dayNumber: puzzle.dayNumber,
    },
  });
};

export const createCustomPuzzlePost = async (opts: {
  puzzleId: string;
  title: string;
  author: string;
  par: number;
}) => {
  const subredditName = context.subredditName;
  return await reddit.submitCustomPost({
    subredditName,
    title: `🔮 Prism Pulse UGC: "${opts.title}" by u/${opts.author} (Par ${opts.par})`,
    postData: {
      mode: 'custom',
      customPuzzleId: opts.puzzleId,
    },
  });
};
