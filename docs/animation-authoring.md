# 创作可复用动画

## 从已有姿态开始

`public/assets/poses/stand.json` 使用母版的静态属性。其他姿态只记录不同的通道值。先在画布查看起始与结束姿态，再添加具有重量感的中间帧。接地前后的脚掌应停在共同地线，跳跃先蓄力、再伸展、最后压缩。动作的头、耳和尾巴可错开关键帧。姿态和动画都直接从 JSON 载入。

## 示例：听到声响

将下例保存为 `public/assets/animations/hear-sound.json`，或通过工具栏导入。耳朵先抬起，头部和瞳孔随后望向声源，最后回到待机。它可以在站姿上单次预览，也可以作为局部动作叠加到坐姿。

```json
{
  "id": "hear-sound",
  "name": "HearSound",
  "category": "local",
  "duration": 1400,
  "loop": false,
  "startPose": "stand",
  "endPose": "stand",
  "layer": 2,
  "blend": "add",
  "weight": 1,
  "priority": 4,
  "interrupt": "safe",
  "interruptAt": [540, 1020],
  "events": [{ "time": 140, "name": "sound-noticed" }],
  "tracks": [
    {
      "part": "EarLeft",
      "channel": "rotation",
      "keys": [
        { "time": 0, "value": 0, "ease": "out" },
        { "time": 120, "value": -12, "ease": "inOut" },
        { "time": 420, "value": -7, "ease": "inOut" },
        { "time": 1020, "value": -4, "ease": "inOut" },
        { "time": 1400, "value": 0, "ease": "linear" }
      ]
    },
    {
      "part": "EarRight",
      "channel": "rotation",
      "keys": [
        { "time": 0, "value": 0, "ease": "out" },
        { "time": 170, "value": 7, "ease": "inOut" },
        { "time": 780, "value": 5, "ease": "inOut" },
        { "time": 1400, "value": 0, "ease": "linear" }
      ]
    },
    {
      "part": "Head",
      "channel": "rotation",
      "keys": [
        { "time": 0, "value": 0, "ease": "linear" },
        { "time": 130, "value": 0, "ease": "out" },
        { "time": 400, "value": -9, "ease": "inOut" },
        { "time": 860, "value": -7, "ease": "inOut" },
        { "time": 1400, "value": 0, "ease": "linear" }
      ]
    },
    {
      "part": "PupilLeft",
      "channel": "position",
      "keys": [
        { "time": 0, "value": [0, 0], "ease": "linear" },
        { "time": 180, "value": [0, 0], "ease": "out" },
        { "time": 320, "value": [-3, -1], "ease": "inOut" },
        { "time": 790, "value": [-3, -1], "ease": "inOut" },
        { "time": 1400, "value": [0, 0], "ease": "linear" }
      ]
    },
    {
      "part": "PupilRight",
      "channel": "position",
      "keys": [
        { "time": 0, "value": [0, 0], "ease": "linear" },
        { "time": 180, "value": [0, 0], "ease": "out" },
        { "time": 330, "value": [-2, -1], "ease": "inOut" },
        { "time": 790, "value": [-2, -1], "ease": "inOut" },
        { "time": 1400, "value": [0, 0], "ease": "linear" }
      ]
    }
  ]
}
```

## 制作表情与过渡

表情放到 `public/assets/expressions/`，使用 `category: "expression"`、`layer: 3`。瞳孔自动按眼型剪裁。闭眼路径可沿原有拓扑压成朝上或朝下的细弧，同时把瞳孔和高光的不透明度降到 0。找不到合适的动作轨道时，参考 `happy.json` 和 `fall-asleep.json`。

过渡放到 `public/assets/animations/`。在状态机中配置 `from`、`to`、`clip`、`blend` 和可选的 `condition`。同一姿态的轻微变化可以省略 `clip`，使用混合时长。起跑、刹车、坐下和起身使用专用动画，让重心经过负责支撑的腿。普通条件为测试标记或调用方传入的 `Behavior.flags`。保留标记 `clip-ended` 在单次状态动作结束时自动触发。

关键帧支持数值、二维向量、布尔值、路径或四个尾部控制点。路径使用绝对 Bézier 曲线，命令数量、顺序及参数需匹配。四组尾部点依次是尾根、两个曲线把手和尾尖。尾巴路径由控制点生成。`step` 保持左帧到下一个关键时间。编辑姿态时保存绝对属性；叠加动画的 `add` 通道保存相对偏移。

## 嵌入其他项目

JavaScript 或 TypeScript 项目可以安装 [Black Cat Studio 运行时包](../packages/black-cat-runtime/README.md)。包内附项目的角色、动作与过渡数据，调用方使用 `mountBlackCat()` 挂载，或通过 `createBlackCat()` 接入自己的渲染循环。打包与升级方式见 [项目说明](../README.md#在其他项目中使用)。

游戏可读取 `frames.json` 的帧矩形、持续时间、循环标志及锚点。导出帧共用画布和锚点，渲染时将锚点对齐到目标世界坐标，再给角色整体施加位移。

## 用帧图验收动作

用 Playwright 和本机 Chrome 生成修复前后的帧图。

```sh
BLACK_CAT_REVIEW_DIR=artifacts/motion-before pnpm review:motion
# 修复并保存资产后复拍
pnpm review:motion
```

每个输出目录都有索引 `index.html` 和时间清单 `manifest.json`。PNG 按动作、姿态、表情、特效、状态和转换命名，格子下方是毫秒时间。取样会保留首尾、关键帧、事件帧、安全中断点和循环接缝，并在相邻取样点之间补帧。状态转换与快速切换另用状态机实跑，便于查出只在混合时出现的断层。

1. 在帧图按时间查看支撑爪、尾根、眼和耳。地线是母版的 `y=207`，跳跃用它检查离地与落地。确认旋风、速线和跑尘只在高速段出现。
2. 用工作台的「角色对照」核对原图。发现异常时记录资产 ID、毫秒时间和对应帧图，再修改 JSON 或采样逻辑。
3. 用另一目录复拍，查看问题帧和相邻帧，再试一次从其他姿态中途触发该动作。确认画面后再更新受影响的关键帧基准。

## 骨骼与自然运动

在「角色对照」中打开「显示身体区域」，可以用母版的标准静止姿态核对锚点、旋转中心、解剖父级和 SVG 绘制层。「骨骼与姿态」可以切换 FK 和 IK。FK 下拖动选中骨骼的端点或调整局部角度，IK 下拖动四只脚掌的目标。身体高度和重心由根节点位移驱动。

「保存为姿态资产」把预览写成可供现有动画时间轴使用的姿态。「设为项目静止姿态」把当前骨骼姿态和对应轮廓写进项目的绑定数据。蒙皮权重按部件的路径锚点和控制柄保存，权重自动归一化。橙色是骨架，青色圆点是脚掌目标或权重影响点。保存项目后改动保存在当前浏览器，可通过完整项目 JSON 导出。

在「行为实验场 → 自然运动」里，可以选择慢走、小跑、快跑，并在移动中改变速度或触发其他动作。打开运动调试可查看可达范围、世界触点在当前视口的位置、足迹轨迹、重心、步态相位、状态和混合权重。时间轴可回看当前场景的速度和动作指令。选择相同的种子可以复现次级运动。

自然运动使用独立的身体语义、骨骼和可选的蒙皮数据。完整项目仍用 `version: 1`，新增的 `character` 和 `motion` 字段各自包含版本。旧项目可以沿用原有 SVG 和动作数据。对于同一轨道的路径插值，继续保持 SVG 命令和控制点顺序兼容。
