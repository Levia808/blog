# 博客便利贴

## 本地预览

在博客根目录分别启动以下两个进程。Hugo 负责页面，Node 22.13 及以上版本自带的 SQLite 存放本机共享样本。

```sh
hugo server --bind 127.0.0.1 --port 1450 --baseURL http://127.0.0.1:1450/ --disableFastRender --disableLiveReload --renderToMemory
node scripts/preview-sticky-notes.cjs
```

- 打开 [试贴模式](http://127.0.0.1:1450/archives/?notes=preview)，在想贴的位置右键选择「贴便利贴」。编辑内容、署名、字体、颜色、大小和角度，按「发布到预览」。右键已有便签可以修改或删除。移动后需右键选择「保存当前位置」才能更新默认位置。
- 用隐私窗口访问同一路径，或切到 [访客模式](http://127.0.0.1:1450/archives/?notes=visitor)。访客从下沿向上拉过纸高的 42% 后可自由移动，纸篓此时从右侧滑入。移入纸篓时便签缩小，移出时恢复，两种动画均可中途反向。松手贴回或丢弃后纸篓滑出，丢弃后可单独撤销。键盘聚焦便签后按 ↑ 撕下，方向键移动，回车贴回，Delete 丢弃，Esc 取消。
- 预览服务只监听本机。试贴入口是演示开关，没有身份认证，1451 端口不可对外开放。样本保存在 `$XDG_STATE_HOME/levia-blog/preview-notes.sqlite`，未设置时使用 `~/.local/state`。其他 Hugo 本地端口仍使用浏览器缓存。旧私有试贴只在试贴模式显示，右键可单独发布副本。
- 桌面和移动端测试分别用独立的 Playwright 浏览器上下文。测试使用临时页面键，不改预览样本。运行 `NODE_PATH=writing/node_modules node tests/blog-notes.browser.cjs` 和 `NODE_PATH=writing/node_modules node tests/blog-note-visitors.browser.cjs`。

## 位置与交互

Hugo 的 `partials/blog-notes.html` 为普通页面和杂志阅读页输出规范路径。便签绑定页面路径，不含查询参数与片段。优先记录文章内容块或带 ID 的元素和相对坐标，找不到锚点时以页面宽度比例和文档纵向像素恢复。重排时重新计算，页面边缘会限制纸张位置。正文增删或动态列表改变顺序时应复查位置。关于页按整个页面定位，切换场景仍显示同一组便签。

右键菜单由 Floating UI 定位，在页面边界自动翻转和移动。窄屏二级菜单在同一位置展开。主文档监听右键，关于页的沙箱场景只转发点击坐标，父页面校验活动窗口后显示菜单。外部跨域嵌入内容和浏览器自身界面不受主文档控制。后台工具和离线提示页只接菜单，避免把编辑器内容发布为公开便签。

`sticky-note/note.js` 使用 Shadow DOM 绘制便签。独立原型默认置顶，博客通过 `zIndex` 将纸张放在正文上方、导航栏下方。页面按需载入 TWGL、字体、纸篓和纸张网格。禁用 WebGL 或开启减少动态效果时使用 Peel.js。访客操作仅更新本页内存，重新加载会读取博主发布的内容和位置。

## 随机手写

每张便签最多 200 字、12 行。换行符不占字数，自动折行不占行数。超限时可继续修改，发布前须缩短内容。选定的字号是上限，正文会按实际排版缩小，删短后自动放大。

右键已有便签选择「编辑便利贴」，手机上以博主身份点按便签上半部。点击「字体」展开二级菜单，选择后正文和署名同步预览。方向键可移动焦点，回车选择，Esc 先关闭二级菜单。发布时每张便签单独保存 `font_id` 和 `font_scale`，取消编辑恢复原字迹。旧便签保留原来的字体和 100% 字号。字号可在 60% 到 150% 之间调节，正文与署名随纸张等比缩放，放不下时会自动缩小。米白色与其他纸色共用纸浆和纤维纹理，3D 模式下光照会随弯曲变化。

[贯旭体](vendor/guanxu-OFL.txt) 和 [字制区喜脉喜欢体](vendor/xihuan-OFL.txt) 均由原始字体转换为完整 WOFF2，采用 SIL OFL 1.1。棒棒体 7308 和小芽体 1417 依 [Arphic Public License](vendor/ARPHICPL.TXT) 分发。瑞美加张清平硬笔行书与我逸清晨体由博主提供并确认网页授权，详见[字库说明](vendor/FONTS.txt)。菜单预览使用仅含名称的字库子集。线上优先从 [固定版本的云端字库](https://github.com/Levia808/blog/tree/d3361e87cab20be70657610756782d4ed807dec6) 经 jsDelivr 加载，失败时回退到站内副本。本地预览优先访问站内副本。访客只加载当前页面便签用到的字体。新增字体时将文件和许可同步到云端与 `vendor/`，在 `note.js` 更新版本和字体列表，并同步更新预览服务及数据库的 `font_id` 约束。二级菜单自动从列表生成。

`vendor/handwritesim.js` 将 [HandWriteSim 的 ink.py](https://github.com/bamboostrip/Handwriting-simulator/blob/c267e7637ac394b37176d7ea1b74599170094f81/src/handwritesim/core/ink.py) 中的弹性形变和墨色浓淡算法移植到 Canvas，许可见 [MIT](vendor/handwritesim-LICENSE.txt)。所有处理均在本地浏览器完成。

中文逐字处理，英文按词处理以保留连笔。字迹由正文和署名各自的文字顺序决定。相同的字出现在不同位置时，笔画弧度、墨色、大小和倾角会略有变化。刷新和重新粘贴保留笔迹，跨设备的换行和字体回退可能不同。3D 纹理和 Peel.js 共用渲染结果，撕动时无需逐帧生成墨迹。

## 正式后台接入

1. 在具备现有 `public.is_admin()` 与 `public.set_updated_at()` 的 Supabase 项目检查并应用根目录 `supabase-sticky-notes.sql`。新表只存公开内容，不放草稿和私密信息。匿名可读，写入由 RLS 限制为已有的 active superadmin。更新和删除同时匹配 ID、页面路径及更新时间，避免覆盖另一窗口的新版本。
2. 在 `hugo.yaml` 的 `params` 下设置 `stickyNotesBackend: supabase`，用 `hugo --minify` 构建。未配置时正式构建只启用菜单。线上不会识别本地试贴参数，也不访问预览库。登录后通过原有 Auth 和 Admin 检查身份，直接在阅读页右键管理。新发布的便签在访客打开或刷新页面时加载。
3. 发布前用真实博主账号和独立访客窗口分别验证读写权限。关闭时移除配置并重新构建即可保留表和数据。预览库样本不会自动上传。
