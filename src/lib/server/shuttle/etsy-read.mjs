import { setTimeout as delay } from 'node:timers/promises';

/** @param {string} url @param {Record<string, string>} headers */
export async function etsyRead(url, headers) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(12000) });
    if (response.status !== 429 || attempt >= 4 || response.headers.get('x-remaining-today') === '0') return response;
    const retry = response.headers.get('retry-after');
    const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : 0;
    const timestamp = retry && !/^\d+$/.test(retry) ? Date.parse(retry) : 0;
    const wait = Math.max(seconds * 1000, (timestamp || 0) - Date.now(), attempt * 1000);
    if (wait > 10000) return response;
    await response.body?.cancel();
    await delay(wait + 100);
  }
}
