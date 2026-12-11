import { createWebPlatform } from '../platform/web-mock.js';
import { startGame } from './game.js';

const game = startGame(createWebPlatform());
Object.defineProperty(globalThis, '__v4b', { value: game.debug });
void game.init.catch(error => console.error(error));
