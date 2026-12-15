'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { parseEnv } = require('node:util');

const envPath = path.resolve(__dirname, '../../.env');
const contents = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';

if (parseEnv(contents).TOTP_ENCRYPTION_KEY) {
  console.log('TOTP_ENCRYPTION_KEY already set in the root .env.');
} else {
  const assignment = `TOTP_ENCRYPTION_KEY=${randomBytes(32).toString('hex')}`;
  const emptyAssignment = /^([ \t]*(?:export[ \t]+)?)TOTP_ENCRYPTION_KEY[ \t]*=[ \t]*(?:""|'')?[ \t]*(#[^\r\n]*)?(?=\r?$)/m;
  const updated = emptyAssignment.test(contents)
    ? contents.replace(emptyAssignment, (_, prefix, comment) => prefix + assignment + (comment ? ` ${comment}` : ''))
    : `${contents}${contents && !contents.endsWith('\n') ? '\n' : ''}${assignment}\n`;
  fs.writeFileSync(envPath, updated, { mode: 0o600 });
  console.log('TOTP_ENCRYPTION_KEY written to the root .env.');
}
