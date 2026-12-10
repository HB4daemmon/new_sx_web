# V4-B 微信小游戏构建与上传

在仓库根目录使用 Node.js 22 或更新版本。

```sh
npm ci --no-audit
npm ci --prefix tools/wx-ci --no-audit
npm run build:wxgame
npm run wx:check
```

`build:wxgame` 输出可导入微信开发者工具的 `dist-wxgame/`。
`wx:check` 使用微信 CI 编译器验证小游戏工程并生成 `build/wx-ci/compiled.zip`，
可在依赖安装后离线运行。两条命令都会报告主包大小。

## 网页与模拟测试

- `npm run dev:v4b` 构建并启动端口 4176。`/` 是 Canvas2D 试玩，`/pixi.html` 是 Pixi 演示。
- `npm run test:v4b` 构建并运行单元测试。
- `npm run test:v4b:web` 检查两个网页入口，需要网页服务运行。
- `npm run test:wxgame` 在 Chromium 中用本地 wx shim 运行生成的小游戏，需要先构建微信包。
- 浏览器测试用仓库的 Playwright launcher，可通过 `PLAYWRIGHT_MODULE` 指定单独安装的 Playwright 路径。

## 体验预览与上传

设置 `WX_APPID` 与 `WX_PRIVATE_KEY_PATH`。也可把这两个字段写入本机
`var/wx-ci/credentials.json`。构建会为该目录生成忽略规则。本地配置中的相对私钥路径
以 `var/wx-ci/` 为基准，环境变量中的相对路径以仓库根为基准。

```sh
npm run build:wxgame
node scripts/wx-upload.mjs --preview
node scripts/wx-upload.mjs --upload
```

预览二维码保存到 `var/wx-ci/preview.jpg`。上传版本和说明取 `WX_VERSION` 及 `WX_DESC`，
默认版本为 `0.1.0`。两种发布模式都需要有上传权限的小游戏 AppID、私钥和已放行的出口 IP。

## 依赖

- PixiJS `8.12.0` 提供 WebGL 渲染、图集解析和着色器。小游戏入口启用 Pixi 的兼容模式，运行时可绕过动态代码生成。
- esbuild `0.25.8` 构建网页 ESM 和微信单文件入口。严格类型检查由 TypeScript 执行。
- sharp `0.34.3` 通过 libvips 解码 WebP 并生成带扩边的图集。网页输出 WebP，微信输出保留透明度的索引色 PNG，后者符合离线 CI 的文件类型规则。
- miniprogram-ci `2.1.14` 独立安装。该版本引用了旧版 Less 文件布局，因此这里通过 override 固定 Less `4.2.0`。发布脚本调用该版本未包裹遥测的上传和预览函数。
