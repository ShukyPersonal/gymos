const { release } = require('../release');

function checkout(change = {}) {
  return (bin, verb, path) => {
    if (bin === 'git') {
      return { branch: 'main', 'rev-parse': 'abc', status: '', ...change.git }[verb];
    }
    if (path.endsWith('commits/main')) return JSON.stringify({ sha: change.main || 'abc' });
    if (path.endsWith('/jobs')) {
      const name = path.includes('/1/') ? 'Unit tests' : 'Workout journeys on API 37';
      const conclusion = change.skip && name.startsWith('Workout') ? 'skipped' : 'success';
      return JSON.stringify({ jobs: [{ conclusion: 'success', steps: [{ name, conclusion }] }] });
    }
    const run = {
      id: path.includes('ci.yml') ? 1 : 2, run_attempt: 3, head_sha: 'abc',
      head_branch: 'main', event: 'push', status: 'completed', conclusion: 'success',
    };
    if (run.id === 2) Object.assign(run, change.android);
    if (run.id === 1) Object.assign(run, change.ci);
    return JSON.stringify({ workflow_runs: change.missing ? [] : [run] });
  };
}

test('check only accepts both passing workflows on the current main commit', () => {
  expect(() => release('check', null, checkout())).not.toThrow();
});

test.each([
  { missing: true }, { android: { head_sha: 'old' } }, { android: { event: 'pull_request' } },
  { android: { conclusion: 'failure' } }, { android: { status: 'in_progress' } },
  { ci: { conclusion: 'failure' } }, { skip: true }, { main: 'new' }, { git: { status: ' M App.js' } },
])('refuses a release when checks are invalid %j', change => {
  expect(() => release('check', null, checkout(change))).toThrow();
});

test.each(['build', 'update'])('%s refuses a feature branch', mode => {
  expect(() => release(mode, 'message', checkout({ git: { branch: 'feature' } }))).toThrow('main only');
});
