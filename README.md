# Black Cat Studio

小黑猫的互动展台和 SVG 动画工作台。展台、工作台和 npm 运行时共用角色、动作和状态机。

![宣传页](docs/images/landing.png)

## 体验地址

<https://jachy-h.github.io/black-cat-studio/>

- 宣传页：可试玩 18 个动作，支持左右转向、暂停、继续、复位和鼠标跟随。跟随默认关闭。
- 工作台：`/studio.html`，编辑姿态、动画、状态机并导出 SVG、PNG 和精灵图。


## 快速开始

需要 Node.js 22.18+ 和 pnpm。

```sh
pnpm install
pnpm dev
```

- `/` 打开宣传页。
- `/studio.html` 打开动画工作台。
- `pnpm build` 生成 `dist/`，用 `pnpm preview` 预览。

在其他项目中使用：

```sh
pnpm add @jachy/black-cat
```

```ts
import { mountBlackCat } from '@jachy/black-cat'

const cat = mountBlackCat('#cat')
cat.play('run')
```

从 0.4.0 起，可以用 `cat.attach('push-contact', svgElement)` 给「推东西」加道具，或用 `head-top`、`ground` 加帽子和影子。用法见[运行时文档](packages/black-cat-runtime/README.md#挂载自己的-svg-道具)。

在「行为实验场」开启「跟随鼠标」即可试调眼睛和头部的幅度。网页集成时可用 `mountBlackCat('#cat', { pointerTracking: true })` 开启。详细配置见[运行时文档](packages/black-cat-runtime/README.md#跟随鼠标)。

## 发布

登录 npm 后，在根目录执行：

```sh
npm run pub
```

默认递增 patch 版本，并依次运行测试、构建（宣传页、工作台和运行时）、更新 `package.json`、发布到 npm。需要 minor、major 或指定版本时：

```sh
npm run pub -- minor
npm run pub -- 0.4.0
```

发布前可用 `npm run pub -- --dry-run` 预演（结束后还原版本号）。`npm run pub -- none` 只发布当前版本。脚本不会自动提交或推送 git，发布成功后按提示手动提交 `package.json` 和 tag。
