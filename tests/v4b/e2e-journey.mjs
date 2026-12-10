import assert from 'node:assert/strict';
import { launch } from '../v3/pw.mjs';
import { journey, makeDriver } from './e2e-driver.mjs';

const browser = await launch();
try {
  const driver = await makeDriver(browser);
  const result = await journey(driver);
  assert.deepEqual(driver.errors, []);
  console.log(`V4-B pointer journey: 12 nodes, settlement and run-two lot; ${result.busyDrawCalls} peak GL draws with ≥6 enemies (${result.waveDrawCalls} peak in battle).`);
} finally {
  await browser.close();
}
