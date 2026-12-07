#!/usr/bin/env node
// Run expo-doctor. The Notifee package is archived, and doctor reports it as
// unmaintained. That warning is expected. Any other failing check still fails CI.
const { spawnSync } = require('child_process');

const NOTIFEE = '@notifee/react-native';
const DIRECTORY_CHECK = 'Validate packages against React Native Directory package metadata';

function stripAnsi(text) {
  return String(text || '').replace(/\u001b\[[0-9;]*m/g, '');
}

function evaluateDoctorOutput(text, exitCode) {
  if (!exitCode) return { ok: true, reason: 'passed' };
  const clean = stripAnsi(text);
  const checks = clean.split(/^✖ /m).slice(1);
  if (checks.length === 0) {
    return { ok: false, reason: 'expo-doctor failed without a recognized check' };
  }
  for (const check of checks) {
    const title = check.split('\n')[0].trim();
    if (title !== DIRECTORY_CHECK) {
      return { ok: false, reason: title };
    }
    const unmaintained = [...check.matchAll(/Unmaintained:\s*(\S+)/g)].map(match => match[1]);
    if (unmaintained.length !== 1 || unmaintained[0] !== NOTIFEE) {
      return { ok: false, reason: `directory check is not limited to ${NOTIFEE}` };
    }
    if (/No metadata available:|Untested on New Architecture:/.test(check)) {
      return { ok: false, reason: 'directory check reported more than the Notifee unmaintained warning' };
    }
  }
  return { ok: true, reason: 'only the known Notifee unmaintained warning' };
}

function main() {
  const result = spawnSync('npx', ['--yes', 'expo-doctor@1.21.8'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output = `${result.stdout || ''}${result.stderr || ''}`;
  process.stdout.write(output);
  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }
  const verdict = evaluateDoctorOutput(output, result.status);
  if (!verdict.ok) {
    console.error(`expo-doctor failed: ${verdict.reason}`);
    process.exit(result.status || 1);
  }
  if (result.status) console.log(`CI note: ${verdict.reason}`);
}

if (require.main === module) main();

module.exports = { evaluateDoctorOutput, DIRECTORY_CHECK, NOTIFEE };
