import { readFileSync } from 'node:fs';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '$lib/db';
import { allowedTarget, hostedDevelopment } from '$lib/server/shuttle/target.mjs';

export const GET: RequestHandler = async () => {
  if (!allowedTarget()) return new Response(null, { status: 404 });
  const headers = { 'cache-control': 'no-store' };
  try {
    const revision = hostedDevelopment() ? readFileSync('shuttle-revision.txt', 'utf8').trim() : 'local';
    const [deployment, receipt] = await Promise.all([
      db.shuttleDeployment.findUnique({ where: { id: revision }, select: { checkedAt: true } }),
      db.shuttlePreview.findFirst({ where: { workspace: 'release-smoke-' + revision, readAt: { not: null }, appliedAt: { not: null } }, select: { id: true } })
    ]);
    const ready = Boolean(deployment && receipt);
    return json({ ready, revision, fixtureReceipt: Boolean(receipt) }, { status: ready ? 200 : 503, headers });
  } catch {
    return json({ ready: false }, { status: 503, headers });
  }
};
