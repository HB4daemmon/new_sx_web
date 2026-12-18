// 微信小游戏入口（dist-wxgame-v5/game.js，IIFE）。
// 顺序要求：wx-bootstrap 必须最先执行（Pixi 导入时读取 Intl），unsafe-eval 让 Pixi 不生成动态代码。
import '../render/wx-bootstrap.js';
import 'pixi.js/unsafe-eval';
import { createWxPlatform, type WxGameApi } from '../platform/wxgame.js';
import { installWxDOMAdapter } from '../render/wx-dom.js';
import { startGame } from './game.js';

declare const wx: WxGameApi;
declare const GameGlobal: typeof globalThis;

const platform = createWxPlatform(wx);
installWxDOMAdapter(wx, platform.canvas);
const game = startGame(platform);
Object.defineProperty(GameGlobal, '__v5', { value: game.debug });
void game.init.catch(error => console.error(error));
