// 网页入口（dist-v5/game/game.js）。
// 约定：U 组提供 src/v5/game/game.ts 的 `startGame(platform: PlatformV5): GameHandle` 后，改为
//   const platform = createWebPlatform(document.querySelector('canvas')!);
//   const game = startGame(platform);
//   Object.defineProperty(globalThis, '__v5', { value: game.debug });
//   void game.init.catch(error => console.error(error));
// 在那之前沿用 main.ts 的自启动（它仍直接使用 DOM 与 localStorage，所以这里暂不创建平台实例：
// web-mock 会拦截画布外的触摸默认行为，会吞掉旧 DOM 按钮的点击）。
import './main.js';
