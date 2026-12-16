import assert from 'node:assert/strict';
import { launch } from '../v3/pw.mjs';
import { journey, makeDriver } from './e2e-driver.mjs';

const browser = await launch();
try {
  const driver = await makeDriver(browser);
  const result = await journey(driver);
  assert.deepEqual(driver.errors, []);
  await driver.page.close();
  const failing = await makeDriver(browser);
  await journey(failing, { failFinalSave: true });
  assert.deepEqual(failing.errors, []);
  await failing.page.close();
  const direct = await makeDriver(browser);
  await journey(direct, { failFinalSave: true, retryBy: 'start' });
  assert.deepEqual(direct.errors, []);
  console.log('V4-B journey with a failing settlement save: title keeps the in-memory result; run two opens on the starter picker with its lot drawn (after a hide/show retry, and straight from the title).');
  console.log(`V4-B pointer journey: starter, 12 nodes, settlement and run-two lot on the picker; ${result.busyDrawCalls} peak GL draws with ≥6 enemies (${result.waveDrawCalls} peak in battle).`);
} finally {
  await browser.close();
}
