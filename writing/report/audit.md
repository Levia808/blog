# 开发前核查

本地 main 基线 49f9f61，包含既有未提交修改。对照已发布快照 d225911 的后台和部署脚本，实际回归使用工作区 content/posts 三篇文章的内存副本。快照的 Git 树中没有 content/posts，不能据此推断线上文章数量。前台与已有文章保持原样。

| 能力 | 现有代码和数据流 | 接入边界 |
|---|---|---|
| 登录、路由 | static/admin-cms/index.html 先调用 Admin.isAdmin，随后 CMS 5.7.5 走 GitHub OAuth，posts/new 和 posts/entries 由 CMS 路由控制 | 保留两层授权，单独加载工作台 |
| 元数据、路径 | static/admin-cms/config.yml 中 posts 指向 content/posts，标题、日期、description、tags、categories 独立，年月日与 slug 由 CMS 生成 | 只覆盖运行时控件，保留 YAML 与原始路径策略 |
| 提交 | Sveltia 5.7.5 的 components/contents/details/toolbar.svelte 调用 saveEntryDraftFlow，draft/save/changes.js 替换附件地址，执行 preSave，提交后触发 postSave | 注册字段支持 entry、onChange、addFile、getAsset，registerWidget 是别名。公开 API 无保存命令及整页布局插槽，保留原生保存、冲突和返回流程 |
| 发布 | config.yml 的 draft 默认 true，archived 默认 false，Hugo 生产构建排除草稿，layouts 中列表过滤归档，_default/single.html 保留归档提示 | 归档独立。草稿提交仍写 GitHub，仓库可见性不受 draft 保护 |
| 媒体 | CMS 内置附件目录 static/media/posts，25 MiB。快照的 static/js/server-media-publish.js 校验来源与随机值，用户确认后调用 github-media.js 的 publishServerCopy，返回图片或音视频引用 | 工作区缺少该入口，移入已发布实现，保留复制。快照封面是字符串，工作区 image/file，存储值均为路径 |
| 正文 | index.html 注册音视频组件，themes/brutalism/layouts/shortcodes/{audio,video}.html 读取 src、caption 和视频 poster，Hugo Goldmark 允许原始 HTML | 独立媒体节点，未支持语法交给源码模式，保持正文 Markdown |
| 卡片 | data/cards.yaml 和 partials/post-card.html 解析 inherit，grid、horizontal、fullscreen、feature。后两者视频优先，图片不足时可用 background。single.html 单独使用 background | 保留 cover.image、cover.video、background，切换不删除值 |
| 标题 | partials/title-font.html 根据 entry_title_font 内置值、路径或 custom 文件推导。font-preview.js 支持字体清单、单独提交、即时预览，font-preview.css 与前台脚本处理动效 | 预览将竖线和 br 分行并取前五行。卡片模板替换换行符，本身没有统一截断全文标题。保留原始字符 |
| 视觉与构建 | DESIGN.md、themes/brutalism/assets/css/swiss.css、hugo.yaml、.github/workflows/deploy.yml。快照另有 scripts/check-pages-budget.py | 编辑器样式限后台，静态包随 Hugo 复制，前台不加载。工作区旧 workflow 没有相同的发布预算检查 |
| 本地恢复 | Sveltia draft/backup.js 为仓库、集合和路径维护备份及附件，原生键不含用户 | 用户维度需要额外处理，避免自动覆盖新远程值 |

参考 [Sveltia 字段](https://sveltiacms.app/docs/api/field-types)、[初始化](https://sveltiacms.app/docs/api/initialization)、[组件](https://sveltiacms.app/docs/api/editor-components)、[5.7.5 源码](https://github.com/sveltia/sveltia-cms/tree/v5.7.5/src/lib)、[Crepe API](https://milkdown.dev/docs/api/crepe) 与安装包 lib/types。Crepe 的 preserveSource 只保证文档未变时取回源文。
