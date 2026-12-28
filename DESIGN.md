# Levia’s blog — interface design system

This is the project’s own design guide. It adapts the Apple and Linear references in the `awesome-design-md` collection, while preserving the blog’s existing Swiss/editorial identity rather than copying either brand.

## Scope

The public website and installed PWA follow the editorial rules below. The management workspace at `/admin/` has its own [后台管理设计规范](#后台管理设计规范). Its color tokens, sidebar, theme storage and scroll indicator are scoped to that workspace.

## Visual direction

- Quiet editorial surfaces: content and typography lead; navigation stays compact and low-contrast until active.
- Keep the gray accent, neutral light canvas, near-black dark canvas, local fonts, and hairline dividers. Do not introduce a new brand gradient or a second accent color.
- Borrow the Apple reference’s edge-to-edge treatment and careful safe-area handling on phones, and the Linear reference’s restrained hierarchy, precise spacing, and sparse accent use.
- Preserve the desktop header, the identity and search controls on mobile, and both launch experiences.

## Mobile and PWA navigation

- Use one rounded floating menu on the mobile website and in the installed PWA, without a duplicate bottom navigation bar.
- Drag the handle to a side and release it to tuck it against the edge. Restore the last edge and vertical position before rendering the handle.
- Open the page links into an inward-facing arc with background blur. Keep page transitions, touch targets, keyboard focus, safe areas, and reduced-motion preferences intact.
- Keep the Moments page’s separate floating compose action, clear of the menu handle.

## Animated icon rules

- Use the MIT `lottie-web` SVG player with the attributed `useAnimations` Lottie icon assets for shared navigation and control affordances.
- Animate on direct interaction (tap, hover, or keyboard focus), not continuously. Keep each animation brief, monochrome, and recolored with the current text color.
- Retain inline SVG fallbacks so icons remain legible before the player loads, without JavaScript, offline, and under `prefers-reduced-motion`.
- Never replace brand marks, logos, meaningful illustrations, or content-specific icons merely to animate them. Lottie is progressive enhancement, not a required dependency for understanding controls.

## Accessibility and responsive behavior

- Buttons keep their text or `aria-label`; decorative icon containers use `aria-hidden="true"`.
- Respect `prefers-reduced-motion` by leaving the static fallback in place and disabling icon playback.
- Keep focus indicators, at least 44px interaction targets for primary mobile controls, and `viewport-fit=cover` safe-area padding.
- Dark/light mode follows the system until the visitor explicitly selects a preference.

## Reference notes

- `VoltAgent/awesome-design-md` — Apple: restrained chrome and edge-to-edge product framing.
- `VoltAgent/awesome-design-md` — Linear: quiet hierarchy, hairline surfaces, and intentional accent use.
- These are inspiration only; project tokens in `themes/brutalism/assets/css/swiss.css` remain authoritative.

## Selected open-source components

- Bencho ([MIT](static/vendor/licenses/bencho.txt), source revision `2702ce8f983519794a9268bb61abd8c282b66fa7`): [Label input](https://bencho.dev/blocks/label-input) for public email/password fields and [Like](https://bencho.dev/blocks/like) for moments and their comments. Ported to Hugo and the existing JavaScript; only the display layer changes. The three inline icons retain their [Lucide attribution](static/vendor/licenses/lucide.txt). Likes use the Ink palette with no particles or enclosing tray.
- Uiverse.io Galaxy ([MIT](static/vendor/licenses/uiverse-galaxy.txt), source revision `adbd2adde0a299a3956ea288fb444ec01891ca41`): [elijahgummer’s checkbox](https://uiverse.io/elijahgummer/foolish-bulldog-87) for “记住我” and [mrhyddenn’s spinner](https://uiverse.io/mrhyddenn/calm-snail-67) for indeterminate media loading. Both retain the blog’s neutral palette and reduced-motion fallbacks.
- 全站文章搜索（独立页及快捷浮层）与动态地点搜索共用 Galaxy 的 [alexruix 搜索框](https://uiverse.io/alexruix/slippery-frog-10)，保留原有检索和键盘流程。动态列表与个人中心沿用同一个 Galaxy 加载指示器。
- 后台通知使用 Bencho 的 [Toast Stack](https://bencho.dev/blocks/toast-stack)：保留原有消息、触发点和时长，桌面叠放并在悬停时展开，触屏直接显示消息。沿用黑白灰、细边框和清晰状态图标，无装饰阴影。

## 后台管理设计规范

适用范围为 `/admin/` 及其所有栏目、抽屉和弹窗。公开博客、独立写作编辑器和打印页保留各自的排版与主题。后台继承本站的编辑式排版、数字对齐和细分隔线，使用深色工作区、珊瑚色主操作与低对比度的灰阶层次。

### 每个组件都要有实际用途

**没有实际作用的组件、托盘、按钮或界面元素，一律删除。** 保留一个元素前，先明确它能让管理员完成什么操作、判断什么状态，或理解什么信息。删去后任务、信息、定位和无障碍体验都不受影响，就不应保留。

- 同一区域内执行相同操作的入口合并。工作台只在同步状态旁提供一次刷新，刷新失败时仅重试失败的数据源。
- 没有草稿时收起“继续写作”，保留“新建文章”。没有仓库数据时只显示一次原因与连接入口。没有可筛选的内容时隐藏筛选器和空表头。
- 不放无来源的增长率、始终为零的角标、模拟的发布百分比或只有装饰作用的地图。状态同时使用文字和图形表达。
- 安全确认、加载反馈、错误恢复、键盘焦点及屏幕阅读器标签都有明确功能，不能为了精简而移除。

### 全局布局与视觉对齐

- 所有后台管理栏目统一采用左侧导航、右侧内容。侧栏按内容、互动、资源、站点分组，工作台在首位。右侧顶部仅放折叠、当前位置、搜索、待审提醒、主题和账号操作。
- 桌面展开宽度为 198–228 px，收起为 76 px 图标栏。821–1100 px 默认收起，手动选择保存在 `blog.admin.sidebar`。820 px 及以下使用左侧抽屉，同一份导航模板保证顺序和链接一致。
- 后台外框占满可用窗口，超宽屏也不设置整体宽度上限。侧栏从工作台开始，首项与右侧 60–76 px 高的工具栏共用水平中线。返回博客入口放在桌面账号菜单和手机导航抽屉。右侧留白 20–32 px，手机 12–16 px，另计安全区。标题、操作栏、数据区和表格共用内容边线，允许的舍入误差为 1 CSS px。图标按视觉中心对齐，单行标题与按钮垂直居中。
- 工作台在同一行放置标题、继续写作、快捷操作和新建文章。窄窗口允许草稿另起一行。工作区内容宽度超过 950 px 时用三列，依次为站点概览、仓库活跃度、待处理、科技快讯、近期文章、最近提交。631–950 px 为两列，更窄时用单列，先显示待处理和快讯。两排随可用高度伸展，空间不足时允许自然滚动。
- 仅工作台内使用带编号的仪表面板。暗色为暖棕向炭黑过渡的底色、深灰面板和橙红数据标记，浅色为暖白底和白色面板。时钟、编号、计数使用本地 [Doto](static/vendor/licenses/doto.txt) 点阵字体，中文和操作沿用后台字体。模块标题、同排读数和面板边缘对齐，筛选和切换沿用已有分段控件。
- 工作台标题 22–32 px，栏目标题 31 px，手机栏目标题 25 px，面板标题 14–16 px，正文 14–16 px，辅助信息 12–14 px。日期、时间和统计数字采用等宽数字。文章和用户表格可用宽度小于 681 px 时按行分组，标题、状态、时间和操作保持相邻。长文本可换行，单行摘要保留进入详情的入口。

### 色彩和状态

后台首次加载使用深色。首屏和后续切换只读写 `blog.admin.theme`，独立于公开页面的 `theme`。无法访问本地存储时继续允许本次切换。

| 语义 | 暗色 | 浅色 |
| --- | --- | --- |
| 内容底色 | `#101011` | `#FAF9F6` |
| 卡片 | `#1F1F20` | `#FFFFFF` |
| 标题与正文 | `#F6F5F2` | `#191818` |
| 辅助文字 | `#ABA9A9` | `#65605D` |
| 分隔线 | `#323234` | `#E0DED9` |
| 主操作与选中图标 | `#FF9372` | `#B73C19` |
| 已发布 | `#91D4A3` | `#22683C` |
| 草稿与提醒 | `#E6D181` | `#795608` |
| 失败 | `#FFA599` | `#AC3523` |

普通文字与背景对比度目标至少 4.5∶1。主要触控操作至少 44 × 44 px。焦点轮廓 2 px，外偏 3 px。工具按钮要有可读名称，弹窗响应 Esc 并归还焦点。Ctrl / ⌘ + K 查找栏目和已读取的内容，方向键选择，回车打开。

### 阅读和操作

- 后台允许浏览器缩放。正文、标签和辅助信息使用相对字号，默认分别为 14、13、12 px。表单在触屏上为输入留出足够空间。工作台的互斥筛选用分段控件，选中项同时改变字重和背景。
- 二级菜单沿用账号菜单的底色、细边框与阴影。菜单圆角 16 px、内边距 6 px，选项圆角 10 px、最小高度 44 px。当前选项用字重、背景和右侧勾选标记区分，键盘焦点单独描边。单选下拉复用 [后台公共控件](themes/brutalism/assets/css/admin-controls.css) 的 Bootstrap 选择器，长菜单在窗口内独立滚动。浏览器不支持自定义选择器或开启强制配色时保留系统菜单。
- 查找框保持位置稳定。输入前只列出栏目和快捷入口，输入后分组显示匹配结果，并注明当前可查找的数据来源。键盘上下选择时保留输入焦点，回车只打开选中项。
- 热力图标明本地时间，触屏点选与键盘选择显示同一时段的读数。左右键在当天移动，上下键切换星期，Home / End 到达当天两端，Esc 清除读数。
- 账号编辑在宽窗口使用侧栏，手机上从底部展开，高度随内容变化。已修改的编辑表单在关闭前允许继续编辑。删除、下线和放弃修改使用明确的动作名，默认焦点落在取消或继续编辑上。

### 数据与发布

仓库活跃度使用主分支最近最多 100 次提交，按浏览器本地时间分成周一至周日、每两小时一格。色阶相对于当前样本峰值，方向键、指针或触摸可查看单格次数。提交次数、活跃天数和单日最高都随样本变化。最近提交显示原始标题、短版本号和时间。点阵柱图统计最近 21 个本地日历日在这批提交中的分布。概览时钟的外圈标示当前分钟。近期文章只有一篇时，用日历标出该文日期。

科技快讯在工作台可见时约每十分钟更新，按原文发布时间倒序排列，注明来源并直达原文。失败时就地标出未更新的来源，可单独重试。选题按后台账号保存在当前浏览器。

右侧区分本地、已提交到仓库、已上线。只在读取到的上线版本与当前账号本机记录的完整提交号一致时显示“已上线”。同步时间反映数据读取时间，不代表部署时间。文章“仅链接”仍可凭原链接访问，与草稿和下架明确区分。

### 可打断动效和滚动

- 身份验证期间居中显示 LEVIA 字母动画和当前步骤。小球沿字形运动，每 4.4 秒循环一次，验证结束立即停止。开启减少动态效果时使用静态字标。等待 8 秒后提供重新加载入口。仓库活动在原位置加载，刷新时保留已读内容。
- 页面切换用 210 ms、6 px 的淡入位移，列表更新用 140 ms、3 px 的反馈，切换过程中避免二次淡入。再次触发时读取当前透明度与变换，取消旧动画，从当前位置继续。侧栏、菜单和弹窗使用可反转的 CSS 过渡，统一缓动为 `cubic-bezier(.2,.8,.2,1)`。浏览器支持视图过渡时，主题在 210 ms 内整页淡入，连续切换以最后一次选择为准。动画不锁住后续输入。
- [Magic UI](https://magicui.design/) 的 Magic Card 仅在鼠标移入时突出当前区域。Number Ticker 通过 Motion 弹簧改变目标值，快速筛选不重置为零。系统启用减少动态效果时，停止过渡、光效和数字滚动，立即显示最终状态。
- 鼠标悬停时用边线、图标和背景提示可操作区域，卡片和列表保持原位。触屏只保留按压与状态反馈。键盘焦点始终清晰可见。禁用控件不提供按压反馈。
- 分段按钮和状态标签直接跟随选中状态，底色或下划线在 210 ms 内滑到新位置，跨行时直接切换。开关沿用 Bootstrap 的滑块，切换用时 180 ms。筛选数据时点阵在 200 ms 内变色，提交柱图由 Motion 在 360 ms 内展开。
- **后台全局隐藏浏览器原生纵向滚动条。** 主内容、左侧栏、手机页面、列表、搜索、抽屉和弹窗沿用浏览器的滚轮、触摸和键盘滚动。仅在当前滚动区域绘制半透明滑块，无底轨、无箭头，不占内容宽度。
- 滑块可见宽度 4 px，拖动区宽 15 px，最短高度 30 px。滚动或鼠标靠近右边缘时用 120 ms 渐显，停止 850 ms 后用 240 ms 渐隐。普通透明度 38%，悬停或拖动时 67%。没有溢出就不显示。辅助脚本未初始化时保留原生滚动能力。

### 实现与验收

布局入口为 `themes/brutalism/layouts/_default/admin.html`。颜色、对齐和动效以 [admin-desk.css](themes/brutalism/assets/css/admin-desk.css) 为准。交互源码位于 [writing/src](writing/src)，组件授权见 [admin-desk.txt](static/vendor/licenses/admin-desk.txt)。修改后在 `writing/` 运行 `npm run build:desk` 生成后台专用脚本。

本地 Hugo 服务启动后，从仓库根目录运行以下检查。通过 `ADMIN_PORT` 指定本地端口，默认 1450。测试在浏览器中隔离账号与外部请求。

```sh
node tests/admin-workspace.browser.cjs
node tests/admin-desk.browser.cjs
node tests/admin-studio.browser.cjs
```

验收需覆盖双主题、桌面和手机、登录与未连接状态、栏目边界对齐、快速连点、键盘、减少动态效果、独立滚动与拖动。新增入口同时说明用途、数据来源、空状态和失败时的恢复操作。
