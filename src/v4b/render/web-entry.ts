import { createWebPlatform } from '../platform/web-mock.js';
import { startPixiDemo } from './demo.js';

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
startPixiDemo(createWebPlatform(canvas)).then(demo => {
  Object.assign(globalThis, { __v4bPixi: demo.state });
}).catch(error => {
  document.querySelector<HTMLElement>('#boot-error')!.hidden = false;
  console.error(error);
});
