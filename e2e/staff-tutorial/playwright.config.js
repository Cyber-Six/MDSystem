const { defineConfig } = require('@playwright/test');
const path = require('node:path');

const port = 43174;
const url = `http://127.0.0.1:${port}`;

module.exports = defineConfig({
  testDir: __dirname,
  workers: 2,
  fullyParallel: true,
  outputDir: path.join(__dirname, '../../test-results/staff-tutorial'),
  use: { baseURL: url, browserName: 'chromium', actionTimeout: 7000 },
  webServer: {
    cwd: path.join(__dirname, '../../mds-staff'),
    command: `node ../node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port ${port} --strictPort`,
    url,
    reuseExistingServer: false,
  },
});
