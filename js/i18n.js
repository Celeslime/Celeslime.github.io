/* ============================================================
 * 界面语言（中文 / English）
 *
 * 在 <head> 里同步引入：先于 <body> 确定 html lang，避免画面先闪另一种语言。
 * 这里只负责语言状态、词典与静态文案替换；带状态的文案（留言、设置菜单说明、
 * 时间线折叠按钮等）通过 CeleI18n.t() 与 CeleI18n.onChange() 自行同步。
 *
 *   CeleI18n.lang               "zh" | "en"
 *   CeleI18n.t(key, vars?)      取词典文案，{name} 占位可替换；缺失时回退中文
 *   CeleI18n.setLang(lang)      切换并持久化（localStorage 的 lang）
 *   CeleI18n.onChange(fn)       订阅语言变化，返回取消订阅的函数（回调在静态文案替换之后）
 *   CeleI18n.apply(root?)       把 data-i18n / data-i18n-attr 套到 DOM 上（幂等）
 *
 * 默认语言：localStorage.lang 优先；否则浏览器语言 zh* → zh，其余 → en。
 * 未接入词典的旧页面（如子应用）仍按各自写法展示，不受影响。
 * ============================================================ */
(function (global) {
	"use strict";

	var LANGS = ["zh", "en"];
	var KEY = "lang";
	var listeners = [];

	var DICT = {
		zh: {
			/* 文档信息 */
			"meta.title": "Cele 的小站 - 随心情写的代码与小应用 | CeleSlime",
			"meta.description": "CeleSlime 的个人主页：考研英语词汇查询、游戏计算器等随心情写的小应用与算法实验。",
			"meta.og_title": "Cele 的小站 - 随心情写的代码与小应用",
			"meta.og_description": "考研英语词汇查询、游戏计算器等随心情写的小应用。",
			"meta.site_name": "Cele 的小站",
			"meta.og_locale": "zh_CN",

			/* 导航 */
			"nav.logo_aria": "Cele 的小站",
			"nav.apps": "小应用",
			"nav.domains": "领域",
			"nav.guestbook": "留言",
			"nav.settings_open_aria": "打开设置菜单",
			"nav.settings_close_aria": "关闭设置菜单",
			"nav.settings_title": "设置",

			/* 设置菜单 */
			"settings.dialog_aria": "外观与语言设置",
			"settings.language": "语言",
			"theme.mode": "模式",
			"theme.light": "浅色",
			"theme.dark": "深色",
			"theme.system": "跟随系统",
			"theme.color": "配色",
			"theme.blue": "海盐蓝",
			"theme.green": "青提绿",
			"theme.pink": "玫瑰粉",
			"theme.black": "曜石黑",

			/* 首屏 */
			"hero.avatar_aria": "CeleSlime 的个人头像（花朵标志）",
			"hero.title": "欢迎回到 Cele 的小站",
			"hero.slogan": "随心情写的代码 · 胡思乱想",
			"hero.qq_aria": "QQ：1575989756",
			"hero.qq_title": "点击跳转至 QQ",
			"hero.music_aria": "网易云音乐",
			"hero.music_title": "网易云音乐主页",
			"hero.douyin_aria": "抖音",
			"hero.douyin_title": "抖音主页",

			/* 小应用 */
			"apps.title": "小应用",
			"apps.sub": "背单词、算面板、玩点没用的，都在这里",
			"apps.5500_title": "📖 考研英语词汇 · 5500",
			"apps.5500_badge": "学习",
			"apps.5500_desc": "考研 5500 词的查询、联想与朗读",
			"apps.5500_story": "3500词汇升级，给自己做的查询工具",
			"apps.simcity_title": "🏙️ 模拟城市计算器 · simcity",
			"apps.simcity_badge": "游戏",
			"apps.simcity_desc": "单纯形算法 · 游戏模拟城市工具",
			"apps.simcity_story": "想看看数学能不能帮我把城市经营得更好",
			"apps.syw_title": "🎮 原神面板计算器 · syw",
			"apps.syw_badge": "游戏",
			"apps.syw_desc": "拉格朗日方程 · 早期算法探索",
			"apps.syw_story": "算法入门时的第一块试验田",
			"apps.creepy_title": "🎧 隔墙有耳 · creepy-monitor",
			"apps.creepy_badge": "玩具",
			"apps.creepy_desc": "网易云听歌排行：补真实次数与今日增量",
			"apps.creepy_story": "想让排行榜把记着的次数说出来",
			"apps.flower_title": "🌸 花生成器 · flower",
			"apps.flower_badge": "玩具",
			"apps.flower_desc": "极坐标曲线花朵头像 · 在线导出头像",
			"apps.flower_story": "主页的头像和蓝白配色，都是它画出来的",
			"apps.alpha_title": "🧪 Alpha 反推 · alpha-recon",
			"apps.alpha_badge": "玩具",
			"apps.alpha_desc": "灰度叠色反推前景灰度与透明通道",
			"apps.alpha_story": "从两张叠黑 / 叠白图里，把透明通道找回来",
			"apps.ledger_title": "📒 可修订账本 · revisable-ledger",
			"apps.ledger_badge": "工具",
			"apps.ledger_desc": "为「现实反馈 → 修正」留位置的最小工作区",
			"apps.ledger_story": "事实只追加，解释可重写",
			"apps.wip": "还在做：3D char Render",

			/* 领域与兴趣 */
			"domains.title": "领域与兴趣",
			"domains.sub": "一些常折腾的方向",
			"domains.web": "Web 前端",
			"domains.mcu": "单片机 / 嵌入式",
			"domains.fpga": "FPGA / 数字逻辑",
			"domains.circuit": "电路仿真",
			"domains.ai": "AI / 数据处理",
			"domains.control": "自动化 / 控制",
			"domains.gamedata": "游戏数据",
			"domains.philosophy": "生活哲学",
			"domains.emotion_ill": "情绪 / 认知幻觉",
			"domains.emotion": "情感",

			/* 关于与时间线 */
			"story.title": "关于",
			"story.sub": "为什么存在，又长成了什么样",
			"story.p1": "这里的东西大多不是规划出来的——先是一行背单词时顺手写的代码，再是一个睡不着时冒出来的念头。它们不解决什么大事，只是把「我最近在想什么」如实放出来。",
			"story.p2": "如果你只是路过，欢迎慢慢逛；留言板会认真听你说。",
			"story.expand": "展开时间线",
			"story.collapse": "收起时间线",
			"story.t1_title": "站落成",
			"story.t1_text": "第一版主页只是一张静态页：把文件传上 GitHub Pages，剩下的交给时间。",
			"story.t2_title": "高考词汇 · 3500",
			"story.t2_text": "第一个认真做的 web 效率应用。",
			"story.t3_title": "网易云音乐优化",
			"story.t3_text": "随手折腾的浏览器脚本，算是 2020 年留下的一点痕迹。",
			"story.t4_title": "毕业蹭饭地图 · class-tri",
			"story.t4_text": "给山师附中 2018 级 3 班做的毕业地图。信息保护，已停止公开展示。",
			"story.t5_title": "原神面板 · syw",
			"story.t5_text": "开始把算法搬进游戏里，拉格朗日方程是第一课。",
			"story.t6_title": "星球模拟 · universe",
			"story.t6_text": "想看看万有引力自己能不能跑出秩序。",
			"story.t7_title": "考研词汇 · 5500",
			"story.t7_text": "3500词汇升级，添加了更多功能。",
			"story.t8_title": "环形时钟 · timer",
			"story.t8_text": "想做一只不像钟表的钟。",
			"story.t9_title": "模拟城市计算器 · simcity",
			"story.t9_text": "想看看数学能不能帮我把城市经营得更好。",
			"story.t10_title": "花生成器 · flower",
			"story.t10_text": "主页的头像、蓝白配色，都是它画出来的——站点开始长出它自己的样子。",
			"story.t11_title": "主页翻新",
			"story.t11_text": "有了留言板，也藏了一些只有点开才知道的小心思。",
			"story.t_last_date": "最近",

			/* 留言板静态文案 */
			"gb.title": "留言板",
			"gb.sub": "随便聊聊 · 支持中英互译，我会认真看",
			"gb.owner": "站长",
			"gb.owner_on": "站长模式 · 已进入",
			"gb.owner_title": "站长模式",
			"gb.owner_token_ph": "站长口令",
			"gb.owner_login": "进入",
			"gb.owner_logout": "退出",
			"gb.name_ph": "昵称（可选）",
			"gb.text_ph": "Hi，欢迎来聊～ 这里会有人认真看你的留言 ✨",
			"gb.vis": "可见范围",
			"gb.vis_public": "公开",
			"gb.vis_self": "仅自己",
			"gb.vis_hidden": "隐藏",
			"gb.post": "发布",
			"gb.posting": "发布中…",
			"gb.empty": "还没有留言，来抢沙发吧～",
			"gb.empty_title": "点这里开始留言",
			"gb.list_status": "已显示 {shown} / {total} 条",
			"gb.load_more": "加载更多",

			/* 留言板运行时文案 */
			"gb.err_host": "留言功能只在正式站点和本地预览（127.0.0.1 / localhost）可用。",
			"gb.owner_need": "请输入站长口令",
			"gb.owner_verifying": "验证中…",
			"gb.owner_bad": "口令不对，或线上还没开启站长模式",
			"gb.owner_net": "验证失败，请检查网络",
			"gb.owner_expired": "站长口令已失效，请重新进入",
			"gb.hidden_saved": "已保存为隐藏留言（仅本地管理工具可见）。",
			"gb.post_fail": "留言失败，请稍后再试",
			"gb.post_net": "留言失败，请检查网络或稍后再试",
			"gb.anon": "匿名",
			"gb.only_me": "仅自己",
			"gb.mt": "机器翻译",
			"gb.original_label": "原文",
			"gb.show_original": "查看原文",
			"gb.show_translation": "查看译文",
			"gb.translating": "翻译中…",
			"gb.trans_failed": "翻译暂时不可用，稍后重试",
			"gb.tag.obs": "观测",
			"gb.tag.judge": "判断",
			"gb.tag.decide": "决议",
			"gb.tag.question": "提问",
			"gb.topic.T1": "判断与决策",
			"gb.topic.T2": "自我审查",
			"gb.topic.T3": "能量与耗竭",
			"gb.topic.T4": "价值与意义",
			"gb.topic.T5": "关系与他者",
			"gb.topic.T6": "时间与计划",
			"gb.topic.T7": "建模与工具",
			"gb.topic.T8": "站点与记录",

			/* 页脚与浮动导航 */
			"footer.stats_aria": "访问统计",
			"footer.visits_pre": "全站访问",
			"footer.visits_post": "次",
			"side.nav_aria": "分区导航",
			"side.apps": "小应用",
			"side.domains": "领域与兴趣",
			"side.story": "关于",
			"side.guestbook": "留言板",

			/* 小提示 */
			"welcome": "欢迎光临ヾ(≧▽≦*)o",
			"egg.love": "请你带着我的祝福，继续向前走吧！",

			/* 404 */
			"nf.label": "你访问的地址",
			"nf.tip": "地址可能拼错了，也可能页面已经搬走了。",
			"nf.home": "主页",
			"nf.maybe": "你要找的可能是"
		},

		en: {
			"meta.title": "Cele's Little Site — Code and tiny apps, made as the mood strikes | CeleSlime",
			"meta.description": "CeleSlime's personal homepage: a postgraduate English vocabulary lookup, game calculators, and other little apps and algorithm experiments made on a whim.",
			"meta.og_title": "Cele's Little Site — Code and tiny apps, made as the mood strikes",
			"meta.og_description": "A postgraduate English vocabulary lookup, game calculators, and other little apps made on a whim.",
			"meta.site_name": "Cele's Little Site",
			"meta.og_locale": "en_US",

			"nav.logo_aria": "Cele's Little Site",
			"nav.apps": "Apps",
			"nav.domains": "Interests",
			"nav.guestbook": "Guestbook",
			"nav.settings_open_aria": "Open settings menu",
			"nav.settings_close_aria": "Close settings menu",
			"nav.settings_title": "Settings",

			"settings.dialog_aria": "Appearance and language settings",
			"settings.language": "Language",
			"theme.mode": "Mode",
			"theme.light": "Light",
			"theme.dark": "Dark",
			"theme.system": "System",
			"theme.color": "Color scheme",
			"theme.blue": "Sea Salt Blue",
			"theme.green": "Green Grape",
			"theme.pink": "Rose Pink",
			"theme.black": "Obsidian Black",

			"hero.avatar_aria": "CeleSlime's avatar (flower mark)",
			"hero.title": "Welcome back to Cele's Little Site",
			"hero.slogan": "Code written on a whim · Thoughts let loose",
			"hero.qq_aria": "QQ: 1575989756",
			"hero.qq_title": "Chat on QQ",
			"hero.music_aria": "NetEase Cloud Music",
			"hero.music_title": "NetEase Cloud Music profile",
			"hero.douyin_aria": "Douyin",
			"hero.douyin_title": "Douyin profile",

			"apps.title": "Tiny Apps",
			"apps.sub": "Vocabulary drills, stat calculators, and other useful nonsense — all in one place.",
			"apps.5500_title": "📖 Postgraduate English Vocabulary · 5500",
			"apps.5500_badge": "Study",
			"apps.5500_desc": "Look up, associate, and hear 5,500 exam vocabulary words",
			"apps.5500_story": "An upgrade of the 3500-word set — a lookup tool I built for myself",
			"apps.simcity_title": "🏙️ SimCity Calculator · simcity",
			"apps.simcity_badge": "Game",
			"apps.simcity_desc": "Simplex algorithm · a toolkit for SimCity",
			"apps.simcity_story": "Wondering whether math could help me run a city better",
			"apps.syw_title": "🎮 Genshin Stat Calculator · syw",
			"apps.syw_badge": "Game",
			"apps.syw_desc": "Lagrange equations · an early algorithm experiment",
			"apps.syw_story": "My first test plot when learning algorithms",
			"apps.creepy_title": "🎧 Walls Have Ears · creepy-monitor",
			"apps.creepy_badge": "Toy",
			"apps.creepy_desc": "NetEase Cloud Music play counts: real totals and today's increase",
			"apps.creepy_story": "I wanted the leaderboard to tell the counts it remembers",
			"apps.flower_title": "🌸 Flower Generator · flower",
			"apps.flower_badge": "Toy",
			"apps.flower_desc": "Polar-curve flower avatars · export online",
			"apps.flower_story": "The avatar and blue-and-white palette on this site were drawn by it",
			"apps.alpha_title": "🧪 Alpha Reconstruction · alpha-recon",
			"apps.alpha_badge": "Toy",
			"apps.alpha_desc": "Recover foreground grayscale and alpha from composited images",
			"apps.alpha_story": "Recovering the alpha channel from two images composited over black and white",
			"apps.ledger_title": "📒 Revisable Ledger · revisable-ledger",
			"apps.ledger_badge": "Tool",
			"apps.ledger_desc": "A minimal workspace for a record that reality can revise",
			"apps.ledger_story": "Facts are append-only; interpretations can be rewritten",
			"apps.wip": "In progress: 3D char Render",

			"domains.title": "Fields & Interests",
			"domains.sub": "Things I keep tinkering with",
			"domains.web": "Web frontend",
			"domains.mcu": "MCU / Embedded",
			"domains.fpga": "FPGA / Digital logic",
			"domains.circuit": "Circuit simulation",
			"domains.ai": "AI / Data processing",
			"domains.control": "Automation / Control",
			"domains.gamedata": "Game data",
			"domains.philosophy": "Philosophy of life",
			"domains.emotion_ill": "Emotion / Cognitive illusions",
			"domains.emotion": "Emotion",

			"story.title": "About",
			"story.sub": "Why it exists, and what it grew into",
			"story.p1": "Most things here weren't planned — first a line of code scribbled down while drilling vocabulary, then a thought that surfaced when sleep wouldn't come. They don't solve anything grand; they just put out an honest record of what I've been thinking about lately.",
			"story.p2": "If you're just passing by, take your time; the guestbook is always listening.",
			"story.expand": "Expand timeline",
			"story.collapse": "Collapse timeline",
			"story.t1_title": "The site is born",
			"story.t1_text": "The first homepage was just a static page: upload the files to GitHub Pages and let time do the rest.",
			"story.t2_title": "Gaokao Vocabulary · 3500",
			"story.t2_text": "The first web utility I built with real care.",
			"story.t3_title": "NetEase Cloud Music tweaks",
			"story.t3_text": "A browser script cobbled together on a whim — a small trace of 2020.",
			"story.t4_title": "Graduation Dinner Map · class-tri",
			"story.t4_text": "A graduation map made for Class 3, Grade 2018 at Shandong Normal University Affiliated High School. Removed from public view for privacy.",
			"story.t5_title": "Genshin Stats · syw",
			"story.t5_text": "Started bringing algorithms into games; Lagrange equations were lesson one.",
			"story.t6_title": "Planet Simulation · universe",
			"story.t6_text": "Curious whether gravity alone could run its way into order.",
			"story.t7_title": "Postgraduate Vocabulary · 5500",
			"story.t7_text": "An upgrade of the 3500-word set with more features.",
			"story.t8_title": "Ring Clock · timer",
			"story.t8_text": "I wanted to make a clock that doesn't look like a clock.",
			"story.t9_title": "SimCity Calculator · simcity",
			"story.t9_text": "Wondering whether math could help me run a city better.",
			"story.t10_title": "Flower Generator · flower",
			"story.t10_text": "The avatar and blue-and-white palette of this site were drawn by it — the site started to take on a look of its own.",
			"story.t11_title": "Homepage refresh",
			"story.t11_text": "A guestbook arrived, along with a few touches you only find by clicking around.",
			"story.t_last_date": "Recently",

			"gb.title": "Guestbook",
			"gb.sub": "Say hello · Chinese–English translation built in; I read every note",
			"gb.owner": "Owner",
			"gb.owner_on": "Owner mode · on",
			"gb.owner_title": "Owner mode",
			"gb.owner_token_ph": "Owner password",
			"gb.owner_login": "Enter",
			"gb.owner_logout": "Exit",
			"gb.name_ph": "Name (optional)",
			"gb.text_ph": "Hi, welcome! Leave a note — someone will read it with care ✨",
			"gb.vis": "Visibility",
			"gb.vis_public": "Public",
			"gb.vis_self": "Only me",
			"gb.vis_hidden": "Hidden",
			"gb.post": "Post",
			"gb.posting": "Posting…",
			"gb.empty": "No messages yet — be the first to say hi!",
			"gb.empty_title": "Click here to leave a message",
			"gb.list_status": "Showing {shown} of {total}",
			"gb.load_more": "Load more",

			"gb.err_host": "The guestbook only works on the live site and local previews (127.0.0.1 / localhost).",
			"gb.owner_need": "Enter the owner password",
			"gb.owner_verifying": "Verifying…",
			"gb.owner_bad": "Wrong password, or owner mode is not enabled online",
			"gb.owner_net": "Verification failed — check your connection",
			"gb.owner_expired": "The owner password has expired — please sign in again",
			"gb.hidden_saved": "Saved as a hidden note (visible only in the local admin tool).",
			"gb.post_fail": "Couldn't post — please try again later",
			"gb.post_net": "Couldn't post — check your connection or try again later",
			"gb.anon": "Anonymous",
			"gb.only_me": "Only me",
			"gb.mt": "Machine translation",
			"gb.original_label": "Original",
			"gb.show_original": "Show original",
			"gb.show_translation": "Show translation",
			"gb.translating": "Translating…",
			"gb.trans_failed": "Translation unavailable for now — retrying later",
			"gb.tag.obs": "Observation",
			"gb.tag.judge": "Judgement",
			"gb.tag.decide": "Decision",
			"gb.tag.question": "Question",
			"gb.topic.T1": "Decisions & judgement",
			"gb.topic.T2": "Self-examination",
			"gb.topic.T3": "Energy & depletion",
			"gb.topic.T4": "Value & meaning",
			"gb.topic.T5": "Relationships & others",
			"gb.topic.T6": "Time & planning",
			"gb.topic.T7": "Modeling & tools",
			"gb.topic.T8": "Site & records",

			"footer.stats_aria": "Visit statistics",
			"footer.visits_pre": "Total visits",
			"footer.visits_post": "",
			"side.nav_aria": "Section navigation",
			"side.apps": "Apps",
			"side.domains": "Fields & interests",
			"side.story": "About",
			"side.guestbook": "Guestbook",

			"welcome": "Welcome ヾ(≧▽≦*)o",
			"egg.love": "Walk on, carrying my best wishes with you!",

			"nf.label": "You were looking for",
			"nf.tip": "The address may be misspelled, or the page has moved away.",
			"nf.home": "Home",
			"nf.maybe": "Did you mean"
		}
	};

	var root = document.documentElement;

	function readSaved() {
		try {
			var v = global.localStorage.getItem(KEY);
			if (LANGS.indexOf(v) !== -1) return v;
		} catch (e) {}
		return null;
	}

	function detect() {
		var saved = readSaved();
		if (saved) return saved;
		try {
			var nav = global.navigator || {};
			var first = nav.language || (nav.languages && nav.languages[0]) || "";
			return /^zh\b/i.test(first) ? "zh" : "en";
		} catch (e) {
			return "zh";
		}
	}

	function write(lang) {
		try {
			global.localStorage.setItem(KEY, lang);
		} catch (e) {}
	}

	function lookup(lang, key) {
		var table = DICT[lang] || DICT.zh;
		if (Object.prototype.hasOwnProperty.call(table, key)) return table[key];
		if (Object.prototype.hasOwnProperty.call(DICT.zh, key)) return DICT.zh[key];
		return null;
	}

	function format(text, vars) {
		if (!vars) return text;
		return text.replace(/\{(\w+)\}/g, function (m, name) {
			return vars[name] != null ? String(vars[name]) : m;
		});
	}

	var api = {
		lang: detect(),

		t: function (key, vars) {
			var value = lookup(api.lang, key);
			if (value == null) {
				/* 词典里没有的 key 原样返回，方便发现漏掉的文案 */
				return key;
			}
			return format(value, vars);
		},

		setLang: function (lang) {
			if (LANGS.indexOf(lang) === -1 || lang === api.lang) return;
			api.lang = lang;
			write(lang);
			apply();
			for (var i = 0; i < listeners.length; i++) {
				try { listeners[i](api.lang); } catch (e) {}
			}
		},

		onChange: function (fn) {
			if (typeof fn !== "function") return function () {};
			listeners.push(fn);
			return function () {
				var i = listeners.indexOf(fn);
				if (i > -1) listeners.splice(i, 1);
			};
		},

		apply: apply
	};

	function translateAttrs(el) {
		var spec = el.getAttribute("data-i18n-attr");
		if (!spec) return;
		var pairs = spec.split(";");
		for (var i = 0; i < pairs.length; i++) {
			var pair = pairs[i].trim();
			if (!pair) continue;
			var at = pair.indexOf(":");
			if (at < 1) continue;
			var attr = pair.slice(0, at).trim();
			var key = pair.slice(at + 1).trim();
			var value = lookup(api.lang, key);
			if (value != null) el.setAttribute(attr, value);
		}
	}

	function apply(scope) {
		var doc = scope && scope.querySelectorAll ? scope : document;
		/* 先确定文档语言，再替换静态文案 */
		root.setAttribute("lang", api.lang === "en" ? "en" : "zh-CN");

		var nodes = doc.querySelectorAll("[data-i18n]");
		for (var i = 0; i < nodes.length; i++) {
			var key = nodes[i].getAttribute("data-i18n");
			var value = lookup(api.lang, key);
			if (value != null) nodes[i].textContent = value;
		}

		var attrs = doc.querySelectorAll("[data-i18n-attr]");
		for (var j = 0; j < attrs.length; j++) translateAttrs(attrs[j]);
	}

	apply();
	global.CeleI18n = api;

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", function () {
			apply();
		});
	}
})(window);
