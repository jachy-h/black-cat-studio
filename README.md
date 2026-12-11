# Black Cat Studio

小黑猫的互动展台和 SVG 动画工作台。展台、工作台和 npm 运行时共用角色、动作和状态机。

![宣传页](docs/images/landing.png)

## 体验地址

<https://jachy-h.github.io/black-cat-studio/>

- 宣传页：可试玩 18 个动作，支持暂停、继续和复位。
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
