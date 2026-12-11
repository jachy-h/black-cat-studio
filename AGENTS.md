# Black Cat Studio 协作指南

## 角色

原始参考图是角色造型的依据。以 [角色规范](docs/character-design.md) 和工作台的「角色对照」为准。保留朝右的四分之三视角、墨黑头型、圆钝耳尖、透视不同的金色双眼、右侧瞳孔及高光。常驻外观包含躯干、耳、眼、四爪和尾巴。高速跑步才绘制腿部旋风、跑速线和跑尘。资产使用透明背景。

母版数据为 `public/assets/character/rig.json`。`pnpm generate:svg` 从同一数据生成可重新导入的 `black-cat.svg`。新增动画或表情在各自 JSON 中描述；如需修改稳定母版，先检查相关姿态、旧动画和视觉基准。

## 部件及坐标

`Root` 是父级和锚点来源。`Body` 的子部件为 `Head` 和 `Tail`。`Head` 挂两只耳与两只眼，每只眼挂瞳孔及相应高光。四肢挂在根节点上，便于保持脚底接地。近侧是 `Left` 或 `Near`，远侧是 `Right` 或 `Far`。`Effects` 集中管理特效。部件 ID 用 PascalCase，资产 ID 用 kebab-case。

画布为 320 × 260，锚点为 (160, 207)。部件的 Bézier 路径以母版的 (63, 65) 偏移为起点，子级变换在父级坐标中计算。向右为正 x，向下为正 y，顺时针为正角度，单位为度。`position` 是相对部件静止位置的偏移。`pivot` 使用母版路径坐标，`z` 决定全局绘制顺序。

## 动画和状态

- 时间统一为毫秒。关键帧按时间升序，每条轨道唯一标识为 `part + channel`。关键帧的 `ease` 控制到下一帧的插值。
- 依次计算全身、局部、表情和特效。层内优先级由低到高，权重为 0–1。`replace` 对目标值插值，`add` 将位置、角度和尾巴控制点作为偏移，缩放作为乘数。轨道可以覆盖动作的混合模式。
- 身体轮廓和肢体形变使用相同命令和参数顺序的路径。若新增不兼容的路径，先画兼容的中间造型；确需替换时用 `step` 并检查切点。
- 在相应目录新增单个动画、姿态或表情 JSON。参考 [动画创作指南](docs/animation-authoring.md) 的完整示例。表情仅控制面部和头部。
- 在 `public/assets/state-machine/default.json` 添加持续状态与过渡，优先复用 Idle、Sit 和 Lie 等已有路径。涉及接地、受力或大幅轮廓变化时编写专用过渡。通过 `interrupt`、`interruptAt` 配置中断。用行为实验场快速交叉触发动作，确认切换从实际采样姿态起步。
- 从 `packages/animation-core/` 导入采样和状态机，从 `packages/svg-renderer/` 导入 SVG 输出。核心包不得依赖 Vue 或 DOM。
- 下游项目通过 `@jachy/black-cat` 使用角色。运行 `pnpm runtime:pack` 将工作台的角色与动画打进运行时包，并用 `pnpm test:runtime` 验证安装后的效果。对外升级时先登录 npm，再从根目录执行 `npm run pub`：默认递增 patch 版本，依次运行测试、构建、更新 `package.json` 并发布，不会自动提交或推送 git。需要 minor、major 或指定版本时用 `npm run pub -- minor`、`npm run pub -- 0.4.0`；发布前可用 `npm run pub -- --dry-run` 预演。

## 展示页

- 每次新增动作、行为或造型，都要在同一次改动中为首页展示页（`/`）补上对应演示。动作提供试玩入口，行为提供可操作的入口或可复现的触发方式，造型提供可直接查看的预览。过渡可以通过切换相关动作来演示。
- 验收时用桌面和窄屏打开首页，确认能找到新增内容并看到实际效果。涉及试玩交互或排版时，运行 `pnpm test:landing`。

## 验证

执行 `pnpm test` 和 `pnpm build`。运行 `pnpm dev` 后，用「角色对照」对齐原图，检查近远眼、耳尖、脚底、尾根和过渡中间帧。浏览器测试与基准更新命令见 [README](README.md)。只在造型变更经核对后更新对应的关键帧基准。

<!-- aspec:begin -->
<!-- aspec 0.3.0 · auto-generated, do not edit · src ~/.aspec -->

## Version Control
For every versioned development task:

1. Write the proposed implementation plan to `docs/vx.y.z-plan.md` and create or update the matching `docs/vx.y.z-progress.md`.
2. Present the plan to the user and wait for their explicit approval before changing source code, tests, version metadata, generated artifacts, or release assets for that version.
3. If review feedback changes the scope or approach, update the plan and present the revised plan again. Do not begin development until the revised plan is explicitly approved.
4. After approval, continuously update `docs/vx.y.z-progress.md` while implementing and verifying the work. Keep unfinished, blocked, and verified items distinct.

## Documentation
For every document you write:

1. Write it in Markdown (`.md`), or in HTML (`.html`) when layout, embedded media, or styling actually requires it. Markdown is the default.
2. Never produce `.txt`, `.docx`, `.pdf`, `.xlsx`, or other word-processor/office formats unless the user explicitly asks for that format by name.
3. Keep prose plain and skimmable: headings, short paragraphs, lists, and tables where they help. No screenshots of text, no images of tables.
4. Put project documents under `docs/` with a descriptive filename in the project's existing style; update the existing file instead of creating a near-duplicate.
<!-- aspec:end -->
