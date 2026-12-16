import { createWebPlatform } from '../platform/web-mock.js';
import { startGame } from './game.js';
import { mountWorkbench } from './workbench.js';

const platform = createWebPlatform();
// 玩家界面只在暂停菜单里保留试剑台入口；悬浮按钮是开发工具，?debug=1 才出现。
const floating = platform.launchQuery().debug === '1';
const game = startGame(platform, false, host => mountWorkbench(host, floating));
Object.defineProperty(globalThis, '__v4b', { value: game.debug });
void game.init.catch(error => console.error(error));
