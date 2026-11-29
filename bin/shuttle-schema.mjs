import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';
import { allowedTarget, hostedDevelopment } from '../src/lib/server/shuttle/target.mjs';
import { checkRelease } from './shuttle-release-check.mjs';

const local = process.argv.includes('--local');
if (!allowedTarget() || (local ? hostedDevelopment() : !hostedDevelopment())) throw new Error('Unexpected Shuttle database target');
const revision = local ? 'local' : readFileSync('shuttle-revision.txt', 'utf8').trim();
if (!local && !/^[a-f0-9]{40}$/.test(revision)) throw new Error('Missing release revision');
const db = new PrismaClient();
try {
  const [target] = await db.$queryRaw`SELECT to_regclass('"Settings"') IS NOT NULL AS baseline, ssl, version FROM pg_stat_ssl WHERE pid=pg_backend_pid()`;
  if (!target?.baseline) throw new Error('Expected the existing Meridian development database');
  console.log('Development database TLS:', target.ssl ? target.version : 'unavailable');
  for (const name of ['20261128000000_shuttle_fixtures', '20261128010000_shuttle_etsy_check', '20261128020000_shuttle_catalog', '20261129000000_shuttle_ignored_listing', '20261129010000_shuttle_quick_edit']) {
    const migration = readFileSync('prisma/migrations/' + name + '/migration.sql', 'utf8');
    const statements = migration.replace(/^--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean);
    if (statements.shift() !== 'BEGIN' || statements.pop() !== 'COMMIT') throw new Error('Unexpected migration format');
    await db.$transaction(async tx => {
      for (const sql of statements) {
        if (!/^CREATE (?:TABLE|(?:UNIQUE )?INDEX) IF NOT EXISTS "Shuttle/.test(sql)) throw new Error('Expected additive Shuttle DDL');
        await tx.$executeRawUnsafe(sql);
      }
    });
  }
  await checkRelease(db, revision);
  await db.shuttleDeployment.upsert({ where: { id: revision }, create: { id: revision }, update: { checkedAt: new Date() } });
  console.log('Fixture sign-in, preview, apply, notification and read-back passed for', revision);
  console.log('Separate development Etsy consent:', (await db.shuttleEtsyConnection.count()) ? 'present' : 'pending');
} finally { await db.$disconnect(); }
