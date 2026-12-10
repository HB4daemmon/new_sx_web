import './wx-bootstrap.js';
import 'pixi.js/unsafe-eval';
import { createWxPlatform, type WxGameApi } from '../platform/wxgame.js';
import { startPixiDemo } from './demo.js';
import { installWxDOMAdapter } from './wx-dom.js';

declare const wx: WxGameApi;
declare const GameGlobal: typeof globalThis;

const platform = createWxPlatform(wx);
installWxDOMAdapter(wx, platform.canvas);
startPixiDemo(platform, true).then(demo => {
  Object.assign(GameGlobal, { __v4bPixi: demo.state });
}).catch(error => console.error(error));
