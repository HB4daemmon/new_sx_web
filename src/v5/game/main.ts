// 兼容仍以 main 为入口的网页构建。小游戏由 wx-entry 直接调用同一个 startGame。
import { createWebPlatform } from '../platform/web-mock.js';
import { startGame } from './game.js';

const game = startGame(createWebPlatform());
Object.defineProperty(globalThis, '__v5', { value: game.debug });
void game.init.catch(error => console.error(error));
