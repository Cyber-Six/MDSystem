// Run from the repository root after exporting Expo web to test-results/expo-web.
const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

async function capture(page) {
  const clip = { x: 0, y: 148, width: 400, height: 584 };
  const save = kind => page.screenshot({
    path: 'Docs/assets/screenshots/patient/' + kind + '/mobile-login.png', clip,
  });
  await save('raw');
  await page.evaluate(() => {
    const targets = [...document.querySelectorAll('input')].slice(0, 2);
    targets.push([...document.querySelectorAll('div')].find(el =>
      el.textContent === 'Sign In' && el.getBoundingClientRect().width > 200));
    targets.forEach((el, i) => {
      const rect = el.getBoundingClientRect();
      const box = document.createElement('div');
      Object.assign(box.style, {
        position: 'absolute', zIndex: 999, top: rect.top - 3 + 'px', left: rect.left - 3 + 'px',
        width: rect.width + 6 + 'px', height: rect.height + 6 + 'px',
        boxSizing: 'border-box', border: '2px solid #00645b', borderRadius: '13px',
      });
      const label = document.createElement('span');
      label.textContent = String(i + 1);
      label.style.cssText = 'position:absolute;left:-29px;top:50%;transform:translateY(-50%);background:#ffda40;color:#064944;border:2px solid #064944;border-radius:50%;width:22px;text-align:center;font:bold 15px/22px sans-serif';
      box.append(label);
      document.body.append(box);
    });
  });
  await save('annotated');
}

async function main() {
  const root = path.resolve('test-results/expo-web');
  fs.accessSync(path.join(root, 'index.html'));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 880 }, deviceScaleFactor: 2 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
      if (url.host !== 'localhost' || !file.startsWith(root + path.sep) || !fs.existsSync(file)) {
        return route.abort();
      }
      return route.fulfill({ path: file });
    });
    await page.goto('http://localhost/');
    for (const colorScheme of ['dark', 'light']) {
      await page.emulateMedia({ colorScheme });
      const html = page.locator('html');
      if (colorScheme === 'dark') await expect(html).toHaveClass(/\bdark\b/);
      else await expect(html).not.toHaveClass(/\bdark\b/);
      await expect(page.getByPlaceholder('your.email@tip.edu.ph')).toBeVisible();
      await expect(page.getByPlaceholder('Enter your password')).toBeVisible();
      await expect(page.getByText('Sign In', { exact: true })).toBeVisible();
      expect(errors).toEqual([]);
    }
    if (process.argv.includes('--capture')) await capture(page);
    console.log('Expo web login passed in dark and light modes');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
