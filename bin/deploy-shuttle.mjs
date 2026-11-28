import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { development as target, hostedDevelopment } from '../src/lib/server/shuttle/target.mjs';

const branch = 'codex/shuttle-cloud-setup';
const git = args => execFileSync('git', args, { encoding: 'utf8' }).trim();
if (git(['branch','--show-current']) !== branch || !hostedDevelopment() || !process.env.RAILWAY_TOKEN) throw new Error('Expected Shuttle development branch and Railway bindings');
const sha = git(['rev-parse','HEAD']);
if (git(['ls-remote','--heads','origin','refs/heads/' + branch]).split(/\s+/)[0] !== sha) throw new Error('Push the current branch before deploying');
if (git(['status','--porcelain','--untracked-files=normal'])) throw new Error('Review and commit pending changes first');
const response = await fetch('https://backboard.railway.com/graphql/v2', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'Project-Access-Token': process.env.RAILWAY_TOKEN },
  body: JSON.stringify({ query: `query($p:String!,$e:String!,$s:String!){
    projectToken{projectId environmentId}
    serviceInstance(environmentId:$e,serviceId:$s){serviceName domains{serviceDomains{domain}}}
    variables(projectId:$p,environmentId:$e,serviceId:$s)
  }`, variables: { p: target.project, e: target.environment, s: target.service } })
});
const result = await response.json(), token = result.data?.projectToken, service = result.data?.serviceInstance, vars = result.data?.variables;
if (result.errors || token?.projectId !== target.project || token.environmentId !== target.environment || service?.serviceName !== 'shuttle-dev' ||
  !service.domains.serviceDomains.some(d => d.domain === target.host) || vars?.DISABLE_SCHEDULER !== 'true' ||
  vars.PUBLIC_APP_URL !== 'https://' + target.host || new URL(vars.DATABASE_URL).hostname !== target.database) throw new Error('Railway development target could not be verified');
const temp = mkdtempSync(join(tmpdir(), 'shuttle-upload-'));
try {
  const stage = join(temp, 'source'), archive = join(temp, 'source.tar');
  mkdirSync(stage);
  git(['archive','--format=tar','--output=' + archive,sha]);
  execFileSync('tar', ['--exclude=.railway','--exclude=.env*','-xf',archive,'-C',stage]);
  if (existsSync(join(stage, '.railway'))) throw new Error('Unexpected production Railway configuration');
  copyFileSync(join(stage,'deploy/shuttle/railway.json'), join(stage,'railway.json'));
  writeFileSync(join(stage,'shuttle-revision.txt'), sha + '\n');
  console.log('Deploying', sha, 'to development / shuttle-dev');
  execFileSync(process.env.SHUTTLE_RAILWAY_CLI || 'railway', ['up','--project',target.project,'--environment',target.environment,'--service',target.service,'--detach','--message','Shuttle fixtures ' + sha], { cwd: stage, stdio: 'inherit' });
} finally { rmSync(temp, { recursive: true, force: true }); }
