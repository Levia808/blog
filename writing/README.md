# 文章写作工作台

博客后台的文章编辑器。入口仍为 `/admin-cms/#/collections/posts/new`，已有文章从文章列表进入。仅 posts 集合使用工作台。源码与静态构建包已放在项目内。

[实现前核查](report/audit.md) · [验收与性能](report/results.md) · [深色](report/screens/dark.png) · [浅色](report/screens/light.png) · [手机](report/screens/mobile.png) · [封面](report/screens/cover.png) · [卡片](report/screens/design.png) · [手机设置](report/screens/phone.png) · [源码](report/screens/source.png)

## 写作

- 标题独立保存。输入竖线、`<br>` 或按回车换行，回车写入竖线。封面预览最多五行。
- 选中文字使用浮动工具栏。段首输入 `/` 搜索标题、引用、列表、分隔线、图片、表格、代码、音视频或服务器媒体。用块手柄移动内容。
- 底部切换源码、主题与专注模式。源码编辑器支持查找替换。遇到未知短代码、原始 HTML 等扩展会提示转到源码。
- 顶栏图片按钮、粘贴、拖放和图片块可添加图片。CMS 在本地暂存附件，提交文章时再写入 GitHub。每个文件最多 25 MiB。上传进度在 CMS 处理阶段为不定长，GitHub 提交由 CMS 处理。
- 服务器媒体使用原来的私有库。选择后还要确认公开，确认会单独提交公开副本。成功后自动插入，仍可复制。字体上传也会单独提交，已有同名字体可能被更新。
- 设置中切换基础信息、卡片设计、封面与标题、发布管理。文章底图与卡片封面分开保存。只有全屏与精选使用卡片视频，切换样式不会删除素材。
- Ctrl/Cmd + S 刷新本地编辑内容，等顶部显示「本地草稿已保存」再离开。Sveltia 的本地备份选项需要处于开启状态。重新打开时可以恢复或放弃。清除站点数据会移除本地备份，同账号每个集合的新文章共用一个未命名草稿槽。
- 保存草稿、发布、保存更新和保存归档均需确认。草稿也会提交仓库，公开仓库中的文件对外可见。草稿标记仅影响站点展示。归档独立控制列表可见性。成功提示只确认 GitHub 提交，部署需另行查看构建结果。

## 代码与版本

| 位置 | 职责 |
|---|---|
| ../static/admin-cms/index.html | 先检查管理员身份，按查询参数选择手动启动方式，沿用已有 OAuth 与音视频组件 |
| src/start.js | CMS.React 自定义字段，读取现有 YAML，仅在运行时映射 posts。body 优先挂载，其他字段各自调用 onChange。封面容器保持展开以挂载两条可选路径，两者均可为空 |
| src/workspace.jsx、src/workspace.css | 编辑布局、目录、按键、状态、提交确认、生命周期和主题 |
| src/editor.js | CrepeBuilder 按需组合原生 Toolbar、BlockEdit、ListItem、LinkTooltip、Cursor、Placeholder、ImageBlock、Table、CodeMirror，复用 CommonMark、GFM、History、Clipboard 和 Upload。未启用 AI、LaTeX、常驻 TopBar |
| src/source.js | 独立延迟加载的 CodeMirror 6，和可视化模式共用 Markdown。切换时刷新缓存，中文合成期间不替换全文 |
| src/media.js、src/storage.js | Remark 转换、ProseMirror 音视频节点和 NodeView、路径与文件检查、失败重试、取消及 CMS addFile |
| src/panel.jsx、../static/admin-cms/font-preview.js | 卡片缩略图、素材、数值及动效。复用原有字体上传、搜索、预览与 font-preview.css，新增按可见项加载字体 |
| ../static/js/server-media-publish.js、../static/css/server-media-publish.css、../static/js/github-media.js | 沿用已发布的服务器媒体流程。文章分支成功后发送 server-media:published 事件，保留复制、容量检查和原有动态分支 |
| build.mjs、package.json、package-lock.json、.gitignore | 固定依赖，校验 CMS 版本，构建分块和许可证，排除本地依赖目录 |
| ../static/admin-cms/writing/ | Hugo 直接复制的构建包，包括 start.js、workspace.css、chunks、cms 与 NOTICES.txt |
| tests/、report/ | Playwright 隔离环境、功能与性能测试、Hugo 临时站点、核查记录与截图 |

Sveltia CMS 5.7.5、Milkdown Crepe 与 Kit 7.25.0、CodeMirror 6 和 esbuild 0.28.2 使用 MIT。Lucide 1.91.0 与 YAML 2.9.1 使用 ISC，Playwright 1.66.0 使用 Apache-2.0。直接依赖与细分模块的精确版本见锁文件。[打包依赖许可](../static/admin-cms/writing/NOTICES.txt) 和 [CMS 许可](../static/admin-cms/writing/cms/LICENSE.txt) 随包分发。

## 集成边界

[自定义字段](https://sveltiacms.app/docs/api/field-types)提供字段级读写和附件接口，CMS 没有完整页面替换和保存命令。工作台保留原生内容编辑容器和提交按钮，按 aria-keyshortcuts 定位返回及保存操作。原生 preSave、postSave 与冲突弹窗继续生效。没有新建全页 DOM 观察器。升级后应复测字段挂载、返回和提交。工作台仅覆盖字段编辑，原来的高级 CMS 工具可通过传统编辑器使用。

Sveltia 默认 IndexedDB 草稿键没有区分本站管理员。构建脚本校验上游分发包 SHA-256，在输出副本上只给备份数据库名附加站点账号标识，并在备份写入后发出通知。未修改 node_modules。其他集合也使用该账号命名空间，传统模式保留原备份库。现存旧草稿请回传统模式恢复。文件不在新旧草稿库之间自动搬运。此隔离避免不同站点账号误恢复，不是磁盘加密。

[Crepe](https://milkdown.dev/docs/api/crepe) 开启 preserveSource，未改正文不主动重写。音视频使用原来的 Hugo 短代码，保留原文直到节点属性改变。可视化正文发生编辑后，Markdown 排版细节可能由序列化器规范化。自定义语法识别不覆盖所有第三方扩展。需要逐字符保留复杂文档时建议用源码。封面预览读取构建时的默认卡片值，正式前台按 data/cards.yaml 动态继承。文章只持久化 inherit。全局样式变更后重建工作台可同步预览。

## 本地构建与回退

在 writing 目录运行下列命令。当前测试环境使用 Node 22 与 Hugo Extended 0.167.0。

```sh
npm ci
npm run build
python3 tests/render.py
cd ..
hugo --minify --destination /tmp/blog-writing-site
```

浏览器测试使用 Sveltia 官方 v5.7.5 源码中的内存 GitHub 仓库。Chrome 使用 /usr/bin/google-chrome，Edge 的可执行文件由 EDGE 指定，不指定时跳过 Edge。所有网络请求由测试上下文拦截，非模拟的站外请求被拒绝。测试夹具不进入静态目录。

```sh
cd writing
export SVELTIA_SOURCE=/tmp/sveltia-cms-5.7.5
curl -fsSL https://codeload.github.com/sveltia/sveltia-cms/tar.gz/refs/tags/v5.7.5 | tar -xz -C /tmp
npx playwright install chromium firefox
npm test
npm run visual
npm run perf
```

正常 Hugo 本地预览仍连接真实后端。不要用它提交测试数据。授权发布时，先在最新主分支上合并入口和媒体文件差异，保留已有的本地依赖、认证、服务器地址及预算检查。只发布审核后的源码与完整静态包，沿用原 Hugo 和 Pages 流程。当前工作区含大量历史差异，不能直接整体覆盖线上目录。

临时回退使用 `/admin-cms/?editor=classic#/collections/posts/new`，编辑旧文时保留原哈希路径。先提交或导出需要保留的内容和附件。整站回退可 revert 上线提交；回退保留原有配置和草稿库。回退无需改文章和媒体，切勿清除浏览器草稿库。
