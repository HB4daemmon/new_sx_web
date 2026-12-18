// 网页入口（dist-v5/game/game.js）：创建平台并调用游戏层 startGame，界面全部在画布内。
import { createWebPlatform } from '../platform/web-mock.js';
import { startGame } from './game.js';

const platform = createWebPlatform(document.querySelector<HTMLCanvasElement>('#game')!);
const game = startGame(platform);
Object.defineProperty(globalThis, '__v5', { value: game.debug });
void game.init.catch(error => console.error(error));
