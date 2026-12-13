# Milkdown 文章工作台

文章页直接使用 Milkdown Crepe，不加载或依赖 Sveltia CMS。入口仍兼容 `/admin-cms/`，页面只提供文章列表、创建和编辑；其他站点设置继续由独立管理后台负责。

## 保存与权限

- 先通过现有 Supabase 超级管理员门禁，再使用有仓库写权限的 GitHub OAuth 账号读写 `Levia808/blog` 的 `main` 分支。
- 文章沿用 `content/posts/*.md` 与 YAML Front Matter。未改动的正文保持原样；提交时只序列化元数据并保留正文文本。
- 上传图片或视频时先暂存在浏览器。保存文章时，正文、Front Matter 引用和附件在同一次 Git 提交中写入。单个媒体文件限制 25 MiB；沿用仓库容量检查。
- 编辑已有文章时，保存前比较打开时的文件 SHA。若文章已被其他窗口修改，会拒绝提交并要求重新载入，避免覆盖新版本。
- 本地草稿按管理员账号、文章路径和远端版本存入 IndexedDB；附件也会暂存于该数据库。重新打开同一版本时可恢复。GitHub 提交成功后才清除对应草稿。
- 服务器媒体仍使用现有预览、确认公开和 Pages 容量保护流程；字体预览与字体上传沿用原组件。

## 代码位置

| 文件 | 职责 |
|---|---|
| `src/start.js`、`src/app.jsx` | 加载文章字段定义、文章列表、GitHub 授权、Front Matter 读写和提交协调 |
| `src/workspace.jsx`、`src/panel.jsx` | Crepe 编辑画布、源码模式、目录、文章设置、卡片预览和媒体入口 |
| `src/post.js`、`src/drafts.js`、`src/storage.js` | 元数据解析、路径生成、账号隔离的本地草稿、附件暂存和校验 |
| `../static/js/github-media.js` | GitHub 文章读写；媒体和文章共享版本检查、容量检查与 Git Data 提交流程 |
| `../static/admin-cms/index.html`、`../static/admin-cms/config.yml` | 管理员门禁和文章字段定义；保留旧入口路径以兼容书签 |
| `build.mjs`、`package.json`、`package-lock.json` | 构建 Crepe 工作台和运行测试；不再安装或打包 CMS |

## 本地构建和验证

```sh
cd writing
npm ci
npm run build
npm test
```

Playwright 验证使用本地内存 GitHub REST 模拟器；不会访问真实账户、修改线上仓库或上传真实媒体。浏览器页面请求由测试上下文拦截。

完成构建后，从项目根目录执行 `hugo --minify --destination /tmp/blog-writing-preview`，可检查完整站点构建。旧 Sveltia IndexedDB 草稿不会由新工作台读取或删除；需要恢复旧稿时，应先通过代码回滚恢复原编辑器，再操作旧草稿。
