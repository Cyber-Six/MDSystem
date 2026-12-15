'use strict';

const fs = require('node:fs');
const path = require('node:path');

function requireSqlFile(file) {
  try {
    const stat = fs.statSync(file);
    if (stat.isFile() && stat.size && fs.readFileSync(file, 'utf8').trim()) return;
  } catch {
    // Report the offending path without logging SQL or Compose environment values.
  }
  throw new Error('Missing, unreadable or empty required SQL file: ' + file);
}

function sqlInputs(command) {
  return [...command.matchAll(/-f (\/schema\/[\w./-]+\.p?sql)\b/g)].map(match => match[1]);
}

// The Pi uses the installed Compose project, which can lag behind the tooling checkout.
function validateSchemaInputs(config) {
  const setup = config.services['schema-init'];
  const files = sqlInputs(setup.command.join('\n'));
  const expected = sqlInputs(fs.readFileSync(path.join(__dirname, '../compose.yaml'), 'utf8'));
  for (const target of expected) {
    if (!files.includes(target)) throw new Error('Update the installed schema-init command. Missing ' + target);
  }
  for (const target of files) {
    const mounts = setup.volumes.filter(m => m.type === 'bind');
    const direct = mounts.find(m => m.target === target);
    const directory = mounts.find(m => m.target === path.posix.dirname(target));
    if (!direct && !directory) throw new Error('Missing schema mount for ' + target);
    requireSqlFile(direct ? direct.source : path.join(directory.source, path.posix.basename(target)));
  }
}

module.exports = { requireSqlFile, sqlInputs, validateSchemaInputs };
