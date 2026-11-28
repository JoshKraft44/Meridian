export const development = {
  project: '768bf79b-04cb-4d1d-87f4-dbe351794d98',
  environment: 'bbafe1ed-3fc1-40da-b026-01d88990114e',
  service: '838adfe1-db66-48f8-ad12-a9a3dd318735',
  host: 'shuttle-dev-development.up.railway.app',
  database: 'postgres-ky4r.railway.internal'
};

export function shuttleRequested(env = process.env) {
  return env.SHUTTLE_FIXTURES === 'true' || env.RAILWAY_SERVICE_ID === development.service || env.RAILWAY_SERVICE_NAME === 'shuttle-dev';
}

export function hostedDevelopment(env = process.env) {
  return env.RAILWAY_PROJECT_ID === development.project && env.RAILWAY_ENVIRONMENT_ID === development.environment &&
    env.RAILWAY_SERVICE_ID === development.service;
}

export function allowedTarget(env = process.env) {
  if (env.DISABLE_SCHEDULER !== 'true') return false;
  try {
    const db = new URL(env.DATABASE_URL ?? '');
    if (!['postgres:', 'postgresql:'].includes(db.protocol)) return false;
    if (hostedDevelopment(env)) return db.hostname === development.database && env.PUBLIC_APP_URL === 'https://' + development.host;
    return !env.RAILWAY_ENVIRONMENT_ID && env.SHUTTLE_FIXTURES === 'true' && db.hostname === '127.0.0.1' &&
      db.port === '55432' && db.pathname === '/shuttle_dev';
  } catch { return false; }
}
