# Black Cat Studio Runtime

一个包内含小黑猫的 SVG 角色、姿态、动画和状态机。可以在任意前端框架里使用。

## 在网页里使用

安装运行时包：

```sh
pnpm add @jachy/black-cat
```

准备一个容器，根据项目需要调整容器宽度：

```html
<div id="cat" style="width: 180px"></div>
```

```ts
import { mountBlackCat } from '@jachy/black-cat'

const cat = mountBlackCat('#cat')
cat.play('run')
cat.setExpression('curious')
```

`mountBlackCat` 也接受 DOM 元素。组件卸载时调用 `cat.destroy()`。它会停止动画并移除自己创建的 SVG。

| 调用 | 用途 |
| --- | --- |
| `cat.play('sit')` | 请求进入状态，由状态机选择过渡。常用状态包括 `idle`、`sit`、`hug-star`、`walk`、`run`、`push`、`spin-push`、`jump`、`lie` 和 `sleep`。也可以传入绑定到状态的循环动画 ID，例如 `run-loop` 或 `push-loop`。 |
| `cat.playAction('wave')` | 在匹配的姿态上播放单次动作。例如先切到 `sit`，再挥爪。 |
| `cat.setExpression('happy')` | 应用表情。传入 `null` 恢复状态默认表情。 |
| `cat.setLayer('tail-swing')` | 启用局部动作或特效。第二个参数传 `false` 可关闭。 |
| `cat.pause()` / `cat.resume()` | 暂停或继续浏览器播放。 |
| `cat.state` / `cat.destination` | 读取实际状态及待到达的目标状态。 |

动作请求返回布尔值。返回 `false` 时可以读取 `cat.error`。用 `cat.states` 查看包内状态 ID。挂载时可用 `initialState` 指定初始状态，并通过 `onEvent` 接收脚掌接触、起跳等动画事件。

从 0.3.1 起，`cat.play('push')` 播放「慢慢推」，沿用原有推箱动作及 `push-contact` 和 `push-step` 事件。`cat.play('spin-push')` 播放「推东西」，使用 0.2.0 的腿部转圈动作。`cat.play('run')` 播放四爪奔跑。

从 0.3.2 起，`cat.play('hug-star')` 进入「抱星星」坐姿，星星会一直抱在胸前；切换到其他状态时自动放下。

## 切换朝向

```ts
const cat = mountBlackCat('#cat', { facing: 'left' })
cat.play('run')
cat.setFacing('right')
```

`mountBlackCat` 和 `createBlackCat` 都接受 `facing: 'left' | 'right'`，默认朝右。用 `cat.facing` 读取当前朝向。调用 `cat.setFacing()` 会立即切换当前帧的朝向，继续当前动作、过渡和表情。暂停时也可以切换。

朝左时，小猫和挂点一起沿脚底锚点镜像。挂点矩阵也会翻转道具的局部横轴。比如挂在前爪上的球会随爪子换边。开启鼠标跟随后，小猫会继续看向屏幕上的指针。

## 跟随鼠标

```ts
const cat = mountBlackCat('#cat', {
  pointerTracking: { eyes: 1, head: 0.5, scope: 'element' },
})

cat.setPointerTracking({ head: 0 }) // 只用眼睛跟随
cat.setPointerTracking(false)      // 收回视线和头部偏移
```

跟随默认关闭。`true` 开启并采用预设（眼睛 1、头部 0.5、范围 `'element'`）。传入配置对象时，只更新指定的选项。眼睛和头部强度分别接受 0 至 1。将范围设为 `'window'` 可监听整个页面。离开监听范围或窗口失焦后，跟随偏移会平滑收回。

站立待机、坐姿和趴姿可以跟随，趴姿的头部幅度更小。已有动作与表情优先控制各自的部件。暂停时画面保持在当前帧，调用 `advance(milliseconds)` 仍可手动推进动画和跟随。

## 挂载自己的 SVG 道具

从 0.4.0 起，`cat.attach(name, node)` 可把一个 SVG 元素挂到角色上。把道具的接触位置画在它自己的坐标原点。

| 挂点 | 位置 | 默认顺序 |
| --- | --- | --- |
| `push-contact` | 「推东西」的近侧前爪，爪子伸出接触时显示，道具保持直立 | 猫后 |
| `head-top` | 两耳之间，随头部旋转和缩放 | 猫前 |
| `ground` | 根节点的脚底锚点，道具保持水平 | 猫后 |

```ts
const ball = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
ball.setAttribute('cx', '17')
ball.setAttribute('r', '18')
ball.setAttribute('fill', '#efad61')

const detach = cat.attach('push-contact', ball)
cat.play('spin-push')
// 取下道具时调用 detach()
```

球的左缘略过原点，前爪可以盖住球边。`cat.attach(name, node, { layer: 'front' })` 可把道具移到猫前。也可以传入 `layer: 'back'`，同一层按挂载顺序绘制。播放器会移动原节点，在每一帧更新它的位置。再次挂载同一个节点会把它移到新挂点。`detach()` 可重复调用，`cat.destroy()` 会取下该实例的全部道具。

## 接入自己的渲染循环

`createBlackCat()` 可在无 DOM 的环境中使用。自行传入每次更新的毫秒数：

```ts
import { createBlackCat } from '@jachy/black-cat'

const cat = createBlackCat({ initialState: 'sleep' })
cat.play('run')
cat.advance(16.67)
const svg = cat.svg()
```

`cat.size` 和 `cat.anchor` 提供固定画布尺寸和角色锚点。角色、动作及过渡统一在 Black Cat Studio 中维护，使用方通过升级依赖获取更新。

`cat.getAttachmentPoint(name)` 返回当前帧的 `{ matrix, visible }`。矩阵的六个值与 SVG 的 `matrix(a b c d x y)` 顺序相同，坐标与 `cat.svg()` 共用画布。仅当 `visible` 为真时绘制道具。可把矩阵用于 SVG 的 `transform`，也可以传给 Canvas 2D 的 `ctx.transform(...matrix)`。

## 自然运动

`createNaturalBlackCat` 提供独立的 SVG 播放实例。应用推进毫秒时间并读取 SVG，通过 `distance` 获得累计的角色位移，可用于移动角色或滚动场景。

```ts
import { createNaturalBlackCat } from '@jachy/black-cat'

const cat = createNaturalBlackCat({ facing: 'right', seed: 291 })
cat.setSpeed(45)
cat.advance(16.67)
const svg = cat.svg()
```

速度单位为母版像素每秒，慢走、小跑和快跑的试玩速度分别为 25、45、77。调用 `setSpeed(0)` 可减速停下。`play()` 可接收 `sit`、`lie`、`sleep`、`jump`、`wake-stretch`、`reach`、`groom`、`startle` 和 `observe`。`lookAt([x, y])` 使用当前朝向的 SVG 视口坐标，调用 `lookAt()` 可清除目标。
