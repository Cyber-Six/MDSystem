// Run from any directory with Node.js. Check repository paths even on Windows.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const files = new Set(['README.md', 'AGENTS.md', 'mds-mobile/README.md',
  'packages/core/README.md', 'packages/core/SECURITY_TESTING.md',
  'packages/core/src/validation/VALIDATION_UTILITIES.md',
  '.agents/skills/staff-tutorial/SKILL.md']);
const linked = new Map();
let count = 0;

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

function collect(dir) {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const name = dir + '/' + entry.name;
    if (entry.isDirectory()) {
      if (!['Docs/Documentation', 'Docs/DFD xml'].includes(name)) collect(name);
    } else if (name.endsWith('.md')) {
      if (dir === 'Docs/archive' && entry.name !== 'README.md') continue;
      if (!/^(README|[a-z0-9]+(-[a-z0-9]+)*)\.md$/.test(entry.name)) fail('Rename ' + name);
      files.add(name);
    }
  }
}

const directories = new Map();
function exists(target) {
  let dir = root;
  for (const part of target.split('/')) {
    if (part === '..' || !fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return false;
    if (!directories.has(dir)) directories.set(dir, new Set(fs.readdirSync(dir)));
    if (!directories.get(dir).has(part)) return false;
    dir = path.join(dir, part);
  }
  return true;
}

collect('Docs');
for (const file of files) {
  const contents = fs.readFileSync(path.join(root, file), 'utf8');
  const targets = new Set();
  linked.set(file, targets);
  for (const [, url] of contents.matchAll(/\]\(([^\s)#?]+)(?=[)#?])/g)) {
    if (/^(?:[a-z]+:|\/\/)/i.test(url)) continue;
    const target = path.posix.join(path.posix.dirname(file), decodeURIComponent(url)).replace(/\/$/, '');
    count++;
    if (!exists(target)) fail(file + ' points to missing or mis-cased ' + target);
    targets.add(target);
  }
}

for (const file of files) {
  if (!file.startsWith('Docs/') || file === 'Docs/README.md') continue;
  if (file.startsWith('Docs/manuals/') && file !== 'Docs/manuals/README.md') {
    if (!linked.get('Docs/manuals/README.md')?.has(file)) fail('List ' + file + ' in Docs/manuals/README.md');
    continue;
  }
  const index = file.startsWith('Docs/archive/') && file !== 'Docs/archive/README.md'
    ? 'Docs/archive/README.md' : 'Docs/README.md';
  if (!linked.get(index).has(file)) fail('List ' + file + ' in ' + index);
}

// A recording uses the clean frame and the teaching overlay interchangeably.
const library = 'Docs/assets/screenshots';
const index = linked.get(library + '/README.md');
const guides = new Set([...linked].filter(([file]) => /^Docs\/(manuals|quick-reference)\//.test(file))
  .flatMap(([, targets]) => [...targets]));
let pairs = 0;
for (const role of ['patient', 'staff', 'admin', 'maintainer']) {
  const dir = library + '/' + role;
  const names = new Set(['raw', 'annotated'].flatMap(kind =>
    fs.readdirSync(path.join(root, dir, kind)).filter(name => name.endsWith('.png'))));
  if (!names.size) fail('No screenshots for ' + role);
  for (const name of names) {
    const raw = dir + '/raw/' + name;
    const annotated = dir + '/annotated/' + name;
    if (!exists(raw) || !exists(annotated)) {
      fail('Missing screenshot twin for ' + dir + '/' + name);
      continue;
    }
    if (!index?.has(raw) || !index?.has(annotated)) fail('Index both copies of ' + name);
    if (!guides.has(annotated)) fail('No teaching reference for ' + annotated);
    const [a, b] = [raw, annotated].map(file => fs.readFileSync(path.join(root, file)));
    // PNG signature followed by the IHDR chunk, whose first two fields are width and height.
    if (![a, b].every(data => data.length > 24 && data.toString('hex', 0, 8) === '89504e470d0a1a0a')
        || !a.subarray(16, 24).equals(b.subarray(16, 24)) || a.equals(b)) {
      fail('Check PNG format, dimensions or missing callouts for ' + annotated);
    }
    pairs++;
  }
}

console.log('Checked ' + count + ' local links across ' + files.size + ' files and ' + pairs + ' screenshot pairs.');
