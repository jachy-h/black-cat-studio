# Black Cat Studio

小黑猫的互动展台和 SVG 动画工作台。展台、工作台和 npm 运行时共用角色、动作和状态机。

## 启动

需要 Node.js 22.18+ 和 pnpm。构建采用 Vite 8。

```sh
pnpm install
pnpm dev
```

- `/` 打开宣传页。可试玩 17 个动作，包括推箱的「慢慢推」、旧版腿部转圈的「推东西」和四爪「奔跑」。支持暂停、继续和复位。系统设置为减少动态效果时，点击动作后才播放。
- `/studio.html` 打开动画工作台。宣传页的「打开工作台」入口只在本地（`localhost`、`127.0.0.1`、`[::1]`）启动时显示，线上部署时自动隐藏。
- 运行 `pnpm build` 生成 `dist/`，用 `pnpm preview` 或静态 HTTP 服务预览两个入口。

## 发布到 GitHub Pages

推送到 `main` 后，[部署工作流](.github/workflows/deploy-pages.yml) 会自动构建并发布 `dist/`。线上地址为 <https://jachy-h.github.io/black-cat-studio/>，宣传页在根路径，工作台在 `/studio.html`。

CI 中 Vite 使用 `/<仓库名>/` 作为 `base`，本地开发和 `pnpm build` 仍使用根路径。首次部署需要在仓库 Settings → Pages 将来源设为 GitHub Actions（`GITHUB_TOKEN` 没有创建 Pages 站点的权限，无法由工作流代办）。

## 工作区

- **动画工作台**支持编辑基础姿态、动画属性和关键帧。点击画布上的小黑猫或选择部件，拖动下方工具栏对应的画布控件，或输入右侧属性。缩放的角点保持比例，轴向方块分别调整 X 和 Y。拖动旋转中心会保持造型位置。编辑动画时，松开鼠标会写入当前时间的关键帧。时间轴支持拖动播放头及关键帧。保存将项目写入当前浏览器，完整项目 JSON 可迁移到其他浏览器。
- **角色对照**支持同坐标并排查看、原图叠加、透明度调整，以及导入参考图片。
- **状态机**支持编辑转换动画、混合时长和条件，并测试跨状态路径。
- **行为实验场**支持连续触发动作、自动演出、快速切换和叠加表情。
- **导出**提供透明 SVG、可编辑 SVG 母版、JSON、单帧透明 PNG、PNG 序列和精灵图。序列与精灵图使用 ZIP 打包并附帧数据，精灵图支持自定义行列。可导入工作台母版或带已知部件 ID、采用母版坐标的 SVG 路径。GIF 留待后续版本。

## 在其他项目中使用

在目标项目安装 `@jachy/black-cat`，并挂载到页面已有的容器。

```sh
pnpm add @jachy/black-cat
```

```ts
import { mountBlackCat } from '@jachy/black-cat'

const cat = mountBlackCat('#cat')
cat.play('run')
```

角色和动作文件继续在 `public/assets/` 中维护。

### 从项目根目录发布

在装有开发依赖的 Black Cat Studio 项目根目录运行：

```sh
npm login
npm publish
```

`npm publish` 自动生成运行时 JS 和类型声明。使用 [根目录包清单](package.json) 管理公开包的版本。发布新版本前更新版本号，可以先用 `npm pack --dry-run` 检查包内容。

### 本地分发

`pnpm runtime:pack` 会按根目录版本生成归档，例如 `artifacts/jachy-black-cat-0.3.1.tgz`。如果改动只保存在浏览器工作台，先导出完整项目 JSON，再运行 `pnpm runtime:pack --project /路径/black-cat-project.json` 打包该快照。

更多调用方式见 [运行时文档](packages/black-cat-runtime/README.md)。运行 `pnpm test:runtime` 可在临时消费项目内验证安装、TypeScript 类型和动作切换。传入 `--browser` 可增加浏览器挂载与卸载测试。

## 验证

```sh
pnpm test
pnpm build
```

浏览器检查需可用的 Playwright 和 Chrome。保持 Vite 运行，执行 `pnpm test:landing` 检验宣传页，执行 `pnpm test:browser` 检验工作台。如 Playwright 安装在外部，可通过 `BLACK_CAT_PLAYWRIGHT` 指定其 `index.mjs` 的绝对路径。测试默认使用 `http://127.0.0.1:5173`，可用 `BLACK_CAT_URL` 覆盖。宣传页的多尺寸截图保存在 `artifacts/landing/`。

`tests/visual/` 保存站、坐、眨眼、坐下中段、跳跃、睡眠和奔跑关键帧的截图基准，另有趴卧与双脚站立截图。建议使用相同操作系统和同版 Chrome 比对截图。视觉变化核对无误后运行 `pnpm test:browser --update` 更新。单元测试校验采样稳定性、循环、形变、中断、条件路由和不同刷新率下的计时。浏览器测试操作实际编辑器并读取导出文件检查透明边距、尺寸、帧顺序与锚点。

`pnpm review:motion` 会生成全量动作帧图及索引 `artifacts/motion-review/index.html`。PNG 标有采样时间与地线，可用来核对起落、过渡和循环接缝。保存修复前帧图时，用 `BLACK_CAT_REVIEW_DIR` 指定独立目录。取帧和复查方法见 [动画创作指南](docs/animation-authoring.md#用帧图验收动作)。

## 扩展

- [角色规范](docs/character-design.md)
- [动画创作指南](docs/animation-authoring.md)
- [实现阶段](docs/implementation-plan.md)
- [协作指南](AGENTS.md)
