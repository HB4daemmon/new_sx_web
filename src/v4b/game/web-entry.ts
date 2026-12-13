import { createWebPlatform } from '../platform/web-mock.js';
import { startGame } from './game.js';
import { mountWorkbench } from './workbench.js';

const game = startGame(createWebPlatform(), false, mountWorkbench);
Object.defineProperty(globalThis, '__v4b', { value: game.debug });
void game.init.catch(error => console.error(error));
