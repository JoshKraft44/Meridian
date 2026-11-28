import { db } from '$lib/db';

export async function getSettings() {
  const where = { id: 'singleton' };
  const settings = await db.settings.findUnique({ where });
  if (settings) return settings;
  await db.settings.createMany({ data: where, skipDuplicates: true });
  return db.settings.findUniqueOrThrow({ where });
}
