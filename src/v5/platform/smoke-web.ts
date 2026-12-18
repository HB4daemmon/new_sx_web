// 网页平台冒烟页（dist-v5/game/smoke.html）：用 web-mock 跑同一个冒烟场景。
import { createWebPlatform } from './web-mock.js';
import { startSmokeScene } from './smoke.js';

const platform = createWebPlatform(document.querySelector<HTMLCanvasElement>('#game')!);
const game = startSmokeScene(platform);
Object.defineProperty(globalThis, '__v5', { value: game.debug });
Object.defineProperty(globalThis, '__v5platform', { value: platform });
void game.init.catch(error => console.error(error));
