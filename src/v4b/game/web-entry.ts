import { createWebPlatform } from '../platform/web-mock.js';
import { startGame } from './game.js';

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const game = startGame(createWebPlatform(canvas));
Object.defineProperty(globalThis, '__v4b', { value: game.debug });
void game.init.catch(error => console.error(error));
