const { execFileSync } = require('node:child_process');
const { requireChecks } = require('./release');

function command(bin, ...args) {
  return execFileSync(bin, args, { encoding: 'utf8' }).trim();
}

function githubApi(path, run = command) {
  return JSON.parse(run('gh', 'api', 'repos/{owner}/{repo}/' + path));
}

// Use the latest attempt of the main push run. A rerun keeps the same run id
// and increments run_attempt; earlier failed attempts must not block a later
// successful attempt.
function requireSuccessfulJob(sha, workflow, jobName, api) {
  const path = 'actions/workflows/' + workflow + '/runs?event=push&branch=main&head_sha=' +
    sha + '&per_page=1';
  const [run] = api(path).workflow_runs;
  if (!run || run.head_sha !== sha || run.head_branch !== 'main' || run.event !== 'push' ||
      run.status !== 'completed' || run.conclusion !== 'success') {
    throw new Error('No successful ' + workflow + ' run for commit ' + sha + '.');
  }
  const attempt = run.run_attempt;
  if (!attempt) {
    throw new Error('Missing run_attempt for ' + workflow + ' run ' + run.id + '.');
  }
  const { jobs } = api('actions/runs/' + run.id + '/attempts/' + attempt + '/jobs');
  if (!jobs.some(job => job.name === jobName && job.conclusion === 'success')) {
    throw new Error('Workflow ' + workflow + ' run ' + run.id + ' attempt ' + attempt +
      ' has no successful job ' + jobName + ' for commit ' + sha + '.');
  }
  return { id: run.id, attempt };
}

function gate(sha, api) {
  const ci = requireSuccessfulJob(sha, 'ci.yml', 'test', api);
  const android = requireSuccessfulJob(sha, 'boot-smoke.yml', 'boot-smoke', api);
  requireChecks(sha, api);
  return { ci, android };
}

function runGate(sha = process.env.GITHUB_SHA, run = command) {
  if (!sha) sha = run('git', 'rev-parse', 'HEAD');
  const api = path => githubApi(path, run);
  const result = gate(sha, api);
  if (run('git', 'rev-parse', 'HEAD') !== sha) {
    throw new Error('Checked out commit does not match ' + sha);
  }
  if (run('git', 'status', '--porcelain')) {
    throw new Error('Release requires an unchanged, clean checkout');
  }
  console.log('ci.yml job test succeeded on ' + sha +
    ' (run ' + result.ci.id + ' attempt ' + result.ci.attempt + ').');
  console.log('boot-smoke.yml job boot-smoke succeeded on ' + sha +
    ' (run ' + result.android.id + ' attempt ' + result.android.attempt + ').');
  console.log('qa:check passed for ' + sha + '.');
  return result;
}

if (require.main === module) {
  try {
    runGate();
  } catch (error) {
    console.error(error.message || error);
    process.exit(1);
  }
}

module.exports = { gate, requireSuccessfulJob, runGate };
