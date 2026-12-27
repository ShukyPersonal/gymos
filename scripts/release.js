const { execFileSync } = require('node:child_process');

function command(bin, ...args) {
  return execFileSync(bin, args, { encoding: 'utf8' }).trim();
}

// Only a push run tests the final main commit. A pull request can test a
// different merge commit, and a workflow can succeed with skipped jobs.
function requireChecks(sha, api) {
  for (const [workflow, step] of [
    ['ci.yml', 'Unit tests'],
    ['boot-smoke.yml', 'Workout journeys on API 37'],
  ]) {
    const path = 'actions/workflows/' + workflow + '/runs';
    const [run] = api(path + '?event=push&branch=main&head_sha=' + sha + '&per_page=1').workflow_runs;
    if (!run || run.head_sha !== sha || run.head_branch !== 'main' || run.event !== 'push' ||
        run.status !== 'completed' || run.conclusion !== 'success') {
      throw new Error('No passing main run for ' + workflow + ' at ' + sha);
    }
    const { jobs } = api('actions/runs/' + run.id + '/attempts/' + run.run_attempt + '/jobs');
    if (!jobs.some(job => job.conclusion === 'success' &&
        job.steps.some(s => s.name === step && s.conclusion === 'success'))) {
      throw new Error('Missing successful step ' + step);
    }
  }
  if (api('commits/main').sha !== sha) throw new Error('GitHub main has changed');
}

function release(mode, message, run = command) {
  if (!['check', 'update', 'build'].includes(mode) || (mode === 'update' && !message?.trim())) {
    throw new Error('Use check, update with a release message, or build');
  }
  if (mode !== 'check' && run('git', 'branch', '--show-current') !== 'main') {
    throw new Error('Release from main only');
  }
  const sha = run('git', 'rev-parse', 'HEAD');
  requireChecks(sha, path => JSON.parse(run('gh', 'api', 'repos/{owner}/{repo}/' + path)));
  if (run('git', 'status', '--porcelain') || run('git', 'rev-parse', 'HEAD') !== sha) {
    throw new Error('Release requires an unchanged, clean checkout');
  }
  if (mode === 'check') return;
  if (require('../app.json').expo.owner === 'your-expo-account') {
    throw new Error('Configure an Expo project before releasing');
  }
  const args = mode === 'build'
    ? ['build', '--profile', 'preview', '--no-wait']
    : ['update', '--branch', 'production', '--environment', 'preview', '--message', message];
  execFileSync('npx', ['eas-cli', ...args, '--platform', 'android', '--non-interactive'], { stdio: 'inherit' });
}

if (require.main === module) release(process.argv[2], process.argv[3]);
module.exports = { release, requireChecks };
