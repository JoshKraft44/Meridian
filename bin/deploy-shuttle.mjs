import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { development as target, hostedDevelopment } from '../src/lib/server/shuttle/target.mjs';

const branch = 'codex/shuttle-cloud-setup';
const git = args => execFileSync('git', args, { encoding: 'utf8' }).trim();
if (git(['branch','--show-current']) !== branch || !hostedDevelopment() || !process.env.RAILWAY_TOKEN) throw new Error('Expected Shuttle development branch and Railway bindings');
const sha = git(['rev-parse','HEAD']);
if (git(['ls-remote','--heads','origin','refs/heads/' + branch]).split(/\s+/)[0] !== sha) throw new Error('Push the current branch before deploying');
if (git(['status','--porcelain','--untracked-files=normal'])) throw new Error('Review and commit pending changes first');
const variables = { p: target.project, e: target.environment, s: target.service };
async function railway(query, values) {
  const response = await fetch('https://backboard.railway.com/graphql/v2', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Project-Access-Token': process.env.RAILWAY_TOKEN },
    body: JSON.stringify({ query, variables: values })
  });
  const result = await response.json();
  if (!response.ok || result.errors) throw new Error('Railway request failed: ' + (result.errors?.map(e => e.message).join(', ') ?? response.status));
  return result.data;
}
const serviceFields = 'serviceName preDeployCommand healthcheckPath healthcheckTimeout startCommand buildCommand domains{serviceDomains{domain}}';
const data = await railway(`query($p:String!,$e:String!,$s:String!){
  projectToken{projectId environmentId}
  serviceInstance(environmentId:$e,serviceId:$s){${serviceFields}}
  variables(projectId:$p,environmentId:$e,serviceId:$s)
}`, variables);
const token = data.projectToken, service = data.serviceInstance, vars = data.variables;
if (token?.projectId !== target.project || token.environmentId !== target.environment || service?.serviceName !== 'shuttle-dev' ||
  !service.domains.serviceDomains.some(d => d.domain === target.host) || vars?.DISABLE_SCHEDULER !== 'true' ||
  vars.PUBLIC_APP_URL !== 'https://' + target.host || new URL(vars.DATABASE_URL).hostname !== target.database) throw new Error('Railway development target could not be verified');
const settings = { buildCommand: 'npx prisma generate && npm run build', startCommand: 'node build',
  preDeployCommand: ['node bin/shuttle-schema.mjs'], healthcheckPath: '/api/shuttle/health', healthcheckTimeout: 120 };
const settingsMatch = instance => Object.entries(settings).every(([key,value]) => JSON.stringify(instance[key]) === JSON.stringify(value));
if (!settingsMatch(service)) {
  const args = { e: target.environment, s: target.service };
  await railway('mutation($e:String!,$s:String!,$input:ServiceInstanceUpdateInput!){serviceInstanceUpdate(environmentId:$e,serviceId:$s,input:$input)}',
    { ...args, input: settings });
  const updated = await railway(`query($e:String!,$s:String!){serviceInstance(environmentId:$e,serviceId:$s){${serviceFields}}}`, args);
  if (!settingsMatch(updated.serviceInstance)) throw new Error('Development service settings have not applied');
}
const temp = mkdtempSync(join(tmpdir(), 'shuttle-upload-'));
try {
  const stage = join(temp, 'source'), archive = join(temp, 'source.tar');
  mkdirSync(stage);
  git(['archive','--format=tar','--output=' + archive,sha]);
  execFileSync('tar', ['--exclude=.railway','--exclude=.env*','-xf',archive,'-C',stage]);
  if (existsSync(join(stage, '.railway'))) throw new Error('Unexpected production Railway configuration');
  writeFileSync(join(stage,'shuttle-revision.txt'), sha + '\n');
  console.log('Deploying', sha, 'to development / shuttle-dev');
  execFileSync(process.env.SHUTTLE_RAILWAY_CLI || 'railway', ['up','--project',target.project,'--environment',target.environment,'--service',target.service,'--detach','--message','Shuttle fixtures ' + sha], { cwd: stage, stdio: 'inherit' });
} finally { rmSync(temp, { recursive: true, force: true }); }
