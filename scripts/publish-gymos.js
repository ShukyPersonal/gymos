#!/usr/bin/env node
// Copy a public portfolio tree. Private-only paths are dropped, and personal
// URLs, spreadsheet ids, the Expo project id, and the Expo owner are replaced
// in everything that is copied. The copy is then scanned; leftovers fail the run.
// The private repo is allowed to keep those values.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const PRIVATE_PATHS = [
  'HANDOFF.md',
  '.claude',
  '.github/workflows/publish-gymos.yml',
  'scripts/push-gymos.sh',
];

const BINARY = /\.(png|jpg|jpeg|gif|webp|mp3|mp4|aac|wav|aab|apk|jar|keystore)$/i;

const PATTERNS = [
  {
    name: 'apps-script-url',
    re: new RegExp('https?://' + ['script', 'google', 'com'].join('\\.'), 'i'),
  },
  {
    name: 'apps-script-deployment',
    re: new RegExp('AKfycb[0-9A-Za-z_\\-]{10,}'),
  },
  {
    name: 'spreadsheet-url',
    re: new RegExp(['docs', 'google', 'com'].join('\\.') + '/spreadsheets/d/[A-Za-z0-9_\\-]{10,}', 'i'),
  },
  {
    name: 'spreadsheet-id-assignment',
    re: /(?:SS_ID|SHEET_ID|SPREADSHEET_ID)\s*[:=]\s*['"][A-Za-z0-9_-]{20,}['"]/,
  },
  {
    name: 'expo-project-url',
    re: /u\.expo\.dev\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  },
  {
    name: 'eas-project-id',
    re: /"projectId"\s*:\s*"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"/i,
  },
  {
    name: 'expo-owner',
    re: /"owner"\s*:\s*"ashuky"/,
  },
];

// Keep the second athlete anonymous in the public example and its filenames.
const SECOND_ATHLETE = ['alo', 'na'].join('');
function anonymous(text) {
  return text.replace(new RegExp(SECOND_ATHLETE, 'gi'), name => name === name.toUpperCase() ? 'PARTNER'
    : name[0] === name[0].toUpperCase() ? 'Partner' : 'partner');
}

function sanitizeText(text) {
  return anonymous(String(text))
    .replace(new RegExp('https?://' + ['script', 'google', 'com'].join('\\.') + "[^\\s'\"`]*", 'gi'), 'https://example.com/apps-script')
    .replace(new RegExp('AKfycb[0-9A-Za-z_\\-]{10,}', 'g'), 'YOUR_APPS_SCRIPT_ID')
    .replace(new RegExp('(' + ['docs', 'google', 'com'].join('\\.') + '/spreadsheets/d/)[A-Za-z0-9_\\-]{10,}', 'gi'), '$1YOUR.SPREADSHEET.ID')
    .replace(/((?:SS_ID|SHEET_ID|SPREADSHEET_ID)\s*=\s*['"])[A-Za-z0-9_-]{20,}(['"])/g, "$1YOUR.SPREADSHEET.ID$2")
    .replace(/u\.expo\.dev\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, 'u.expo.dev/your-eas-project-id')
    .replace(/("projectId"\s*:\s*")[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(")/gi, '$1your-eas-project-id$2')
    .replace(/("owner"\s*:\s*")ashuky(")/g, '$1your-expo-account$2');
}

function isPrivate(file) {
  return PRIVATE_PATHS.some(entry => file === entry || file.startsWith(`${entry}/`));
}

function findingsInText(text) {
  const hits = [];
  for (const pattern of PATTERNS) {
    if (pattern.re.test(text)) hits.push(pattern.name);
  }
  return hits;
}

function trackedFiles(root) {
  const result = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(result.stderr || 'git ls-files failed');
  }
  return result.stdout.split('\0').filter(Boolean);
}

function scanFiles(root, files) {
  const findings = [];
  for (const file of files) {
    if (BINARY.test(file)) continue;
    const full = path.join(root, file);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) continue;
    const bytes = fs.readFileSync(full);
    if (bytes.includes(0)) continue;
    const hits = findingsInText(bytes.toString('utf8'));
    if (hits.length) findings.push({ file, hits });
  }
  return findings;
}

function stagePublicTree(root, outDir, files) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const published = [];
  for (const file of files) {
    if (isPrivate(file)) continue;
    const src = path.join(root, file);
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) continue;
    const dest = path.join(outDir, anonymous(file));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const bytes = fs.readFileSync(src);
    if (BINARY.test(file) || bytes.includes(0)) fs.writeFileSync(dest, bytes);
    else fs.writeFileSync(dest, sanitizeText(bytes.toString('utf8')));
    published.push(anonymous(file));
  }
  return published;
}

function listFiles(dir, base = '') {
  const found = [];
  for (const name of fs.readdirSync(dir)) {
    const rel = base ? `${base}/${name}` : name;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) found.push(...listFiles(full, rel));
    else found.push(rel);
  }
  return found;
}

function report(findings) {
  console.error('Refusing to publish. Found personal identifiers or secrets:');
  for (const finding of findings) {
    console.error(`  ${finding.file}: ${finding.hits.join(', ')}`);
  }
}

function main() {
  const args = { check: false, out: null, root: process.cwd() };
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--check') args.check = true;
    else if (argv[i] === '--out') args.out = argv[++i];
    else if (argv[i] === '--root') args.root = argv[++i];
    else throw new Error(`Unknown argument ${argv[i]}`);
  }
  if (!args.check && !args.out) throw new Error('Pass --check and/or --out <dir>');

  const root = path.resolve(args.root);
  const files = trackedFiles(root);
  const ownTemp = !args.out;
  const outDir = args.out ? path.resolve(args.out) : fs.mkdtempSync(path.join(require('os').tmpdir(), 'gymos-public-'));
  try {
    const published = stagePublicTree(root, outDir, files);
    const findings = scanFiles(outDir, listFiles(outDir));
    if (findings.length) {
      report(findings);
      process.exitCode = 1;
      return;
    }
    const excluded = files.length - published.length;
    console.log(`Clean. Staged ${published.length} files (${excluded} private files excluded).`);
  } finally {
    if (ownTemp) fs.rmSync(outDir, { recursive: true, force: true });
  }
  if (process.exitCode) process.exit(process.exitCode);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message || error);
    process.exit(1);
  }
}

module.exports = {
  PRIVATE_PATHS,
  isPrivate,
  findingsInText,
  sanitizeText,
  scanFiles,
  stagePublicTree,
};
