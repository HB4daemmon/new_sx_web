import '../render/wx-bootstrap.js';
import 'pixi.js/unsafe-eval';
import { createWxPlatform, type WxGameApi } from '../platform/wxgame.js';
import { installWxDOMAdapter } from '../render/wx-dom.js';
import { startGame } from './game.js';

declare const V4B_THEME: 'cartoon' | 'clay';
declare const wx: WxGameApi;
declare const GameGlobal: typeof globalThis;

const platform = createWxPlatform(wx);
installWxDOMAdapter(wx, platform.canvas);
const game = startGame(platform, V4B_THEME);
Object.defineProperty(GameGlobal, '__v4b', { value: game.debug });
void game.init.catch(error => console.error(error));
