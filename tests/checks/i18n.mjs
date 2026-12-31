/* 中英双语：统一设置面板里的语言切换、留言按需翻译（成功/原文切换/排队跟进/退避自动重试/失败降级）、
 * 译文语言方向、分页、标签译文、404 文案联动、窄屏导航与英文应用卡片不溢出。 */
export const title = "中英双语与留言翻译";

export default async function run({ env, check, wait }) {
	const $ = (page, sel) => page.evaluate(`return document.querySelector(${JSON.stringify(sel)})?.textContent.trim() ?? null;`);
	const count = (page, sel) => page.evaluate(`return document.querySelectorAll(${JSON.stringify(sel)}).length;`);
	const texts = (page, sel) => page.evaluate(`return [...document.querySelectorAll(${JSON.stringify(sel)})].map((el) => el.textContent.trim());`);

	/* ---------- 1. 默认中文 → 点按钮切英文 → 按需翻译 → 切回中文 ---------- */
	{
		const page = await env.openPage();
		try {
			await page.load("/index.html");
			await wait(250);
			const zh = await page.evaluate(`
				return {
					lang: document.documentElement.lang,
					title: document.title,
					desc: document.querySelector('meta[name="description"]').content,
					nav: [...document.querySelectorAll('.nav-links a')].map((a) => a.textContent.trim()),
					legacyCount: document.querySelectorAll('#theme-menu, #lang-toggle').length,
					groups: document.querySelectorAll('.settings-menu__group').length,
					langPressed: [...document.querySelectorAll('.settings-menu__option[data-lang][aria-pressed="true"]')].map((el) => el.dataset.lang),
					gbTitle: document.querySelector('#guestbook h2').textContent.trim(),
				};
			`);
			check("默认中文：html lang=zh-CN", zh.lang === "zh-CN", zh.lang);
			check("默认中文：标题", zh.title.startsWith("Cele 的小站"), zh.title);
			check("默认中文：meta description", zh.desc.includes("CeleSlime 的个人主页"), zh.desc);
			check("默认中文：导航", zh.nav.join("/") === "小应用/领域/留言", zh.nav.join("/"));
			check("旧的独立主题/语言按钮已合并为设置面板", zh.legacyCount === 0 && zh.groups === 3, `${zh.legacyCount} / ${zh.groups}`);
			check("设置面板默认选中中文", zh.langPressed.join(',') === "zh", zh.langPressed.join(','));
			check("中文留言不触发翻译请求", page.translations.calls.length === 0, JSON.stringify(page.translations.calls));
			check("默认渲染 9 条留言", (await count(page, ".gb-item")) === 9);
			check("不再渲染 AI 回复块", (await count(page, ".gb-item-ai")) === 0);
			const bodyText = await page.evaluate("return document.body.innerText;");
			check("页面不出现旧 AI 回复内容", !bodyText.includes("欢迎欢迎～这里的花都是按名字生成的"));
			check("中文留言不显示翻译控件", (await count(page, ".gb-item-tr")) === 0);

			/* 在设置面板里切到英文：切换后面板保持展开，便于继续调整主题 */
			await page.evaluate(`document.getElementById('settings-trigger').click(); return 1;`);
			await wait(200);
			await page.evaluate(`document.querySelector('.settings-menu__option[data-lang="en"]').click(); return 1;`);
			await wait(800);
			const en = await page.evaluate(`
				return {
					lang: document.documentElement.lang,
					stored: localStorage.getItem('lang'),
					title: document.title,
					desc: document.querySelector('meta[name="description"]').content,
					locale: document.querySelector('meta[property="og:locale"]').content,
					nav: [...document.querySelectorAll('.nav-links a')].map((a) => a.textContent.trim()),
					settingsOpen: document.getElementById('settings-menu').classList.contains('open'),
					triggerAria: document.getElementById('settings-trigger').getAttribute('aria-label'),
					triggerTitle: document.getElementById('settings-trigger').getAttribute('title'),
					langLabel: document.querySelector('#settings-language-label').textContent.trim(),
					langPressed: [...document.querySelectorAll('.settings-menu__option[data-lang][aria-pressed="true"]')].map((el) => el.dataset.lang),
					gbTitle: document.querySelector('#guestbook h2').textContent.trim(),
					gbPost: document.querySelector('#comment-form .gb-btn-label').textContent.trim(),
					labels: [...document.querySelectorAll('.settings-menu__label')].map((el) => el.textContent.trim()),
					story: document.querySelector('.story-toggle-label').textContent.trim(),
					placeholder: document.getElementById('gb-text').placeholder,
				};
			`);
			check("切英文：html lang=en", en.lang === "en", en.lang);
			check("切英文：写入 localStorage", en.stored === "en", String(en.stored));
			check("切英文：标题", en.title.startsWith("Cele's Little Site"), en.title);
			check("切英文：meta description", en.desc.includes("CeleSlime's personal homepage"), en.desc);
			check("切英文：og:locale=en_US", en.locale === "en_US", en.locale);
			check("切英文：导航", en.nav.join("/") === "Apps/Interests/Guestbook", en.nav.join("/"));
			check("切英文后语言组选中 English", en.langPressed.join(',') === "en" && en.langLabel === "Language", `${en.langPressed} / ${en.langLabel}`);
			check("切英文后设置面板保持展开且触发器文案同步", en.settingsOpen && en.triggerAria === "Close settings menu" && en.triggerTitle === "Settings", JSON.stringify({ open: en.settingsOpen, aria: en.triggerAria, title: en.triggerTitle }));
			check("切英文：留言板标题/按钮/占位符", en.gbTitle === "Guestbook" && en.gbPost === "Post" && en.placeholder.includes("Leave a note"), JSON.stringify(en));
			check("切英文：设置菜单三组文案", en.labels.join("/") === "Mode/Color scheme/Language", en.labels.join("/"));
			check("切英文：时间线按钮文案", en.story.startsWith("Expand") || en.story.startsWith("Collapse"), en.story);

			/* 翻译请求：一次批量带上全部 9 条（≤10） */
			const calls = page.translations.calls;
			check("英文界面：请求了英文译文", calls.length >= 1 && calls[0].to === "en", JSON.stringify(calls));
			const firstIds = calls.length ? calls[0].ids.slice().sort() : [];
			check("英文界面：首请求包含全部 9 个 id", firstIds.join(",") === "c1,c2,c3,c4,c5,c6,c7,c8,c9", firstIds.join(","));
			check("9 条留言都显示译文", (await count(page, ".gb-item-text")) === 9 && (await texts(page, ".gb-item-text")).every((s) => s.startsWith("[EN translation] ")));
			check("9 条留言都有机器翻译徽标", (await count(page, ".gb-item-tr .gb-tr-badge--mt")) === 9);
			check("译文就绪后不再显示翻译中", (await count(page, ".gb-tr-note")) === 0);

			/* 切回原文 / 再切回译文 */
			const originalFirst = "你好呀，第一次来，页面做得好看温柔 🌸";
			await page.evaluate(`document.querySelector('#comment-list .gb-tr-toggle').click(); return 1;`);
			await wait(250);
			check("点查看原文：只切换这一条", (await texts(page, ".gb-item-text"))[0] === originalFirst && (await texts(page, ".gb-item-text"))[1].startsWith("[EN translation] "));
			check("查看原文时徽标变为 Original", (await texts(page, ".gb-tr-badge"))[0] === "Original", (await texts(page, ".gb-tr-badge"))[0]);
			check("查看原文时按钮变为 Show translation", (await texts(page, ".gb-tr-toggle"))[0] === "Show translation", (await texts(page, ".gb-tr-toggle"))[0]);
			await page.evaluate(`document.querySelector('#comment-list .gb-tr-toggle').click(); return 1;`);
			await wait(250);
			check("再点一次回到译文", (await texts(page, ".gb-item-text"))[0].startsWith("[EN translation] ") && (await texts(page, ".gb-tr-badge"))[0] === "Machine translation");

			/* 先收起设置面板，避免固定层影响窄屏测量 */
			await page.evaluate(`document.getElementById('settings-trigger').click(); return 1;`);
			await wait(250);

			/* 窄屏英文导航不溢出 */
			await page.setViewport(360, 800);
			const narrow = await page.evaluate(`
				const vw = window.innerWidth;
				const r = (sel) => { const el = document.querySelector(sel); const b = el.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width) }; };
				return { vw, logo: r('.nav-logo'), links: r('.nav-links'), docW: document.documentElement.scrollWidth };
			`);
			check("360px 英文导航在视口内", narrow.logo.l >= 0 && narrow.links.r <= narrow.vw && narrow.links.l >= narrow.logo.r, JSON.stringify(narrow));
			await page.setViewport(1280, 900);

			/* 切回中文：原文不再需要翻译，不应发出 to=zh 请求 */
			const before = page.translations.calls.length;
			await page.evaluate(`document.getElementById('settings-trigger').click(); return 1;`);
			await wait(200);
			await page.evaluate(`document.querySelector('.settings-menu__option[data-lang="zh"]').click(); return 1;`);
			await wait(500);
			const zh2 = await page.evaluate(`return { lang: document.documentElement.lang, title: document.title };`);
			check("切回中文：html/title 恢复", zh2.lang === "zh-CN" && zh2.title.startsWith("Cele 的小站"), JSON.stringify(zh2));
			check("切回中文：正文恢复原文", (await texts(page, ".gb-item-text"))[0] === originalFirst);
			check("切回中文：没有多余的翻译请求", page.translations.calls.length === before && page.translations.calls.every((c) => c.to === "en"), JSON.stringify(page.translations.calls.slice(before)));
			check("切回中文：翻译控件消失", (await count(page, ".gb-item-tr")) === 0);
			check("页面无 JS 报错", page.errors.length === 0, page.errors.join(" | "));
		} finally {
			await page.close();
		}
	}

	/* ---------- 2. 语言持久化 + 一次性排队（模拟后端并行上限 3）自动跟进 ---------- */
	{
		const page = await env.openPage();
		try {
			page.translations.mode = "queue-once";
			await page.load("/index.html", { lang: "en" });
			await wait(1400);
			const calls = page.translations.calls;
			check("刷新后语言保持英文", (await page.evaluate("return document.documentElement.lang;")) === "en" && (await page.evaluate("return localStorage.getItem('lang');")) === "en");
			check("排队响应触发第二次跟进请求", calls.length === 2, JSON.stringify(calls.map((c) => ({ n: c.ids.length, to: c.to }))));
			const first = calls[0] || { ids: [] };
			const second = calls[1] || { ids: [] };
			check("首次请求 9 个 id，跟进请求剩余 6 个", first.ids.length === 9 && second.ids.length === 6, `${first.ids.length}/${second.ids.length}`);
			check("两次请求的 id 不重复且并集为全部", new Set([...first.ids, ...second.ids]).size === 9 && second.ids.slice().sort().join(",") === "c4,c5,c6,c7,c8,c9", JSON.stringify({ first: first.ids, second: second.ids }));
			check("已完成的前 3 条不会被再次请求", second.ids.every((id) => !["c1", "c2", "c3"].includes(id)), JSON.stringify(second.ids));
			check("跟进完成后 9 条全部显示译文", (await count(page, ".gb-tr-badge--mt")) === 9 && (await count(page, ".gb-tr-note")) === 0);
			check("页面无 JS 报错（排队）", page.errors.length === 0, page.errors.join(" | "));
		} finally {
			await page.close();
		}
	}

	/* ---------- 3. 全部退避 pending：到期自动重试（不需要用户操作） ---------- */
	{
		const page = await env.openPage();
		try {
			page.translations.mode = "pending";
			page.translations.retryMs = 300;
			await page.load("/index.html", { lang: "en" });
			await wait(450);
			check("退避中：先显示原文", (await texts(page, ".gb-item-text")).every((s) => !s.startsWith("[EN translation] ")));
			check("退避中：显示稍后重试提示", (await count(page, ".gb-tr-note--failed")) === 9 && (await texts(page, ".gb-tr-note--failed"))[0] === "Translation unavailable for now — retrying later");
			check("退避中：还没拿到译文", (await count(page, ".gb-tr-badge--mt")) === 0);
			const before = page.translations.calls.length;
			check("退避状态下会按 retryAfterMs 再次请求", before >= 2, String(before));
			/* 后端恢复：不改界面、不刷新，到点自动拿到译文 */
			page.translations.mode = "done";
			await wait(900);
			check("后端恢复后自动重试拿到译文", page.translations.calls.length > before && (await count(page, ".gb-tr-badge--mt")) === 9);
			check("自动重试后全部显示译文", (await texts(page, ".gb-item-text")).every((s) => s.startsWith("[EN translation] ")));
			check("页面无 JS 报错（重试）", page.errors.length === 0, page.errors.join(" | "));
		} finally {
			await page.close();
		}
	}

	/* ---------- 4. 翻译接口报错：不崩、显示失败提示、保留原文 ---------- */
	{
		const page = await env.openPage();
		try {
			page.translations.mode = "error";
			await page.load("/index.html", { lang: "en" });
			await wait(600);
			check("翻译接口 500：请求失败后保留原文", (await texts(page, ".gb-item-text")).every((s) => !s.startsWith("[EN translation] ")) && (await texts(page, ".gb-item-text")).length === 9);
			check("翻译接口 500：显示失败提示", (await count(page, ".gb-tr-note--failed")) === 9 && (await texts(page, ".gb-tr-note--failed"))[0] === "Translation unavailable for now — retrying later");
			check("翻译接口 500：不显示机器翻译徽标", (await count(page, ".gb-tr-badge--mt")) === 0);
			check("翻译接口 500：仍正常渲染留言列表", (await count(page, ".gb-item")) === 9);
		} finally {
			await page.close();
		}
	}

	/* ---------- 5. 英文原文在中文界面：反向请求 zh 译文，中文留言不请求 ---------- */
	{
		const page = await env.openPage();
		try {
			page.setComments([
				{ id: "e1", name: "Ada", text: "Hello from the other language side!", time: "2026-11-21T13:00:00.000Z" },
				{ id: "z1", name: "小林", text: "中文留言不应被翻译。", time: "2026-11-20T13:00:00.000Z" }
			]);
			await page.load("/index.html");
			await wait(600);
			const calls = page.translations.calls;
			check("中文界面只请求英文原文的 zh 译文", calls.length === 1 && calls[0].to === "zh" && calls[0].ids.join(",") === "e1", JSON.stringify(calls));
			const list = await page.evaluate(`
				return [...document.querySelectorAll('#comment-list .gb-item')].map((el) => ({
					id: el.getAttribute('data-id'),
					text: el.querySelector('.gb-item-text').textContent.trim(),
					tr: el.querySelector('.gb-item-tr') ? el.querySelector('.gb-item-tr').textContent.trim() : '',
					badge: el.querySelector('.gb-tr-badge') ? el.querySelector('.gb-tr-badge').textContent.trim() : '',
					btn: el.querySelector('.gb-tr-toggle') ? el.querySelector('.gb-tr-toggle').textContent.trim() : '',
				}));`);
			check("英文原文显示中文译文", list[0].id === "e1" && list[0].text === "[ZH translation] Hello from the other language side!" && list[0].badge === "机器翻译" && list[0].btn === "查看原文", JSON.stringify(list[0]));
			check("中文原文不显示翻译控件", list[1].id === "z1" && list[1].text === "中文留言不应被翻译。" && list[1].tr === "", JSON.stringify(list[1]));
			await page.evaluate(`document.querySelector('#comment-list .gb-tr-toggle').click(); return 1;`);
			await wait(200);
			const after = await page.evaluate(`
				const el = document.querySelector('#comment-list .gb-item[data-id="e1"]');
				return { text: el.querySelector('.gb-item-text').textContent.trim(), badge: el.querySelector('.gb-tr-badge').textContent.trim(), btn: el.querySelector('.gb-tr-toggle').textContent.trim() };`);
			check("中文界面点查看原文：显示英文原文", after.text === "Hello from the other language side!" && after.badge === "原文" && after.btn === "查看译文", JSON.stringify(after));
			check("页面无 JS 报错（反向翻译）", page.errors.length === 0, page.errors.join(" | "));
		} finally {
			await page.close();
		}
	}

	/* ---------- 6. 分页：默认 12 条 + 加载更多 ---------- */
	{
		const page = await env.openPage();
		try {
			const list = [];
			const base = Date.UTC(2026, 10, 20, 12, 0, 0);
			for (let i = 1; i <= 25; i++) {
				list.push({
					id: "p" + i,
					name: "访客 " + i,
					text: "第 " + i + " 条留言：这是一条用来测试分页的中文留言。",
					time: new Date(base - i * 3600000).toISOString(),
					...(i === 1 ? { tags: { type: "判断", topic: "T3", basis: "A1" } } : {})
				});
			}
			page.setComments(list);
			await page.load("/index.html");
			await wait(300);
			check("分页：首屏只渲染 12 条", (await count(page, ".gb-item")) === 12, String(await count(page, ".gb-item")));
			check("分页：显示 已显示 12 / 25 条", (await $ (page, "#gb-list-status")) === "已显示 12 / 25 条", String(await $ (page, "#gb-list-status")));
			check("分页：加载更多按钮可见", (await page.evaluate("return !document.getElementById('gb-load-more').hidden;")) === true);
			const tagZh = await page.evaluate(`
				const first = document.querySelector('#comment-list .gb-item[data-id="p1"]');
				const type = first.querySelector('.gb-tag-type');
				const tags = [...first.querySelectorAll('.gb-item-tags .gb-tag')].map((el) => el.textContent.trim());
				return { typeText: type.textContent.trim(), typeData: type.getAttribute('data-type'), tags, topic: window.CeleI18n.t('gb.topic.T3') };`);
			check("标签按中文显示：类型/议题/依据", tagZh.typeText === "判断" && tagZh.typeData === "判断" && tagZh.tags.length === 3 && tagZh.tags[1] === tagZh.topic && tagZh.tags[2] === "A1", JSON.stringify(tagZh));
			await page.evaluate(`document.getElementById('gb-load-more').click(); return 1;`);
			await wait(250);
			check("分页：第一次加载更多后 24 条", (await count(page, ".gb-item")) === 24 && (await $ (page, "#gb-list-status")) === "已显示 24 / 25 条", String(await count(page, ".gb-item")));
			await page.evaluate(`document.getElementById('gb-load-more').click(); return 1;`);
			await wait(250);
			check("分页：第二次加载更多后 25 条", (await count(page, ".gb-item")) === 25 && (await $ (page, "#gb-list-status")) === "已显示 25 / 25 条", String(await count(page, ".gb-item")));
			check("分页：全部显示后隐藏加载更多", (await page.evaluate("return document.getElementById('gb-load-more').hidden;")) === true);
			check("分页：全部中文时不请求翻译", page.translations.calls.length === 0, JSON.stringify(page.translations.calls));

			/* 标签随界面语言切换：类型与议题翻译，data-type 保持中文原值，依据 A1 不译 */
			await page.setViewport(1280, 900);
			await page.evaluate(`document.getElementById('settings-trigger').click(); return 1;`);
			await wait(200);
			await page.evaluate(`document.querySelector('.settings-menu__option[data-lang="en"]').click(); return 1;`);
			await wait(1200);
			const tagEn = await page.evaluate(`
				const first = document.querySelector('#comment-list .gb-item[data-id="p1"]');
				const type = first.querySelector('.gb-tag-type');
				const tags = [...first.querySelectorAll('.gb-item-tags .gb-tag')].map((el) => el.textContent.trim());
				return { typeText: type.textContent.trim(), typeData: type.getAttribute('data-type'), tags, topic: window.CeleI18n.t('gb.topic.T3'), status: document.getElementById('gb-list-status').textContent.trim(), more: document.getElementById('gb-load-more').textContent.trim() };`);
			check("标签按英文显示：Judgement + 议题 + A1", tagEn.typeText === "Judgement" && tagEn.typeData === "判断" && tagEn.tags[1] === tagEn.topic && tagEn.tags[2] === "A1", JSON.stringify(tagEn));
			check("分页状态/按钮随语言切换", tagEn.status === "Showing 25 of 25" && tagEn.more === "Load more", JSON.stringify(tagEn));
			check("页面无 JS 报错（分页/标签）", page.errors.length === 0, page.errors.join(" | "));
		} finally {
			await page.close();
		}
	}

	/* ---------- 7. 移动端英文应用卡片：宽度不被长英文撑出网格 / 屏幕 ---------- */
	{
		const page = await env.openPage();
		try {
			await page.load("/index.html", { lang: "en" });
			await wait(300);
			for (const width of [320, 360, 390, 480, 768]) {
				await page.setViewport(width, 900);
				const lay = await page.evaluate(`
					const vw = window.innerWidth;
					const grid = document.querySelector('#apps > .grid');
					const gr = grid.getBoundingClientRect();
					const tiles = [...grid.querySelectorAll(':scope > a.tile')].map((a) => {
						const r = a.getBoundingClientRect();
						const top = a.querySelector('.tile-top').getBoundingClientRect();
						return { left: r.left, right: r.right, width: r.width, topLeft: top.left, topRight: top.right };
					});
					return {
						vw,
						gridLeft: gr.left, gridRight: gr.right, gridWidth: gr.width,
						gridScrollWidth: grid.scrollWidth, gridClientWidth: grid.clientWidth,
						tiles, cols: getComputedStyle(grid).gridTemplateColumns.trim().split(/\\s+/).length,
						docScrollWidth: document.documentElement.scrollWidth
					};
				`);
				const label = `${width}px（实际视口 ${lay.vw}px）`;
				const allWithin = lay.tiles.length === 6 && lay.tiles.every((t) => t.left >= lay.gridLeft - 0.5 && t.right <= lay.gridRight + 0.5 && t.topLeft >= lay.gridLeft - 0.5 && t.topRight <= lay.gridRight + 0.5);
				check(`${label}: 6 张英文卡片都在网格内`, allWithin, JSON.stringify({ grid: [lay.gridLeft, lay.gridRight], tiles: lay.tiles.map((t) => [t.left, t.right, t.topRight]) }));
				check(`${label}: 应用网格无横向溢出`, lay.gridScrollWidth <= lay.gridClientWidth + 1, `${lay.gridScrollWidth}/${lay.gridClientWidth}`);
				check(`${label}: 页面无横向滚动`, lay.docScrollWidth <= lay.vw + 1, `${lay.docScrollWidth}/${lay.vw}`);
				if (width <= 480) check(`${label}: 移动端单列布局`, lay.cols === 1, String(lay.cols));
			}
			const realErrors = page.errors.filter((e) => !/cele-api\.pages\.dev|favicon\.ico|CORS policy|ERR_FAILED|status of 404/.test(e));
			check("移动端英文卡片用例无 JS 报错", realErrors.length === 0, realErrors.join(" | "));
		} finally {
			await page.close();
		}
	}

	/* ---------- 8. 404 页英文 + 运行时切换回中文 ---------- */
	{
		const page = await env.openPage();
		try {
			await page.load("/syw/tpy", { lang: "en" });
			await wait(300);
			const en = await page.evaluate(`
				const box = document.getElementById('error_suggest');
				return {
					lang: document.documentElement.lang,
					label: document.querySelector('.error_label').textContent.trim(),
					tip: document.querySelector('.error_tip').textContent.trim(),
					back: document.querySelector('.back').textContent.trim(),
					suggest: box.hidden ? '' : box.textContent.trim(),
				};`);
			check("404 英文：标签/提示/主页按钮", en.lang === "en" && en.label === "You were looking for" && en.tip === "The address may be misspelled, or the page has moved away." && en.back === "Home", JSON.stringify(en));
			check("404 英文：建议文案带目标", en.suggest.includes("Did you mean") && en.suggest.includes("/syw/"), en.suggest);
			await page.evaluate(`window.CeleI18n.setLang('zh'); return 1;`);
			await wait(300);
			const zh = await page.evaluate(`
				const box = document.getElementById('error_suggest');
				return { lang: document.documentElement.lang, label: document.querySelector('.error_label').textContent.trim(), suggest: box.hidden ? '' : box.textContent.trim() };`);
			check("404 运行时切中文：标签与建议同步", zh.lang === "zh-CN" && zh.label === "你访问的地址" && zh.suggest.includes("你要找的可能是") && zh.suggest.includes("/syw/"), JSON.stringify(zh));
			const realErrors = page.errors.filter((x) => !/status of 404|ERR_ABORTED|favicon\.ico/.test(x));
			check("404 页无 JS 报错", realErrors.length === 0, realErrors.join(" | "));
		} finally {
			await page.close();
		}
	}
}
