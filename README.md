# Cele 的小站

一个纯静态的个人主页，外加一堆自己写着玩的小工具入口：**没有构建步骤、没有运行时依赖、没有框架**，
改完文件直接推上 GitHub Pages 就是线上版本。

- 线上：<https://celeslime.github.io>
-- 主题：浅色 / 深色 / 跟随系统 × 海盐蓝 / 青提绿 / 玫瑰粉 / 曜石黑
- 语言：中文 / English（首页与 404；留言板支持按需机器翻译）
- 自检：`node tests/run.mjs`（零依赖，真浏览器跑 330+ 条断言）

## 目录

```
.
├── index.html            主页（欢迎、小应用卡片、关于时间线、留言板）
├── 404.html              404（复用主页样式）
├── css/                  main.css 用 @import 聚合的组件样式
│   ├── base.css            设计 token（强调色 / 中性色 / 派生值三层）与全局 reset
│   ├── page.css            页面底色 + 花朵纹理
│   ├── nav.css settings.css side-dots.css   三处悬浮容器的毛玻璃材质
│   └── …                   hero / cards / story / guestbook / footer / controls / responsive
├── js/
│   ├── theme.js            主题状态（唯一的真相来源）+ 背景花朵的生成
│   ├── i18n.js             中英词典与语言状态（window.CeleI18n）+ DOM 文案应用
│   ├── main.js             导航、滚动、侧边目录、统一设置菜单 UI、时间线折叠
│   └── guestbook.js        留言板、访问统计、翻译展示与原文切换、站长登录
├── flower/               花朵生成器（独立页面 + FlowerGen 库 + avatar.svg iframe）
├── syw/ universe/ alpha-recon/ timer/    各小应用的静态产物
├── creepy-monitor/       油猴脚本「隔墙有耳」的介绍页（脚本本身在另一个仓库）
├── images/               favicon 与 logo 用的单色 mask 花
├── tests/                零依赖的自检脚本（见下）
└── .github/workflows/    推送到 master 后自动跑自检
```

## 设计上的几条约束

1. **无构建**：所有文件都是最终产物，浏览器直接读；改动即上线。
2. **样式按组件拆**：`css/main.css` 只是一串 `@import`，每个文件负责一块 UI；子页（flower / syw / universe / alpha-recon / creepy-monitor）复用同一套外壳。
3. **颜色只走 token**：任何颜色都不写死在组件里，全部来自 `css/base.css` 的 `--accent*` / `--bg` / `--card` / `--border` / `--text*`，所以加一套配色只需要加一个 `html.<color>` 变量块。
4. **JS 不设框架**：IIFE 模块按 `<script>` 顺序加载，跨模块只通过 `window.CeleTheme` 与 `window.CeleI18n`。

## 主题系统

### 状态

`js/theme.js` 是唯一真相来源，状态存在 `localStorage`：

| key | 取值 | 说明 |
| --- | --- | --- |
| `theme` | `light` / `dark` / `system` | 模式，`system` 跟随 `prefers-color-scheme` |
| `theme-color` | `blue` / `green` / `pink` / `black` | 配色 |

它把状态同时写到 DOM 上：`html.dark` / `html.green` / `html.pink` / `html.black` 四个类负责样式，
`data-mode` / `data-color` 供脚本和测试读取，并顺手更新 `<meta name="theme-color">`（移动端状态栏颜色）。

对外接口是 `window.CeleTheme`：

```js
CeleTheme.mode;            // 当前模式
CeleTheme.color;           // 当前配色
CeleTheme.isDark();        // 解析后的结果（system 会跟随系统）
CeleTheme.setMode("dark");
CeleTheme.setColor("green");
CeleTheme.onChange(fn);    // 返回取消订阅的函数
```

### 防闪烁

每个页面的 `<head>` 里先同步加载 `js/theme.js`，它在解析阶段就把 class 打到 `<html>` 上，
因此不会出现"先白一下再变深色"。子页只引用同一个文件，配色跟随主页设置。

### 设置面板

导航右侧的设置按钮把**模式 / 配色 / 语言**收进同一个下拉面板（`#settings-menu`），交互参考 `5500` 的设置菜单：
点击开合，分段选项用 `aria-pressed` 标出选中态；切换任意选项后面板保持展开，方便连续组合设置。
点空白、按 Esc 或 Tab 移出菜单时关闭，Esc 关闭后焦点回到设置按钮。状态仍由 `CeleTheme` / `CeleI18n` 各自保存。

### 变量分层

`css/base.css` 里每套配色只有八块（`:root` 蓝浅、`html.green`、`html.pink`、`html.black`、`html.dark`、`html.dark.green`、`html.dark.pink`、`html.dark.black`）：

- **强调色**：`--accent` / `--accent-dark` / `--accent-deep` / `--accent-light` / `--accent-soft` / `--accent-rgb`
- **中性色**：`--bg` / `--bg-rgb` / `--card` / `--border` / `--text` / `--text-strong`
- **派生值**：`--shadow-out` / `--shadow-hover` / `--nav-bg` / `--glass-*`

`--accent-light`、`--accent-dark` 这类"浅底 + 同级深字"的组合是按对比度挑的（徽章、日期胶囊等），
四套配色的 L\* 与对比度都刻意对齐过，换配色不会出现某套看不清的情况。
其中「曜石黑」是无彩色，但做的不是"把整站去色"，而是黑白两级对比：浅色模式主色压到近黑
（`#17181c`），深色模式翻成近白（`#e8e9ec`），中间灰只留给正文和次要信息；徽章改成实心小牌，
标签 hover 直接黑白对调。背景花也跟着模式换：浅色下是墨线，深色下是白色线稿
（见 `js/theme.js` 的 `FLOWER_ACCENT.black`），投影固定压黑，避免深色下白花下面又发一圈光。

### 毛玻璃

导航栏、设置面板、右侧目录三处悬浮容器共用同一套材质变量：

```css
--glass-bg: …;      /* 与 --nav-bg 相同 */
--glass-blur: …;    /* blur(10px) */
--glass-border: …;  /* 与 --border 相同 */
```

注意 `.nav` 自身的 `backdrop-filter` 要挂在 `.nav::before` 上：如果放在 `.nav` 上，
它就会变成后代元素的 *backdrop root*，里面设置面板的模糊只能采到导航条自己，看起来像半透明色块。

背景花朵不存图片：`js/theme.js` 调用 `flower/js/flower.js`（留言板头像用的同一个生成器）在运行时
按当前 accent 画一张 2048px 的 SVG，做成 Blob URL 写进 `--flower-img`。
主页本来就加载了那个文件，所以这部分**零额外字节**——早先三份各 62KB 的换色 SVG 已经删掉。

同一张花还会再画一份**黑色的**、把内容包进带 `feGaussianBlur` 的 `<g>` 里烘焙成 SVG，写进
`--flower-shadow-img`，作为紧挨在花下面的一层背景（`blur` 约 32px，位置 / 尺寸和花共用变量）。
用黑色而不是配色本身：同色重影只会让花更「实」，黑色才会在花下面压出暗部。
CSS 无法只模糊背景中的某一层，所以模糊必须烘进图里；这样投影和花始终像素级对齐，
换配色、深浅色、移动端缩放都不用额外处理。想让它更像真实投影，
把 `css/page.css` 里的 `--flower-shadow-dx` / `--flower-shadow-dy` 挪个 20~40px 即可。

## 中英双语（i18n）

`js/i18n.js` 在 `<head>` 里同步加载（紧随 `theme.js`，避免文案闪烁），暴露 `window.CeleI18n`：

```js
CeleI18n.lang;                 // 'zh' | 'en'
CeleI18n.t('gb.post');        // 取文案，第二个参数可传 { name: 'x' } 占位符
CeleI18n.setLang('en');       // 切换并持久化到 localStorage['lang']
CeleI18n.onChange(fn);        // 返回取消订阅函数
CeleI18n.apply(scope);        // 重新应用 DOM 文案（默认 document）
```

- 默认语言取浏览器语言（`zh*` → 中文，其余 → 英文）；URL 不带语言前缀，切换用导航栏右侧的设置面板（模式 / 配色 / 语言同一入口）。
- 静态文案写在 `data-i18n`（textContent）或 `data-i18n-attr="placeholder:gb.text_ph;aria-label:…"` 上；
  运行时提示（设置菜单、时间线折叠按钮、404 建议、留言板状态）在对应脚本里调用 `t()`，并用 `onChange` 重新渲染。
- 切换语言会同步更新 `<html lang>`、`document.title`、meta description 与 `og:locale`。
- 目前覆盖首页与 404；`flower` / `syw` / `universe` 等独立小应用仍是各自原语言。

## 留言板

展示在三列瀑布流里（JS 绝对定位 + 最短列优先，保证最新的留言在左上角）。每次先取回全部可见留言，
按时间倒序在客户端分页，默认显示 12 条，点「加载更多」再展开 12 条；这样切换语言、译文到达后无需重新拉列表。

轮询是动态的：有 `meta.nextTagAt`（待打标/重试任务）时按 15–60 秒间隔检查，空闲时 60 秒一次；
标签页隐藏时暂停，切回可见立即刷新。

数据来自 Cloudflare Pages Functions 写的 [`cele-api`](https://cele-api.pages.dev)：

| 接口 | 用途 |
| --- | --- |
| `GET /api/comments` | 拉留言列表（含 `lang`、`tags` 与 `meta.nextTagAt`；不再有 AI 回复） |
| `POST /api/comments` | 发留言；返回后由 worker 异步打标，不再生成 AI 回复 |
| `POST /api/translations` | 按需翻译：只传 `{ ids, to }`，由后端校验可见性并调用模型，译文缓存进 KV |
| `POST /api/stats?path=…` | 访问计数 |

**留言翻译**：`js/guestbook.js` 只为当前已展开、且源语言（`lang`，缺失时本地判断）与界面语言不同的留言请求译文。
目标语言由界面语言决定（英文界面翻成 `en`，中文界面把英文留言翻成 `zh`），每批最多 10 条 id；
`done` 的译文默认展示并带「机器翻译」徽标，可点「查看原文 / 查看译文」切换；`same` / `missing` 直接显示原文；
`pending` 中 `retryAfterMs=0` 表示排队，300ms 后自动跟进下一轮；`>0` 表示模型失败后退避，先显示「翻译暂时不可用，稍后重试」并定时自动重试。
译文到达后会重排瀑布流；切换语言会清空对旧目标语言的请求状态并只翻译新目标语言。

`js/guestbook.js` 里有一份允许的主机名清单（正式站 + `localhost` / `127.0.0.1` / 局域网 IP），
所以用 Live Server 在本地预览也能正常读、发留言；API 侧的 CORS 同样放行 `http://localhost:*` 与 `http://127.0.0.1:*`。
不在清单里的来源会静默禁用留言板，不会乱发请求。

## 花朵生成器

`flower/js/flower.js` 是一个 UMD 模块（浏览器挂 `window.FlowerGen`，node 里 `require` 也能用），
用极坐标曲线 `r = 2/(2π)·θ·k` 画花瓣：

```js
FlowerGen.generate({ size: 2048, petals: 7, color: "#4696d2" });  // → SVG 字符串
FlowerGen.generateAvatar("Cele", { size: 64 });                   // → data URL，留言板头像
FlowerGen.seedParams("Cele");                                     // 名字 → 稳定参数
```

同一份代码被用在三个地方：主页背景的大花、留言板的头像、`flower/` 页面的在线编辑器。
`flower/avatar.svg?name=Alice` 则是一个 iframe 版封装（`<img>` 引用不会执行脚本，必须是 iframe）。

## 自检

`tests/` 是一组零依赖的真浏览器检查：自带一个静态服务器、通过 CDP 驱动系统里的 Chromium
（找不到就自动去 Playwright 的下载缓存里翻），并把留言接口 mock 掉。

```bash
node tests/run.mjs                 # 全部
node tests/run.mjs --only theme    # 只跑某一组
npm test                           # 同上
CHROME_PATH=/path/to/chrome node tests/run.mjs   # 指定浏览器
```

覆盖范围：

| 模块 | 内容 |
| --- | --- |
| `guestbook` | 7 个宽度下的列数、卡片不重叠、最新在左上、DOM 顺序、昵称→头像预览 |
| `i18n` | 设置面板语言切换与持久化、meta/导航/主题/时间线/留言板文案、留言翻译缓存与原文切换、排队/退避/失败重试、分页、标签翻译、移动端英文应用卡片不溢出、404 双语 |
| `theme` | 八套配色的类 / 属性 / 选中态 / meta / 持久化、毛玻璃一致性、统一设置面板中的主题与语言组合、菜单交互、子页继承、花朵生成 |
| `interaction` | 设置菜单开合与 Esc / Tab 移出、时间线折叠、日期与圆点对齐 |
| `notfound` | 404 建议算法与中英文案 |

推送 master 后 `.github/workflows/checks.yml` 会在 CI 里再跑一遍。

## 本地预览

任意静态服务器都行（不要用 `file://`，花朵生成与留言板依赖正常的 origin）：

```bash
python -m http.server 5500
# 或 npx serve .
```

## 部署

推送到 `master` 即由 GitHub Pages 直接发布；各小应用是独立仓库，通过各自的 Actions 部署到本仓库的子路径。
占位文件（`google*.html`、`ByteDanceVerify.html`、`robots.txt`、`sitemap.xml`）用于站点验证与收录，勿删。
