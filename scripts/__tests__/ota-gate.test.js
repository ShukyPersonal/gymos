const { gate, requireSuccessfulJob } = require('../ota-gate');

function apiFor(change = {}) {
  return path => {
    if (path.endsWith('commits/main')) return { sha: change.main || 'abc' };
    if (path.includes('/attempts/') && path.endsWith('/jobs')) {
      const attempt = Number(path.split('/attempts/')[1].split('/')[0]);
      const isCi = path.includes('/1/');
      const name = isCi ? 'test' : 'boot-smoke';
      const step = isCi ? 'Unit tests' : 'Workout journeys on API 37';
      const latest = isCi ? (change.ciAttempt || 1) : (change.androidAttempt || 3);
      const conclusion = attempt === latest && !(change.failLatest && !isCi) ? 'success' : 'failure';
      const stepConclusion = change.skip && !isCi ? 'skipped' : conclusion;
      return {
        jobs: [{
          name,
          conclusion: change.jobFail && !isCi ? 'failure' : conclusion,
          steps: [{ name: step, conclusion: stepConclusion }],
        }],
      };
    }
    if (path.endsWith('/jobs')) {
      throw new Error('gate must query jobs for a specific attempt');
    }
    const isCi = path.includes('ci.yml');
    const run = {
      id: isCi ? 1 : 2,
      run_attempt: isCi ? (change.ciAttempt || 1) : (change.androidAttempt || 3),
      head_sha: 'abc',
      head_branch: 'main',
      event: 'push',
      status: 'completed',
      conclusion: 'success',
    };
    if (!isCi) Object.assign(run, change.android);
    if (isCi) Object.assign(run, change.ci);
    return { workflow_runs: change.missing ? [] : [run] };
  };
}

test('accepts a rerun whose latest attempt succeeded', () => {
  expect(gate('abc', apiFor())).toEqual({
    ci: { id: 1, attempt: 1 },
    android: { id: 2, attempt: 3 },
  });
});

test('reads jobs from the latest attempt rather than the first failure', () => {
  const seen = [];
  const api = path => {
    seen.push(path);
    return apiFor()(path);
  };
  requireSuccessfulJob('abc', 'boot-smoke.yml', 'boot-smoke', api);
  expect(seen.some(path => path.includes('/attempts/3/jobs'))).toBe(true);
  expect(seen.some(path => path.includes('/attempts/1/jobs'))).toBe(false);
});

test.each([
  { missing: true },
  { android: { conclusion: 'failure' } },
  { android: { event: 'pull_request' } },
  { failLatest: true },
  { jobFail: true },
  { skip: true },
  { main: 'new' },
])('refuses the gate when checks are invalid %j', change => {
  expect(() => gate('abc', apiFor(change))).toThrow();
});
