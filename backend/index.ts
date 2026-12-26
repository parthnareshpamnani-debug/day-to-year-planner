import { db, storage, router, json, error, requireAuth } from '@appdeploy/sdk';
import { assistantRoutes, runPlannerReminderJob } from './planner-assistant';
import { chatRoutes } from './planner-chat';
export const plannerReminderJob = runPlannerReminderJob;

type JsonRecord = Record<string, unknown>;
type PlannerRecord = {
  days: Record<string, unknown>;
  studyTree: unknown;
  movementRepeat: unknown;
  overallTasks?: unknown[];
  lifeData?: unknown;
  theme: string;
  updatedAt: string;
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function ownerPrefix(userId: string): string {
  const safeId = userId.replace(/[^A-Za-z0-9_-]/g, '');
  if (!safeId) throw new Error('Invalid signed-in user');
  return 'users/' + safeId + '/images/';
}

function collectImagePaths(
  days: Record<string, unknown>,
  movementRepeat: unknown,
  prefix: string
): string[] {
  const paths = new Set<string>();
  const collect = (moves: unknown) => {
    if (!Array.isArray(moves)) return;
    for (const move of moves) {
      if (isRecord(move) && typeof move.imagePath === 'string' && move.imagePath.startsWith(prefix)) {
        paths.add(move.imagePath);
      }
    }
  };
  for (const day of Object.values(days)) {
    if (isRecord(day)) collect(day.exercises);
  }
  if (isRecord(movementRepeat) && Array.isArray(movementRepeat.pattern)) {
    for (const moves of movementRepeat.pattern) collect(moves);
  }
  return [...paths];
}

export const handler = router({
  ...assistantRoutes,
  ...chatRoutes,
  'GET /api/_healthcheck': [async () => json({ message: 'Success' })],

  'GET /api/planner': [
    requireAuth(),
    async ctx => {
      const userId = ctx.user!.userId;
      const [record] = await db.get<PlannerRecord>('planner_state', [userId], { consistent: true });
      if (!record) return json({ exists: false });
      const prefix = ownerPrefix(userId);
      const paths = collectImagePaths(record.days || {}, record.movementRepeat, prefix);
      const imageUrls: Record<string, string> = {};
      for (let start = 0; start < paths.length; start += 50) {
        const signed = await storage.url(paths.slice(start, start + 50));
        for (const item of signed) imageUrls[item.path] = item.url;
      }
      return json({
        exists: true,
        days: record.days || {},
        studyTree: record.studyTree,
        movementRepeat: record.movementRepeat,
        overallTasks: record.overallTasks || [],
        lifeData: record.lifeData || { habits: [], checks: {}, focusSessions: 0 },
        theme: record.theme,
        imageUrls,
        updatedAt: record.updatedAt,
      });
    },
  ],

  'PUT /api/planner': [
    requireAuth(),
    async ctx => {
      if (
        !isRecord(ctx.body) ||
        !isRecord(ctx.body.days) ||
        !isRecord(ctx.body.studyTree)
      ) {
        return error('Planner data is not in the expected format.', 400);
      }
      const repeat = ctx.body.movementRepeat;
      if (repeat != null && (
        !isRecord(repeat) || typeof repeat.startWeek !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(repeat.startWeek) ||
        !Array.isArray(repeat.pattern) || repeat.pattern.length !== 7 ||
        !repeat.pattern.every(Array.isArray) || !isRecord(repeat.customizedWeeks)
      )) return error('Weekly movement settings are not in the expected format.', 400);
      const theme = ctx.body.theme === 'dark' ? 'dark' : 'light';
      const record: PlannerRecord = {
        days: ctx.body.days,
        studyTree: ctx.body.studyTree,
        movementRepeat: repeat ?? null,
        overallTasks: Array.isArray(ctx.body.overallTasks) ? ctx.body.overallTasks.slice(0, 1000) : [],
        lifeData: isRecord(ctx.body.lifeData) ? ctx.body.lifeData : { habits: [], checks: {}, focusSessions: 0 },
        theme,
        updatedAt: new Date().toISOString(),
      };
      const size = new TextEncoder().encode(JSON.stringify(record)).byteLength;
      if (size > 245 * 1024)
        return error('Planner data is too large to sync.', 413);
      const id = ctx.user!.userId;
      const [previous] = await db.get<PlannerRecord>('planner_state', [id], { consistent: true });
      if (previous && ctx.body.expectedUpdatedAt !== previous.updatedAt)
        return error('Your cloud planner changed. Export a backup and reload before saving.', 409);
      record.updatedAt = new Date(Math.max(Date.now(), (Date.parse(previous?.updatedAt || '') || 0) + 1)).toISOString();
      try {
        if (previous) {
          const [saved] = await db.tx.update('planner_state', [{
            id, if: { updatedAt: previous.updatedAt }, record,
          }], { patch: true });
          if (!saved) return error('Your cloud planner changed. Reload before saving.', 409);
        } else {
          const [created] = await db.tx.add('planner_state', [{ id, ...record }]);
          if (!created) return error('Your cloud planner changed. Reload before saving.', 409);
        }
      } catch { return error('Planner changes could not be saved.', 503); }
      return json({ saved: true, updatedAt: record.updatedAt });
    },
  ],

  'POST /api/planner/image': [
    requireAuth(),
    async ctx => {
      if (!isRecord(ctx.body) || typeof ctx.body.imageData !== 'string') {
        return error('Choose an exercise image to upload.', 400);
      }
      const match = ctx.body.imageData.match(
        /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/
      );
      if (!match) return error('Exercise image format is not supported.', 400);
      if (match[2].length > 700_000)
        return error('Exercise image is too large.', 413);
      const contentType = match[1];
      const extension =
        contentType === 'image/png'
          ? 'png'
          : contentType === 'image/webp'
            ? 'webp'
            : 'jpg';
      const path =
        ownerPrefix(ctx.user!.userId) +
        Date.now().toString(36) +
        '-' +
        Math.random().toString(36).slice(2, 10) +
        '.' +
        extension;
      const [stored] = await storage.write([
        {
          path,
          content: match[2],
          contentType,
        },
      ]);
      if (!stored) return error('Exercise image could not be saved.', 503);
      const [signed] = await storage.url([path]);
      if (!signed?.url)
        return error('Exercise image could not be opened.', 503);
      return json({ path, url: signed.url });
    },
  ],
});
