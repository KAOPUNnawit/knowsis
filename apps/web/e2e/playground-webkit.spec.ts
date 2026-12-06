import { expect, test } from '@playwright/test';
import { CORS, claudeJson, connect } from './fixtures.ts';

// WebKit hides the errors of an inline script in a sandboxed frame, so this runs there as well as in Chromium.
test('the Playground shows the real message of an error in a script file, an inline script and a timer', async ({ page }) => {
  await connect(page);
  const html = '<!doctype html><html><body><h1>Quiz</h1><script src="app.js"></script><script>inlineMissing();</script></body></html>';
  const write = [{ path: 'index.html', content: html }, { path: 'app.js', content: "setTimeout(() => timerMissing(), 20);\nthrow new Error('boom from the file');" }];
  await page.route('https://api.anthropic.com/**', (route) => route.fulfill({ json: claudeJson({ write, remove: [], libraries: [], summary: 'Made it.' }), headers: CORS }));
  await page.goto('#/playground');
  await page.getByLabel('Describe the site or the change').fill('A quiz');
  await page.getByRole('button', { name: 'Send' }).click();

  const errors = page.locator('.errors li');
  await expect(errors).toHaveCount(3);
  for (const message of ['boom from the file', 'inlineMissing', 'timerMissing']) await expect(errors.filter({ hasText: message })).toHaveCount(1);
});
