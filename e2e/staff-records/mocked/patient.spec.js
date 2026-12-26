const { test, expect } = require('@playwright/test');
const esbuild = require('esbuild');
const fs = require('node:fs');
const path = require('node:path');
const { fixture, staffRecord } = require('../fixtures');
let script;
test.beforeAll(async () => {
  const root = path.resolve(__dirname, '../../..');
  const result = await esbuild.build({ entryPoints: [path.join(__dirname, 'patient-harness.jsx')], bundle: true, write: false, format: 'iife', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"test"' }, plugins: [{ name: 'mock-patient-services', setup(build) {
      build.onResolve({ filter: /^(?:react|react-dom)(?:\/.*)?$/ }, args => ({ path: require.resolve(args.path, { paths: [root] }) }));
      build.onResolve({ filter: /^qa-(?:initial|update)-mapper$/ }, args => ({ path: args.path, namespace: 'actual-mapper' }));
      build.onLoad({ filter: /.*/, namespace: 'actual-mapper' }, args => {
        const file = args.path === 'qa-initial-mapper' ? 'mds-patient/src/services/emr-service.js' : 'mds-patient/src/modules/record-forms/update-record/update-record-service.jsx';
        return { contents: fs.readFileSync(path.join(root, file), 'utf8'), loader: 'jsx', resolveDir: path.dirname(path.join(root, file)) };
      });
      build.onResolve({ filter: /(?:emr-service|medical-history-service|dental-history-service|packages-core-adapter|graphql-client|use-banner\.js)$/ }, args => ({ path: args.path, namespace: 'qa-patient-service' }));
      build.onLoad({ filter: /.*/, namespace: 'qa-patient-service' }, args => {
        let contents;
        if (args.path.endsWith('use-banner.js')) contents = 'export const useBanner=()=>({clearAllBanners(){},addBanner(){},showBanner(){}});';
        else if (args.path.endsWith('packages-core-adapter')) contents = `
          export async function axiosRequest(){return {data:new Blob(['photo'])}};
          axiosRequest.get=async path=>{
            if(path!=='/media/upload-limit') throw Error('Unexpected GET: '+path);
            return {data:{fileSizeMB:1}};
          };
          axiosRequest.post=async()=>({data:{data:{searchStudentProgram:[{id:'109',label:'QA Computer Science'}]}}});
          export const API_BASE_URL='';
        `;
        else if (args.path.endsWith('graphql-client')) contents = 'export const sendGraphQLRequest=async()=>({});';
        else contents = `export const searchStudentProgram=async()=>[{id:'109',label:'QA Computer Science'}];
          export const searchEmployeeCatalog=async()=>[];
          export const fetchAllMedicalCatalogs=async()=>window.patientFixture.medicalCatalogs;
          export const fetchAllDentalCatalogs=async()=>window.patientFixture.dentalCatalogs;
          export const searchDomainCatalog=async()=>[];export const createDomainCatalog=async()=>{throw Error('Unexpected persistent write')};
          export const searchImmunizationCatalog=async()=>[];export const createImmunizationCatalog=createDomainCatalog;
          export const searchOralApplianceCatalog=async()=>[];export const createOralApplianceCatalog=createDomainCatalog;
          export const searchAllergenCatalogByName=async()=>[];export const createAllergenCatalogEntry=createDomainCatalog;`;
        return { contents, loader: 'js' };
      });
    } }] }); script = result.outputFiles[0].text;
});

async function mountRevision(page, role, kind, procedure) {
  const manifest = fixture(role, kind), record = structuredClone(manifest.record), catalogs = staffRecord(manifest).catalogs;
  if (procedure) record.dentalProcedureProfile.procedures = [procedure];
  if (role === 'Student') record.profile.program = manifest.labels[`program:${record.profile.programId}`];
  const names = { medicalConditions: 'medicalConditionCatalog', hospitalizations: 'hospitalizationCatalog', operations: 'operationCatalog', medications: 'medicationCatalog', immunizations: 'immunizationCatalog', allergens: 'allergenCatalog' };
  const medicalCatalogs = { ...Object.fromEntries(Object.entries(names).map(([key, value]) => [key, catalogs[value]])), visualAcuity: [{ id: '1', name: 'Glasses' }] };
  await page.setContent('<div id="root"></div>');
  await page.evaluate(value => { window.patientFixture = value; }, { role, kind, record, catalogs, medicalCatalogs, dentalCatalogs: { oralAppliances: catalogs.oralApplianceCatalog, dentalProcedures: catalogs.dentalProcedureCatalog }, instruction: 'QA unique revision instruction' });
  await page.addScriptTag({ content: script });
  await expect(page.getByText('QA unique revision instruction', { exact: true })).toBeVisible();
  return record;
}

for (const role of ['Student', 'Employee']) for (const kind of ['initial', 'update']) test(`${role} ${kind}: patient revision prefills original values and retains edits through navigation`, async ({ page }) => {
  await page.setViewportSize(role === 'Student' ? { width: 393, height: 852 } : { width: 1280, height: 900 });
  const record = await mountRevision(page, role, kind);
  const primary = page.getByPlaceholder('Contact Name', { exact: true }).first();
  await expect(primary).toHaveValue('QA Primary');
  await primary.fill('QA Primary Revised');
  const studentUpdate = role === 'Student' && kind === 'update';
  const category = page.getByLabel('Student Category');
  if (studentUpdate) {
    await expect(category).toHaveValue(record.profile.year);
    await category.selectOption('Sophomore');
  }
  const next = () => page.getByRole('button', { name: 'QA next section', exact: true }).click();
  const back = () => page.getByRole('button', { name: 'QA previous section', exact: true }).click();
  await next(); await back();
  await expect(primary).toHaveValue('QA Primary Revised');
  if (studentUpdate) await expect(category).toHaveValue('Sophomore');
  await next();
  if (kind === 'update') {
    // Apply the layout rules that position the real input over the custom indicator.
    const layout = await page.addStyleTag({ content: `
      .relative { position: relative; } .absolute { position: absolute; }
      .sr-only { position: absolute; width: 1px; height: 1px; clip: rect(0, 0, 0, 0); }
      .w-5 { width: 20px; } .h-5 { height: 20px; } .w-4 { width: 16px; } .h-4 { height: 16px; }
      .inset-0 { inset: 0; } .z-10 { z-index: 10; } .m-0 { margin: 0; }
      .w-full { width: 100%; } .h-full { height: 100%; } .opacity-0 { opacity: 0; }
    ` });
    const condition = page.getByRole('checkbox', { name: 'QA Self Condition', exact: true });
    await expect(condition).toBeChecked();
    await condition.uncheck({ timeout: 3000 });
    await expect(condition).not.toBeChecked();
    await condition.check({ timeout: 3000 });
    await expect(condition).toBeChecked();
    await layout.evaluate(style => style.remove());
    const vaccines = page.getByRole('button', { name: 'Immunization History', exact: true });
    await page.getByRole('tab', { name: 'Family', exact: true }).click();
    await expect(vaccines).toHaveCount(0);
    await page.getByRole('tab', { name: 'Yourself', exact: true }).click();
    await expect(vaccines).toBeVisible();
  }
  if (kind === 'initial') await next();
  const originalMedical = kind === 'initial' ? await page.evaluate(() => window.patientFormData.medicalBackground) : await page.evaluate(() => window.patientFormData);
  expect(originalMedical.smokerSticksPerDay).toEqual(kind === 'initial' ? '0' : 0);
  expect(kind === 'initial' ? originalMedical.allergyOther : originalMedical.allergiesNotes).toBe('QA Allergy Profile Notes');
  const hospitalizations = page.getByRole('button', { name: kind === 'initial' ? 'History of Hospitalizations' : 'Hospitalizations', exact: true });
  if (kind === 'initial') {
    await expect(page.locator('[data-record-accordion][aria-expanded="false"]')).toHaveText('Immunization & Vaccines');
    await expect(page.locator('[data-record-accordion][aria-expanded="true"]')).toHaveCount(6);
    await expect(page.getByPlaceholder('Specify additional allergies or details...')).toHaveCount(0);
    await expect(page.getByPlaceholder(/Any additional details about the (hospitalization|operation)/)).toHaveCount(0);
    await expect(page.getByPlaceholder('Any other medications or details...')).toHaveCount(0);
    await expect(page.getByPlaceholder('Why are you taking this medication?')).toHaveValue('QA Medication Reason');
    const admission = hospitalizations.locator('..').getByLabel(/Admission Date/i);
    await expect(admission).toHaveValue('2024-02-06');
    await admission.fill('');
    await page.getByRole('button', { name: 'Immunization & Vaccines', exact: true }).click();
    const dose = page.getByRole('spinbutton', { name: /Dose Number/i });
    await expect(dose).toHaveValue('2');
    await dose.fill('3');
  } else {
    if (await hospitalizations.getAttribute('aria-expanded') === 'false') await hospitalizations.click();
    const admission = hospitalizations.locator('..').getByLabel(/Admission Date/i);
    await expect(admission).toHaveValue('2024-02-06');
    await expect(admission.locator('..').getByText('Optional', { exact: true })).toBeVisible();
    await admission.fill('');
    const hospital = hospitalizations.locator('..').getByRole('textbox', { name: 'Hospitalization Notes', exact: true });
    await expect(hospital).toHaveValue('QA Hospital Notes');
    await hospital.fill('QA Hospital Notes Revised');
  }
  await next();
  if (kind === 'initial') {
    await expect(page.getByLabel(/Appliance notes/i)).toHaveCount(0);
    await expect(page.getByLabel(/Other appliances/i)).toBeVisible();
  }
  if (kind === 'update') {
    const visits = page.getByRole('button', { name: 'Dentist Visits', exact: true });
    if (await visits.getAttribute('aria-expanded') === 'false') await visits.click();
  }
  const month = page.getByLabel('When was your last dental consultation?');
  await expect(month).toHaveValue('2024-02');
  await month.fill('2025-07');
  await next();
  await expect(page.locator('#root')).toContainText('QA Primary Revised');
  await expect(page.locator('#root')).toContainText(kind === 'initial' ? 'QA Hospital Notes' : 'QA Hospital Notes Revised');
  if (kind === 'initial') {
    await expect(page.locator('#root')).toContainText('QA Hospitalization');
    await expect(page.locator('#root')).toContainText('Discharged:');
    await expect(page.locator('#root')).toContainText('Admitted: Not specified');
    await expect(page.locator('#root')).toContainText(/QA Vaccine\s*\([^)]*; 3 dose\(s\)\)/);
  } else {
    await expect(page.locator('#root')).toContainText(/QA Hospitalization \(admitted: Not provided; discharged: [^)]+\)/);
  }
  await expect(page.locator('#root')).toContainText('QA Family Condition');
  await expect(page.locator('#root')).toContainText('QA Self Condition');
  await expect(page.locator('#root')).toContainText('Mother');
  await expect(page.locator('#root')).not.toContainText(/undefined|Unresolved choice/);
});

for (const kind of ['initial', 'update']) test(`${kind}: dental procedure review preserves the precision of the edited date`, async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  const legacyDate = kind === 'initial';
  await mountRevision(page, 'Student', kind, legacyDate
    ? { procedureTypeId: '107', procedureDate: '2024-02-11' }
    : { procedureTypeId: '107', procedureMonth: '2024-02' });
  const next = page.getByRole('button', { name: 'QA next section' });
  for (let index = 0; index < (legacyDate ? 3 : 2); index++) await next.click();
  if (!legacyDate) await page.getByRole('button', { name: 'Dental Procedures', exact: true }).click();

  const monthInput = page.getByLabel('QA Dental Procedure month and year', { exact: true });
  const day = page.getByLabel('QA Dental Procedure day', { exact: true });
  await expect(monthInput).toBeVisible();
  await expect(monthInput).toHaveValue('2024-02');
  await expect(day).toHaveValue(legacyDate ? '11' : '');
  await monthInput.fill('2025-07');
  await day.fill(legacyDate ? '' : '16');
  await next.click();
  await expect(page.getByText(legacyDate ? 'QA Dental Procedure (July 2025)' : 'QA Dental Procedure (July 16, 2025)', { exact: true })).toBeVisible();
});

let patientCss;
async function addPatientStyles(page) {
  const appPath = path.resolve(__dirname, '../../../mds-patient');
  const stylesheet = path.join(appPath, 'src/styles/index.css');
  const appRequire = require('node:module').createRequire(path.join(appPath, 'package.json'));
  const config = appRequire('tailwindcss/loadConfig')(path.join(appPath, 'tailwind.config.js'));
  patientCss ??= appRequire('postcss')([
    appRequire('postcss-import')(),
    appRequire('tailwindcss')({ ...config, content: config.content.map(pattern => path.resolve(appPath, pattern)) }),
  ]).process(fs.readFileSync(stylesheet, 'utf8'), { from: stylesheet });
  await page.addStyleTag({ content: (await patientCss).css });
}

test.describe('patient form controls', () => {
  test.use({ hasTouch: true });

  for (const kind of ['initial', 'update']) {
    test(`${kind}: Program search works by hover, keyboard, and touch in both themes`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await mountRevision(page, 'Student', kind);
      await addPatientStyles(page);
      await page.locator('#root').evaluate(root => root.classList.add('record-form-ui'));
      const program = page.getByRole('combobox', { name: 'Program' });
      const option = page.getByRole('option', { name: 'QA Computer Science' });
      for (const dark of [false, true]) {
        await page.locator('html').evaluate((html, dark) => html.classList.toggle('dark', dark), dark);
        await program.fill('comput');
        await option.hover();
        const colors = await option.evaluate(el => {
          const sample = document.createElement('span');
          sample.style.cssText = 'background-color:var(--dropdown-active);color:var(--dropdown-text)';
          el.append(sample);
          const { backgroundColor, color } = getComputedStyle(sample);
          sample.remove();
          return { backgroundColor, color };
        });
        await expect(option).toHaveCSS('background-color', colors.backgroundColor);
        await expect(option).toHaveCSS('color', colors.color);
        await program.press('ArrowDown');
        await expect(option).toHaveAttribute('aria-selected', 'true');
        await program.press('Escape');
        await expect(option).toHaveCount(0);
        await program.press('ArrowDown');
        await program.press('Enter');
        await expect(program).toHaveValue('QA Computer Science');
      }
      await page.setViewportSize({ width: 375, height: 812 });
      await program.fill('computer');
      await option.tap();
      await expect(program).toHaveValue('QA Computer Science');
      await expect(option).toHaveCount(0);
    });
  }

  test('initial: Lifestyle has neutral dividers and validates at phone width', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await mountRevision(page, 'Student', 'initial');
    await addPatientStyles(page);
    await page.locator('#root').evaluate(root => {
      root.classList.add('record-form-ui');
      document.documentElement.classList.add('dark');
    });
    const next = page.getByRole('button', { name: 'QA next section' });
    await next.click();
    await next.click();
    const lifestyle = page.locator('.record-lifestyle');
    await lifestyle.getByRole('radio', { name: 'Yes', exact: true }).first().check();
    const sticks = lifestyle.getByRole('textbox', { name: /Sticks per day/ });
    await sticks.fill('123132132133133131');
    await sticks.press('Tab');
    await expect(sticks).toHaveAttribute('aria-invalid', 'true');
    await expect(lifestyle.getByText('Enter a whole number from 1 to 200.')).toBeVisible();
    await sticks.fill('200');
    await expect(sticks).not.toHaveAttribute('aria-invalid', 'true');
    await expect(lifestyle.locator(':scope > div').nth(1)).toHaveCSS('border-left-width', '0px');
    await expect(lifestyle.locator(':scope > div').nth(1)).toHaveCSS('border-top-width', '1px');
    await expect(lifestyle.getByLabel('Frequency').first()).toHaveCSS('color-scheme', 'dark');
  });
});

for (const [role, kind] of [['Student', 'initial'], ['Employee', 'initial'], ['Student', 'update']]) {
  test(`${role} ${kind}: full dental photos fit their cards and review at narrow widths`, async ({ page }) => {
    const initial = kind === 'initial';
    await page.setViewportSize({ width: 375, height: 812 });
    await mountRevision(page, role, kind);
    await addPatientStyles(page);
    await page.locator('#root').evaluate((root, kind) => {
      root.classList.add('record-form-ui', kind === 'initial' ? 'initial-record-ui' : 'record-update-ui');
      document.documentElement.classList.add('dark');
    }, kind);
    const next = page.getByRole('button', { name: 'QA next section' });
    for (let index = 0; index < (initial ? 3 : 2); index++) await next.click();
    if (!initial) await page.getByRole('button', { name: 'Dental Photos', exact: true }).click();

    const cards = ['Upper', 'Lower'].map((arch, index) => ({
      arch,
      card: page.locator(`[data-record-field="${arch.toLowerCase()}TeethPhoto"]`),
      filename: `Synthetic-${arch}-${'photo'.repeat(18)}.png`,
      width: index === 0 ? 1200 : 600,
      height: index === 0 ? 600 : 1200,
    }));
    for (const { card, filename, width, height } of cards) {
      await expect(card.getByText(/Max 1 MB per file/)).toBeVisible();
      const base64 = await page.evaluate(({ width, height }) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        context.fillStyle = '#b54d32';
        context.fillRect(0, 0, width, height);
        return canvas.toDataURL('image/png').split(',')[1];
      }, { width, height });
      const input = card.locator('input[type="file"]');
      const limit = 1024 * 1024;
      const atLimit = Buffer.concat([Buffer.from(base64, 'base64')], limit);
      await input.setInputFiles({ name: filename, mimeType: 'image/png', buffer: atLimit });
      await expect(card.getByText(filename, { exact: true })).toBeVisible();
      await input.setInputFiles({ name: 'oversized.png', mimeType: 'image/png', buffer: Buffer.concat([atLimit, Buffer.alloc(1)]) });
      await expect(page.getByText('Choose a file of 1 MB or smaller.', { exact: true })).toBeVisible();
      await expect(card.getByText(filename, { exact: true })).toBeVisible();
    }

    const fitsHorizontally = async (element, container) => {
      const box = await element.boundingBox();
      const bounds = await container.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(bounds.x);
      expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
    };
    const checkPreviews = async (review) => {
      for (const width of [320, 375, 420, 1280]) {
        await page.setViewportSize({ width, height: 812 });
        for (const { arch, card, filename } of cards) {
          const container = review ? page.locator('[data-patient-step="Review"]') : card;
          const image = container.getByRole('img', { name: new RegExp(`^${arch} teeth`, 'i') });
          await expect(image).toBeVisible();
          await image.evaluate(img => img.decode());
          await fitsHorizontally(image, container);
          const { rendered, original } = await image.evaluate(img => ({
            rendered: img.clientWidth / img.clientHeight,
            original: img.naturalWidth / img.naturalHeight,
          }));
          expect(rendered).toBeCloseTo(original, 1);
          if (!review) {
            await fitsHorizontally(card.getByText(filename, { exact: true }), card);
            await fitsHorizontally(card.getByText(/^(Add|Change) file(?: · Max 1 MB per file)?$/), card);
          }
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      }
    };
    await checkPreviews(false);
    await next.click();
    await checkPreviews(true);
  });
}

test('captured controls retain native select and accordion identity', async ({ page }) => {
  const { captureControls } = require('../manifest');
  const { control } = require('../revision');
  await page.setContent('<div><button>QA First</button><div class="max-h-[2000px]"><input placeholder="Repeated" value="first"><select><option value="saved" selected>Saved</option></select></div></div><div><button>QA Second</button><div class="max-h-[2000px]"><input placeholder="Repeated" value="second"></div></div>');
  const snapshot = await captureControls(page, 'background');
  expect(snapshot.fields).toHaveLength(3);
  for (const field of snapshot.fields) await expect(control(page, field)).toHaveValue(field.value);
});

test('revision controls distinguish duplicate condition labels inside and outside an accordion', async ({ page }) => {
  const { captureControls } = require('../manifest');
  const { control } = require('../revision');
  await page.setContent(`
    <label><input type="checkbox">Psychiatric Illness</label>
    <div><button>Hospitalizations</button><div class="max-h-[2000px]">
      <label><input type="checkbox" checked>Psychiatric Illness</label>
    </div></div>
  `);
  const { fields } = await captureControls(page, 'background');
  expect(fields).toHaveLength(2);
  await expect(control(page, fields[0])).not.toBeChecked();
  await expect(control(page, fields[1])).toBeChecked();
});

test('revision finds a saved allergen by ID after it moves into its catalog group', async ({ page }) => {
  const { captureControls } = require('../manifest');
  const { control } = require('../revision');
  await page.setContent('<label><input name="allergen" type="checkbox" value="41" checked>Custom pollen (Environmental)</label>');
  const { fields: [allergen] } = await captureControls(page, 'background');
  await page.setContent('<label><input name="allergen" type="checkbox" value="40">Custom pollen</label><label><input name="allergen" type="checkbox" value="41" checked>Custom pollen</label>');
  await expect(control(page, allergen)).toBeChecked();
});

test('revision captures the dental accordion name and native radio defaults', async ({ page }) => {
  const { captureControls } = require('../manifest');
  const { control } = require('../revision');
  await page.setContent(`
    <div><button><span aria-hidden="true">🦷</span>Dental Procedures</button>
      <div class="max-h-[2000px]">
        <label><input type="radio" name="hasDentalProcedures">Yes</label>
        <label><input type="radio" name="hasDentalProcedures" checked>No</label>
      </div>
    </div>
  `);
  const { fields } = await captureControls(page, 'dental');
  expect(fields.map(field => field.accordion)).toEqual(['Dental Procedures', 'Dental Procedures']);
  await expect(control(page, fields[0])).not.toBeChecked();
  await expect(control(page, fields[1])).toBeChecked();
});

for (const kind of ['initial', 'update']) test(`${kind} revision respects the workflow certification interface`, async ({ page }) => {
  const { certifyRevision } = require('../revision');
  await page.setContent(kind === 'initial' ? '<label><input type="checkbox">I certify the record</label>' : '<p>Review before submitting</p>');
  await certifyRevision(page, kind);
  if (kind === 'initial') await expect(page.getByRole('checkbox')).toBeChecked();
});
