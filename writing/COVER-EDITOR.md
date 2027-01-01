# 全屏文章封面 · 本地验收说明

点击文章工作台顶部的「封面编辑器」（手机为「封面」）直接打开。非全屏卡片只有点击「应用并切换全屏」才会改变当前文章的卡片类型，取消不切换。也可从文章工作台进入「文章设置 → 卡片设计 → 全屏」，也可以继承全屏设置。再打开「封面与标题 → 编辑全屏封面」。已有设计选择「继续编辑」。入口按打开面板时读取的首页样式判断全局类型，读取失败会回退到 writing 构建时的 data/cards.yaml，并提示尺寸估算。

点击「应用」将副本交给当前文章。点击「保存更新」才进入原有的确认、版本检查、容量检查和提交过程。字体上传和服务器媒体公开仍是单独操作，需要分别确认。在本地体验地址只使用测试文件，模拟仓库没有真实授权，不能测试公开操作。

## 操作

- 在画布图层或左侧图层列表右键，或按 Shift+F10 打开快捷菜单。「更多操作」可对当前选区执行同样的操作。方向键选命令，回车执行，Esc 只关闭菜单。
- 在「参考线与避让」点选缩略图。中心线、三分线、黄金分割、4/6/8 等分方格、4/6/12 栏和 3/4/6 行可叠加，再点取消。相同位置自动合并。橡皮擦清空预设和手动线，保留安全区与标尺设置。参考线只在当前编辑会话显示，不写入文章或校样。
- 选中图层，输入 X、Y、宽、高或拖动。磁铁默认关闭，打开后距参考对象 3 个屏幕像素内吸附，Alt 暂停。平移使用 Pointer Events 捕获指针，松手时提交一次变更。Moveable 负责旋转、缩放手柄和组变换，Selecto 负责框选。
- Shift 多选，方向键移动 1 个设计像素，Shift 加方向键移动 10 个。Ctrl 或 Cmd 配合 Z、Shift+Z、D、S 可撤销、重做、复制、暂存本机。Delete 删除，按住 V 检查成品，空格加拖动平移视野。输入框内保留原生编辑操作。
- 双击文字后在右栏编辑，选中文字可单独改字样。绑定标题只改断行。切换「仅此封面自定义」才能修改内容。双击画布空白处或点「背景与素材」进入构图，滚轮调整倍率，完整原图上的线框表示裁切范围。
- 视口以 CSS px 输入。宽度不超过 768 使用手机覆盖，大于 768 且不超过 980 使用平板覆盖，其余编辑基础值。竖屏 768×1024 依据主题进入手机断点。卡片尺寸以实际 .pcf-link 内盒为准。切换自定义宽高后可选「实际尺寸」。
- 「恢复原版」停用设计。「清除设计」需确认。两者均保留 entry_* 字段。原图和视频仍取当前 cover.image、cover.video，若需要更早的素材，可在保存前取消或从原文章版本恢复。更换卡片类型保留 design。
- 预设不含上一稿的文案、素材地址、断行或图层名称。JSON 保存设计本身，不打包文章、图片文件或视频。校样是本地静帧。跨域、字体或视频不可读时请以实际构建为准。

## V1 数据约定

权威约束在 static/js/cover-model.js 的 ranges、choices、validateDesign。这里采用扁平图层属性，和需求中的示意结构有所不同。设计随 YAML 正文元数据往返。路径、颜色和数值均在编辑器及前台按白名单检查。模板的静态首屏只插入已转义文本、数字和十六进制颜色。无设计、禁用或不认识的版本回到原卡片。不批量迁移。

| 字段 | 约束与默认值 |
| --- | --- |
| cover.design | version 为整数 1，enabled 为布尔值，layers 包含 1 至 128 层，overrides 为空对象或以 mobile、tablet 为键的覆盖表。首层是 id 为 background 的 image。数组后面的图层在上。 |
| id、group、name | id 唯一，id 与可选 group 以小写字母开头，只允许小写字母、数字、下划线、连字符，最长 64。name 可选。locked、hidden、ratio 默认为 false。初始背景锁定。 |
| type | text、image、linear、radial、solid、rect、line。首层使用 cover.image 或详情底图回退和优先视频。其余图像用 src。覆盖表可单独设置 src 和 video。 |
| x、y、w、h | x、y 必填，锚点相对卡片内盒，范围 −4 到 5。宽高相对内盒，0 到 5，0 或省略表示自动。ax、ay 为自身锚点比例，0 到 1，默认 0。angle 绕锚点转动，±360°，默认 0。opacity 取 0 到 1，默认 1。 |
| fit、zoom、tilt | cover、contain、free。默认 cover，zoom 取 0.05 到 30，默认 1，铺满时有效值至少为 1。tilt 为 ±180°，默认 0。flipx、flipy 默认为 false。 |
| fx、fy、vfx、vfy、tx、ty | 图片焦点、视频焦点 0 到 1，目标点 −3 到 4，默认 0.5。完整显示居中。铺满用逆旋转后的四角限制最小比例与位移。 |
| brightness、contrast、saturate、gray、hue、blur | 前三项为 0 到 3 的倍数，默认 1。灰阶 0 到 1，色相 ±360°，模糊 0 到 80px，默认 0。 |
| x1、y1、x2、y2、stops | 渐变端点相对图层，−2 到 3，默认从 (0.5,0) 到 (0.5,1)。stops 是 2 到 32 个含 at 和 color 的对象，位置 0 到 1，颜色包括透明度。纯色、矩形和线条用 fill。 |
| source、text、breaks、runs | 可绑定 title、description、date、time、categories、tags、author，或用 custom 和 text。字符串最长 32000。breaks 只在去掉换行后等于标题时有效。runs 最多 1000 段，每段含 text 和可选 font、color、weight、size、baseline，文本拼接必须仍等于当前显示内容才启用。 |
| font、size、fluid、min、max | display、grotesk、mono、serif、sans、song、kai、black 或字体文件路径。size 默认为 32px，fluid 打开时以卡宽百分数计算，min、max 默认为 16、120px，三者范围 1 到 800。weight 取 1 到 1000，默认 400。 |
| leading、tracking、word、paragraph、indent、padding | 行高 0.5 到 5 倍，默认 1.2。字距、词距 −100 到 300px，段距和内边距 0 到 500px，缩进和选区 baseline ±500px，默认 0。 |
| align、valign、wrap | left、center、right、justify，默认 left。start、center、end，默认 start。strict、normal、anywhere、nowrap，默认 strict。vertical、italic、underline、legacy 默认 false，legacy 表示旧版五行上限。 |
| color、fill、ink、shade | 字色、底色、线色、阴影色。HEX 3、4、6 或 8 位。默认白字、透明文字底、黑色描边和阴影，引文线默认使用文字色。stroke、quote、shadow 为描边、引文线宽、阴影模糊半径，默认 0，上限依次为 30、50、100px。 |
| effect、duration、delay、scramble | 默认 none，可设 blur、reveal、shiny、shuffle。时长、延迟 0 到 30 秒，默认 0.8 和 0。scramble 为悬停乱码开关，导入时继承旧字段。 |
| overrides.mobile 或 overrides.tablet | 直接以稳定 id 对应局部属性，公共 id、type、name、group、locked、source、text、runs 不允许在断点覆盖。移除覆盖字段恢复基础值。只在显示数值时舍入。 |

## 验证和回滚

从 writing 目录执行。需要 Chrome、Playwright WebKit、Hugo，录制还依赖 Playwright FFmpeg。自动化通过 tests/host.mjs 模拟 GitHub 和管理员，拦截页面外部请求。所有夹具均写在系统临时目录。

```sh
npm ci
npm run build
npm test
npm run visual
PERF_REPORT="$(mktemp)" npm run perf
MOVIE=1 npm run cover
node tests/cover-regression.mjs
cd ..
site="$(mktemp -d)"
hugo --minify --destination "$site"
cd writing
COVER_SITE="$site" npm run cover:interaction
```

原 visual 脚本会重写 writing/report/screens，使用前保留用户已有截图。perf 仅在确有旧入口时加入旧版对照。cover 打印 Evidence 目录并在其中生成真实 Hugo 首页、同稿 Markdown、边界误差 JSON 与截图。查看生成首页可从 Evidence 的 site 目录启动仅回环监听的静态服务。

局部回滚优先停用单篇设计。项目回滚时在 themes/brutalism/layouts/index.html 只将 home-card.html 调用改回 post-card.html，保留现有 Hero 改动。撤回本次 writing 源码和依赖差异后重新 npm ci、npm run build。不要把整个工作树重置到 HEAD。新模板及资源在不再引用后才可移除。停止本次体验服务前导出需要保留的设计，运行 systemctl --user stop levia-cover-preview。
