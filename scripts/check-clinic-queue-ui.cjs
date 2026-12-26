// Render the real queue components against a synthetic transport in Chromium.
const { build } = require('esbuild');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');

async function check() {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), loader: 'jsx', contents: `
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import Board from './mds-staff/src/modules/appointment/components/clinic-queue';
      import Ticket from './mds-patient/src/modules/appointment/clinic-ticket';
      const root = createRoot(document.getElementById('root'));
      window.patient = () => root.render(<Ticket />);
      const arrival = innerWidth >= 1280 ? {id:'12', patientIdentifier:102, location:'Arlegui'} : null;
      root.render(<Board arrival={arrival} />);
    ` },
    alias: { react: require('node:path').dirname(require.resolve('react/package.json')) },
    bundle: true, write: false, plugins: [{
      name: 'synthetic-queue',
      setup(builder) {
        builder.onResolve({ filter: /packages-core-adapter$/ }, () => ({ path: 'fixture', namespace: 'mock' }));
        builder.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: `
          let rows = [];
          export const axiosRequest = {
            get: async path => ({data: path.endsWith('config')
              ? {clinics:['Arlegui','Casal'],lanes:['Medical','Dental'],refreshMs:20000}
              : path.endsWith('mine') ? {visit: rows[0]} : rows}),
            post: async (path,body) => {
              if (path.endsWith('/issue')) window.issued = body;
              const state = body.state || 'Waiting';
              rows = [{id: 1, version: 1, clinic: body.clinic, lane: body.lane, state,
                actions: [state === 'Waiting' ? 'Called' : 'Triage'],
                ticket:'M-001',priority:true,entered:Date.now(),updated:Date.now(),wait:null}];
              return {data:rows[0]};
            },
          };
        ` }));
      },
    }],
  });
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [390, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 830 } });
      page.on('pageerror', error => console.error(error.message));
      page.setDefaultTimeout(5000);
      await page.setContent('<div id="root" class="staff-workspace"></div>');
      if (width === 1280) await page.locator('html').evaluate(el => el.classList.add('dark'));
      const assets = 'mds-staff/dist/assets/';
      await page.addStyleTag({ path: assets + fs.readdirSync(assets).find(p => /^index-.*\.css$/.test(p)) });
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const identifier = page.getByLabel('Student or employee ID');
      if (width === 1280) {
        assert(await identifier.isDisabled());
        assert.equal(await identifier.inputValue(), '102');
      } else await identifier.fill('101');
      await page.getByLabel('Priority').check();
      const click = name => page.getByRole('button', { name, exact: true }).click();
      await click('Issue ticket');
      await page.getByRole('button', {name:'Call', exact:true}).waitFor();
      assert.deepEqual(await page.evaluate(() => window.issued), {
        clinic:'Arlegui', lane:'Medical', priority:true,
        identifier:width === 1280 ? 102 : 101, slot:width === 1280 ? 12 : null,
      });
      await click('Call');
      await page.getByRole('button', { name: 'Start triage' }).waitFor();
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const [display] = await Promise.all([page.waitForEvent('popup'), click('Waiting room display')]);
      await display.getByText('M-001', { exact: true }).waitFor();
      assert(!/101|102|Priority|Walk-in|Cancel ticket/.test(await display.locator('body').innerText()));
      await click('Exit display');
      await page.evaluate(() => window.patient());
      await page.getByText(/Your number has been called/).waitFor();
      await page.close();
    }
    console.log('Staff queue, waiting room and patient ticket passed at 390 and 1280 pixels.');
  } finally { await browser.close(); }
}
check().catch(error => { console.error(error.message); process.exitCode = 1; });
