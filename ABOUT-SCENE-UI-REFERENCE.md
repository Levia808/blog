# 关于页场景 UI 接入指南

适用于在 Hugo 博客的 `/about/` 增加独立 HTML 场景。红苹果直接使用父页的 `model-viewer`。寂静山丘、秋日湖畔、微光庭院、花与信号灯、AUREUM 博物馆、花开 · 无限绽放分别在独立的 iframe 中运行，新增 HTML 场景可从寂静山丘的接入方式开始。

## 先看这几个文件

| 文件 | 职责 |
| --- | --- |
| [about.html](themes/brutalism/layouts/_default/about.html) | 切场顺序、燕子转场、首帧、超时、重试和 iframe 销毁 |
| [about-scenes.html](themes/brutalism/layouts/partials/about-scenes.html) | 场景清单、HTML 注入、资源指纹、两组胶囊和失败提示 |
| [about-controls.js](assets/js/about-controls.js) | 工具栏状态、快捷键、全屏、焦点和父子页通信 |
| [about-select.js](assets/js/about-select.js) | 面板内的二级菜单、选中状态、方向键和焦点恢复 |
| [about-frame.html](themes/brutalism/layouts/partials/about-frame.html) | 首帧上报、暂停渲染和恢复 |
| [about-scene-ui.html](themes/brutalism/layouts/partials/about-scene-ui.html) | 在子页面绑定原有控件，映射复位和暂停操作 |
| [about-panel.html](themes/brutalism/layouts/partials/about-panel.html) | 统一面板外壳、关闭按钮、隐藏控件和苹果设置 |
| [about-panel.css](themes/brutalism/assets/css/about-panel.css) · [about-controls.css](themes/brutalism/assets/css/about-controls.css) | 共用颜色和边距、字段排版、胶囊、交互动效和减弱动态效果 |

## 新增一个场景

以下用虚构的 `mist` 场景示范。将选择器、文件名和取值范围换成作品里的实际值。

1. 将作品放进 `assets/about/misty-valley.html`。保留原件里的渲染和输入逻辑。先核对脚本数量、资源地址、画布、首帧信号、镜头复位方法，以及原设置控件的事件绑定方式。浏览器以 Blob 地址在沙箱内运行场景，贴图等资源应内嵌，不能依赖相对路径。可将无界面的场景截图放在 `assets/about/mist-scene.webp`，加载失败时会提供静态预览与重试按钮。
2. 在 `about-scenes.html` 的 `$landscapes` 中按展示顺序插入一项。每项使用唯一的 `id` 和 `slug`。模板自动生成 `#mist-scene`、带指纹的地址和重试按钮。上一场、下一场由 DOM 顺序循环计算。

   ```go-html-template
   (dict "id" "mist" "slug" "misty-valley" "label" "雾谷" "title" "Misty Valley" "style" "about-mist.html")
   ```

   **便签自动按场景分组。** 新场景沿用这份清单和父页切换流程即可，无需单独配置便签或修改数据库。请为每个场景保留固定、唯一的 `id`。例如雾谷的便签存储在 `/about/#mist-scene`，红苹果沿用 `/about/` 以兼容旧便签。修改展示名称、调整顺序、更新场景文件均不影响归属。更换 `id` 会创建新的分组，旧便签仍在原分组。不要把下线场景的 `id` 分配给其他作品。

3. 在 `themes/brutalism/layouts/partials/about-mist.html` 用局部样式隐藏原作品的标题和旧工具栏。保留画布、必要提示和原控件节点。举例说，原设置都在 `#old-tools` 内，就只隐藏 `body > #old-tools`。不要给所有 `button` 或整个画布容器加隐藏样式。
4. 选择下文的首帧接入方式。在 `about-scene-ui.html` 的 `bind()` 中添加场景分支。以下示例假设原控件已绑定事件，雾量范围是 0 到 1，复位按钮为 `#reset`，暂停按钮为 `#pause`。

   ```js
   if (scene === 'mist') {
     row('画质', get('quality'));
     range('雾量', 'fog', 100, '%');
     row('自动环绕', get('orbit'));
     // 示例中的原按钮正在播放时使用 aria-label="Pause motion"。
     const pauseButton = get('pause');
     paused = pauseButton.getAttribute('aria-label') === 'Resume motion';
     togglePlayback = () => {
       pauseButton.click();
       paused = pauseButton.getAttribute('aria-label') === 'Resume motion';
       reportPlayback();
     };
   }
   ```

   `row` 移动原控件，`range` 另建一个随输入更新的数值栏，`options` 排列一组已有按钮，`choice` 将一组按钮映射成下拉框。若原回调会读写相邻的 `output` 或在容器内查询节点，应像微光庭院一样保留原标签和容器关系。原控件依赖事件委托时，确认移动后点击仍能到达原处理器。

5. 默认复位消息会点击 `#reset`。其他 ID 或自定义相机函数需在 `scene-ui:reset` 分支显式适配。空格和左侧播放键都调用 `togglePlayback()`。示例假设原按钮同步更新标签。异步作品请在真实状态改变后上报。没有播放控制的场景省略示例中的播放逻辑，保留 `paused = null`。
6. 将新场景加入 [浏览器回归测试](tests/about-scenes.browser.cjs)。更新原来最后一场与苹果相邻的断言，覆盖两个方向和完整循环。新场景至少验证一个原生控件的实际效果。

「花开 · 无限绽放」使用 `blossom` 作为场景 ID。玫瑰、牡丹和大丽花共用这一场景的便签。在场景设置里切换花种，空格暂停或继续绽放。启用减弱动态效果时默认暂停，仍可切换花种和调整视角。

## 首帧和转场

- **本地动画**。[转场控制器](assets/js/about-flight.js) 在同一页内复用一个 Worker，[燕子绘制程序](assets/js/about-swallow.js) 随页面提供，轨迹积分和网点绘制都在设备上完成。浏览器不支持离屏画布时使用本地 Canvas，减弱动态效果时只画静态燕子。
- **复用场景**。父页按需读取 `/scenes/<slug>.html?v=<内容指纹>`，保留本页访问过的文档 Blob。切走时取消未完成的请求，回访时重新创建沙箱和 WebGL 上下文，复用已下载的文档。首次下载或首帧报错时自动重试一次。后台标签页暂停超时判断。

- **普通单模块**。当前通用模板假设源文件只有一个精确的 `<script type="module">` 和一个 `</script>`，有明确的 `</head>`、`</body>`，执行时能找到画布。模块经 `bootScene` 包装，首次成功执行传入的 `requestAnimationFrame` 回调后报告就绪。确认这一次调用确实画出了有效场景。
- **普通脚本与异步资源**。花与信号灯使用单个经典 `<script>`，在内嵌贴图解码后才发起首帧。初始化异常通过 `failScene` 回到重试界面。它的风力与三个时段复用原事件，右键平移由 [场景适配器](themes/brutalism/layouts/partials/about-bloom.html) 计算，复用场景原有相机阻尼。原作没有播放键，左侧工具栏会自动收起该按钮。
- **特殊渲染循环**。遇到多个脚本、静态 import、顶层 await、异步创建画布或引擎接管帧调度，先为该场景单独处理注入。避免通用替换误改其他脚本。秋日湖畔适配了 Three.js 的帧调度，微光庭院用 [专属适配器](themes/brutalism/layouts/partials/about-atrium.html) 观察真实就绪状态。替换压缩代码片段前用 `strings.Count` 和 `errorf` 验证只命中一次。
- **渲染时序**。首帧成功后发送一次 `about-scene:ready`，保留该帧并尊重 `holdingScene`。燕子离场、遮罩退去后，父页发送 `about-scene:play`。此时恢复渲染并绑定控件。中途切走会销毁旧 iframe，任意时刻最多一个场景 iframe。
- **失败处理**。只报告本场景初始化、渲染或 WebGL 上下文失败。使用 `about-scene:error` 进入现有重试流程。不要把扩展脚本触发的全局异常当作场景失败。普通场景默认超时 30 秒，微光庭院和博物馆为 120 秒。

父页保留 `sandbox="allow-scripts"`。仅博物馆为用户主动导出 PNG 增加 `allow-downloads`。沙箱来源可能是 `null`，消息需验证窗口身份。父页只接受当前 `frame.contentWindow`，子页只接受 `parent`。消息只携带界面状态和下列操作。

| 方向 | 消息 |
| --- | --- |
| 子页 → 父页 | `about-scene:ready`、`about-scene:error` |
| 子页 → 父页 | `{ type: 'scene-ui:playback', paused }`，`false` 表示正在播放，`true` 表示已暂停，`null` 表示没有播放控制 |
| 父页 → 子页 | `about-scene:play`、`scene-ui:reset`、`scene-ui:pause` |
| 父页 → 子页 | `{ type: 'scene-ui:state', dark, full, open, focus }`，同步主题、全屏、展开和键盘焦点 |
| 子页 → 父页 | `scene-ui:` 加 `settings`、`reset`、`full`、`hide`、`close`、`outside` 或 `pause` |
| 父页 → 博物馆 | `{ type: 'museum:key', key }`，在父页获得焦点时转交原作快捷键 |
| 博物馆 → 父页 | `{ type: 'museum:dock', right, bottom, width, height, open }`，定位右侧切场按钮并通知弹窗状态。隐藏或摄影时传 `{ type: 'museum:dock', hidden: true }` |

## 博物馆的天气联动

日常构建直接使用已入库的场景和材质。只有替换原作时才运行 `python3 scripts/import-aureum.py /path/to/AUREUM_Museum_Interactive.html`。脚本保留原作 React 控件、响应式布局、渲染和天气物理，生成 `assets/about/aureum-museum.html` 和 `assets/about/aureum/*.jpg`。不要手改生成件。原件更新时核对脚本匹配位置及材质顺序，并检查 Pages 文件大小限制。

[资源模板](themes/brutalism/layouts/partials/about-museum.html) 在构建时以原分辨率重新压缩七张材质并内嵌到博物馆文档，避免每次重建沙箱都下载材质。[博物馆适配器](assets/js/about-museum.js) 在原作绘制首帧并挂载工具栏后报告成功。

**博物馆沿用原作布局。** 不注入通用 `about-scene-ui.html`，也不重复显示父页工具栏。左侧依次是设置、镜头预设、镜头复位、全屏和自动环绕。中间保留时段、天气和屋顶按钮。三个独立弹窗、二级面板、触摸和键盘操作均由原作管理。[样式覆盖](themes/brutalism/assets/css/about-museum.css) 只调整明暗材质、字体、选中状态和博客菜单所需的避让。窄屏保留原作的上下两排。

右侧切场箭头由父页持有。子页将 `.museum-switch.glass` 放入原作的 `.dock`，与左侧工具栏同高同底。子页通知父页对齐按钮，雨雪直接使用原作所有玻璃表面的边界。保留上沿的指针事件供用户拖雪球。全屏由父页执行以保留切场箭头。摄影模式按 P 进入或退出，也可按 Esc 退出。

验收时切换大雨、雷雨、雪天，观察地面湿度、屋顶积雪、面板与两侧胶囊边缘的水滴和积雪。沿上沿拖动积雪并向上抛出，确认视角保持不动。隐藏再恢复控件、进入全屏、旋转屏幕后检查碰撞位置。确认导出图片不含工具栏，贴图请求失败可重试。

## 共用面板的视觉与交互约定

- 左下角 `.scene-tools` 放设置、恢复视角和浏览器支持的全屏按钮。播放键按需从末端伸出。右下角 `.scene-switch` 只放上一场、下一场。胶囊等高同底，中间空白能直接拖动画面。两个胶囊由父页持有，子页面只复用设置面板。
- 播放与暂停用左侧胶囊中的同一个按钮。每次收到 `about-scene:play` 时自动上报状态。连续切换可播放场景时保留按钮，只有能力变化才伸缩 44px。图标旋入或旋出，宽度轻微回弹。切场开始时不要清空上一次的播放能力。山丘的按钮只控制昼夜循环，手动选时段会将循环暂停。苹果的自动环绕仍是独立开关。
- 二态功能直接使用复选开关。画质、镜头、循环速度等多选一的字段使用 `row('名称', select)` 或 `choice(...)`。在 `bind()` 末尾，`scenePicker(panel)` 会将带文字标签的单选下拉框接入统一二级菜单。保留原 `select` 作为实时读数，选中不同值时按顺序派发 `input` 和 `change`。
- 时段这类少量互斥选项使用 `options('选择时段', buttons)`。初值取自原按钮的 `aria-pressed`。点击后同一块底色滑向新选项，支持连续反向切换。函数返回清除高亮的回调，手动调整时间或恢复自动循环时调用。开关圆点和选项底色使用各自的回弹幅度。
- 连续参数使用原生 `input[type="range"]`。让标签文字、滑条、数值直接放在同一个 `label` 中。拖动时共用面板会标记 `data-sliding`，隐藏轨道并模糊其余内容，只保留清晰的圆点。松手、取消触摸、失去指针捕获或窗口失焦后恢复。保留原生输入事件和纵向滚动，键盘微调时数值始终可见。
- 二级菜单与一级内容是同级节点。只模糊并禁用 `.panel-main`，让 `.panel-submenu` 保持清晰、独立滚动。上下键移动焦点，Home 和 End 跳至首尾，回车或空格确认。Esc、返回键或点击模糊区域会取消选择并恢复原按钮焦点。再次按 Esc 关闭设置。
- 胶囊与面板的背景不透明度均为 **30%**，共用 `--scene-glass` 和 `--scene-filter`。保持文字和图标清晰。面板从左侧设置按钮上方展开，标签靠左、滑杆两端对齐、数值等宽靠右。窄屏允许面板内部滚动，给手机菜单留出空间。
- 切场时关闭展开面板。**两组胶囊都留在原位**，通过 `.scene-tools[inert]` 暂停左侧输入，保留切场操作。首帧失败时显示重试或静态预览。手动隐藏时两组一起退出，轻触画面恢复。
- 使用现有的 `inert` 和 CSS 过渡。开合可以从当前进度反向，关闭即停止接收输入。减弱动态效果时直接显示最终状态。
- 画布上**左键拖动旋转，右键拖动平移**，滚轮和双指缩放。只在画布内阻止右键菜单。复位要同时还原相机方向、缩放和观察目标。平移应按相机朝向与缩放比例换算位移，避免改写初始镜头。保留作品专属操作，例如秋日湖畔的左键轻点水面。右键和拖动不能触发这类点击效果。
- 快捷键为 S 设置、R 或 Home 复位、F 全屏、H 隐藏或恢复、Esc 关闭、空格切换当前场景动态。表单优先使用原生按键。键盘打开后焦点进入关闭按钮，按 Esc 后回到设置按钮。

## 本地验收

在项目根目录运行。已有 1313 预览时直接使用，另开终端执行测试。浏览器测试需要 Node 能加载 Playwright，并能启动支持 WebGL 2 的 Chromium。可通过 `CHROME_BIN` 指定 Chrome 可执行文件。

```sh
hugo server --bind 127.0.0.1 --port 1313 --baseURL http://127.0.0.1:1313/ --disableFastRender --renderToMemory
```

```sh
node tests/about-apple.browser.cjs
node tests/about-scenes.browser.cjs
hugo --minify --destination "$(mktemp -d)"
```

打开 [本地关于页](http://127.0.0.1:1313/about/)。检查桌面明暗背景、320px 窄屏、手机横屏、全屏和减弱动态效果。快速开合面板，在加载时反向切场，确认胶囊不消失、不移位，旧场景不接收输入。检查长面板可滚到底、音乐入口不挡字段、点击画布能收起面板。禁用 WebGL 后验证重试与返回路径。报告中分开说明自动化测试、设备模拟和真机结果。

逐场检查左右键拖动、缩放后的平移、视角复位和作品专属点击。快速反向切换时段，确认底色最终与文字居中对齐。拖动滑条并在面板外松手，检查圆点跟手、数值更新、其余内容恢复清晰。再用方向键微调并在触屏模拟中取消一次拖动。
