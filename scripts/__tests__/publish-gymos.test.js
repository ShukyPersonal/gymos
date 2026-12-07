const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const {
  isPrivate,
  findingsInText,
  sanitizeText,
  scanFiles,
  stagePublicTree,
} = require('../publish-gymos');

function host(parts) {
  return parts.join('.');
}

describe('publish-gymos', () => {
  test('private operator files are not part of the public tree', () => {
    expect(isPrivate('HANDOFF.md')).toBe(true);
    expect(isPrivate('.claude/settings.json')).toBe(true);
    expect(isPrivate('.github/workflows/publish-gymos.yml')).toBe(true);
    expect(isPrivate('scripts/push-gymos.sh')).toBe(true);
    expect(isPrivate('.github/workflows/ci.yml')).toBe(false);
    expect(isPrivate('src/storage.js')).toBe(false);
    expect(isPrivate('README.md')).toBe(false);
  });

  test('flags script urls, spreadsheet urls, deployment ids, project ids, and the expo owner', () => {
    const scriptUrl = `https://${host(['script', 'google', 'com'])}/macros/s/exec`;
    const sheetUrl = `https://${host(['docs', 'google', 'com'])}/spreadsheets/d/${'a'.repeat(20)}`;
    const deployment = 'AKfycb' + 'abcdefghij1234';
    const projectUrl = `https://u.expo.dev/${['11111111', '1111', '1111', '1111', '111111111111'].join('-')}`;
    const projectField = `"projectId": "${['22222222', '2222', '2222', '2222', '222222222222'].join('-')}"`;
    const ownerField = `"owner": "${'ashuky'}"`;

    expect(findingsInText(scriptUrl)).toContain('apps-script-url');
    expect(findingsInText(sheetUrl)).toContain('spreadsheet-url');
    expect(findingsInText(`const id = '${deployment}'`)).toContain('apps-script-deployment');
    expect(findingsInText(projectUrl)).toContain('expo-project-url');
    expect(findingsInText(projectField)).toContain('eas-project-id');
    expect(findingsInText(ownerField)).toContain('expo-owner');
  });

  test('sanitize removes the values the private repo keeps', () => {
    const uuid = ['11111111', '2222', '3333', '4444', '555555555555'].join('-');
    const raw = [
      `https://${host(['script', 'google', 'com'])}/macros/s/${'AKfycb' + 'abcdefghij1234'}/exec`,
      `const WORKOUTS_SS_ID = '${'1'.repeat(30)}';`,
      `"owner": "${'ashuky'}"`,
      `"projectId": "${uuid}"`,
      `https://u.expo.dev/${uuid}`,
      `https://${host(['docs', 'google', 'com'])}/spreadsheets/d/${'a'.repeat(20)}`,
      '"package": "com.ashuky.gymcoachapp"',
    ].join('\n');
    const cleaned = sanitizeText(raw);
    expect(findingsInText(cleaned)).toEqual([]);
    expect(cleaned).toContain('https://example.com/apps-script');
    expect(cleaned).toContain("const WORKOUTS_SS_ID = 'YOUR.SPREADSHEET.ID'");
    expect(cleaned).toContain('"owner": "your-expo-account"');
    expect(cleaned).toContain('your-eas-project-id');
    expect(cleaned).toContain('/d/YOUR.SPREADSHEET.ID');
    expect(cleaned).toContain('com.ashuky.gymcoachapp');
  });

  test('allows the public placeholders, the application id, and example webhooks', () => {
    const sample = [
      '"owner": "your-expo-account"',
      '"projectId": "your-eas-project-id"',
      'https://u.expo.dev/your-eas-project-id',
      '"package": "com.ashuky.gymcoachapp"',
      'https://example.com/workouts',
      "getProperty('WORKOUTS_SS_ID')",
    ].join('\n');
    expect(findingsInText(sample)).toEqual([]);
  });

  test('staging drops private files and the scanner sees a secret in a kept file', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gymos-src-'));
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'gymos-out-'));
    fs.writeFileSync(path.join(root, 'HANDOFF.md'), 'operator notes');
    fs.writeFileSync(path.join(root, 'README.md'), '# Gymos\n');
    fs.mkdirSync(path.join(root, 'src'));
    const leaked = `https://${host(['script', 'google', 'com'])}/macros/s/exec`;
    fs.writeFileSync(path.join(root, 'src/storage.js'), `export const URL = '${leaked}';\n`);

    const files = ['HANDOFF.md', 'README.md', 'src/storage.js'];
    expect(scanFiles(root, files).map(hit => hit.file)).toEqual(['src/storage.js']);
    const published = stagePublicTree(root, out, files);
    expect(published).toEqual(['README.md', 'src/storage.js']);
    expect(fs.existsSync(path.join(out, 'HANDOFF.md'))).toBe(false);
    const staged = fs.readFileSync(path.join(out, 'src/storage.js'), 'utf8');
    expect(findingsInText(staged)).toEqual([]);
    expect(staged).toContain('https://example.com/apps-script');
    expect(staged).not.toContain(host(['script', 'google', 'com']));
  });

  test('this repo passes the publish check', () => {
    const result = spawnSync(process.execPath, ['scripts/publish-gymos.js', '--check'], {
      cwd: path.join(__dirname, '../..'),
      encoding: 'utf8',
    });
    expect(result.stdout + result.stderr).toMatch(/Clean/);
    expect(result.status).toBe(0);
  });
});
