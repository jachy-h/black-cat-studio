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
