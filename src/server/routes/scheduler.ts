import { Hono } from 'hono';
import { redis } from '@devvit/web/server';
import { getUtcDateString } from '../../shared/generator.ts';
import { createDailyPost } from '../core/post.ts';

export const schedulerRoutes = new Hono();

schedulerRoutes.post('/daily-post', async (c) => {
  const todayStr = getUtcDateString();
  const lockKey = `pp:posted:${todayStr}`;
  const existing = await redis.get(lockKey);
  if (existing) {
    return c.json({ status: 'skipped', reason: 'already posted today', postId: existing }, 200);
  }

  try {
    const post = await createDailyPost(todayStr);
    await redis.set(lockKey, post.id);
    return c.json({ status: 'ok', postId: post.id, dateStr: todayStr }, 200);
  } catch (error) {
    console.error('Scheduled daily post failed:', error);
    return c.json({ status: 'error', message: 'Scheduled daily post failed' }, 500);
  }
});
