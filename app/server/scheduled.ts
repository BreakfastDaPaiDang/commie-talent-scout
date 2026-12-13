import { generateScheduledMemberMonthlyFollowUps } from './member-monthly-follow-ups.ts';
import { runTaskNotifications } from './task-notifications.ts';
import { generateScheduledArchiveFollowUps } from './archive-follow-ups.ts';
import { type Env } from './types.ts';
import { cleanupJournal } from './mcp-journal.ts';
import { cleanupImages } from './images.ts';
import { cleanupMaterials } from './materials.ts';

export async function scheduled(_event: ScheduledController, env: Env) {
  await cleanupJournal(env);
  await generateScheduledArchiveFollowUps(env);
  await generateScheduledMemberMonthlyFollowUps(env);
  await runTaskNotifications(env, 'overdue');
  await runTaskNotifications(env, 'due');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM observation_drafts WHERE updated_at<?').bind(
      new Date(Date.now() - 30 * 86400000).toISOString(),
    ),
    env.DB.prepare('DELETE FROM reading_deliveries WHERE expires_at<?').bind(new Date().toISOString()),
    env.DB.prepare('DELETE FROM archive_reading_deliveries WHERE expires_at<?').bind(new Date().toISOString()),
    env.DB.prepare('DELETE FROM tag_maintenance_previews WHERE expires_at<?').bind(new Date().toISOString()),
    env.DB.prepare('DELETE FROM auth_rates WHERE expires_at<?').bind(Math.floor(Date.now() / 1000)),
    env.DB.prepare('DELETE FROM credentials WHERE expires_at<? OR revoked_at<?').bind(
      new Date(Date.now() - 86400000).toISOString(),
      new Date(Date.now() - 86400000).toISOString(),
    ),
  ]);
  await cleanupImages(env);
  await cleanupMaterials(env);
}
