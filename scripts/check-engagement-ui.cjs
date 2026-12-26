// Component browser checks backed by the isolated Express/PGlite fixture.
const { build } = require('esbuild');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');

async function bundle(component) {
  const result = await build({
    stdin: { resolveDir: process.cwd(), loader: 'jsx', contents: `
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import Panel from '${component}';
      createRoot(document.getElementById('root')).render(<Panel />);
    ` },
    alias: { react: require('node:path').dirname(require.resolve('react/package.json')) },
    bundle: true, write: false, plugins: [{
      name: 'isolated-api',
      setup(builder) {
        builder.onResolve({ filter: /packages-core-adapter$/ }, () => ({ path: 'fixture', namespace: 'mock' }));
        builder.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: `
          export const axiosRequest = {
            get: (path,opts) => window.send('get',path,opts?.params),
            post: (path,body) => window.send('post',path,body)
          };
        ` }));
      },
    }],
  });
  return result.outputFiles[0].text;
}

module.exports = async ({ app, request, today, db }) => {
  const browser = await chromium.launch({ headless:true });
  try {
    const panels = {
      staff: await bundle('./mds-staff/src/modules/appointment/components/patient-engagement'),
      patient: await bundle('./mds-patient/src/modules/appointment/engagement'),
    };
    for (const width of [390,1280]) {
      await db.exec(`INSERT INTO "patientSlot" VALUES(${width},1,20,'Completed',now())`);
      const errors = [];
      async function open(portal) {
        const page = await browser.newPage({ viewport:{width,height:844} });
        page.setDefaultTimeout(6000);
        page.on('pageerror',e => errors.push(e.message));
        page.on('dialog', dialog => dialog.accept());
        await page.exposeFunction('send', async (method,path,data) => {
          const url = path.replace('/engagement',portal === 'staff' ? '/team' : '/mine');
          const op = request(app)[method](url);
          const res = await (method === 'get' ? op.query(data || {}) : op.send(data));
          assert.equal(res.status,200);
          return { data:res.body };
        });
        await page.setContent('<div id="root"></div>');
        if (portal === 'staff') await page.locator('#root').evaluate(el => el.classList.add('staff-workspace'));
        if (width === 1280 && portal === 'staff') await page.locator('html').evaluate(el => el.classList.add('dark'));
        const assets = 'mds-' + portal + '/dist/assets/';
        await page.addStyleTag({path:assets + fs.readdirSync(assets).find(p => /^index-.*\.css$/.test(p))});
        await page.addScriptTag({content:panels[portal]});
        return page;
      }
      const click = (page,name) => page.getByRole('button',{name,exact:true}).click();
      const fits = async page => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const staff = await open('staff');
      await staff.getByPlaceholder('Student or employee ID').fill('101');
      await click(staff,'Verify patient');
      await staff.getByLabel('Related consultation').selectOption('4');
      await staff.locator('[type=date]').fill(today);
      await fits(staff);
      await click(staff,'Create task');
      await staff.getByText(/created and assigned/).waitFor();
      const patient = await open('patient');
      await click(patient,'Request contact');
      await patient.getByText('Response saved.').waitFor();
      await patient.getByText(/Rate a completed visit/).click();
      await patient.getByLabel('Rate this aspect').selectOption('Communication');
      await click(patient,'4 out of 5');
      await fits(patient);
      await click(patient,'Send rating');
      await patient.getByText('Thank you for rating your visit.').waitFor();
      await click(staff,'Contact requests');
      await staff.getByText(/Contact requested/).waitFor();
      await click(staff,'Review');
      await staff.getByText(/Consultation #4/).waitFor();
      await click(staff,'Contact made');
      await staff.getByText('No matching tasks').waitFor();
      await click(patient,'Refresh');
      await patient.getByText(/Clinic recorded contact/).waitFor();
      await click(staff,'My tasks');
      await staff.locator('article').filter({hasText:'Follow-up'}).getByRole('button',{name:'Review'}).click();
      await click(staff,'Complete task');
      await staff.getByText(/updated\./).waitFor();
      await click(patient,'Refresh');
      await patient.getByText('Follow-ups and feedback').waitFor({state:'detached'});
      assert.deepEqual(errors,[]);
      await patient.close();
      await staff.close();
    }
    console.log('Patient Engagement cross-portal Chromium checks passed at 390 and 1280 pixels.');
  } finally { await browser.close(); }
};
