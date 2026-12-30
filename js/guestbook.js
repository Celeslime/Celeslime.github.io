/* 留言板 + 访问统计 + 按需翻译：独立模块，调用 Cloudflare Pages API（cele-api.pages.dev）
   所有请求失败均静默降级，不影响页面本身。
   要点：
   1) 最新留言在前，分页（PAGE_SIZE 条，"加载更多"逐步展开）；
   2) 界面语言为中文时请求英→中译文，为英文时请求中→英译文；只请求当前已展开的留言，
      译文由后端缓存在 KV，正文不变时重复进入页面不会再次调用模型；
   3) 译文未就绪时先显示原文并标注"翻译中…"；退避中/网络失败显示"暂时不可用，稍后重试"，
      到期自动重试，不依赖用户再发一条留言；
   4) 轮询随打标进度调整：有未打标（meta.nextTagAt）时 15–60s 拉一次，全部就绪后降为 60s，
      标签页隐藏时暂停、回到前台立即补拉，尽量减少请求次数。
   5) AI 自动回复已下线：不再渲染 ai_reply / 思考中占位。 */
(function () {
	"use strict";

	var API = "https://cele-api.pages.dev";
	/* cele-api 的 CORS 只放行下面这个来源；本地预览也加进了白名单。
	   其它环境（file://、随机端口等）一律静默跳过，避免控制台刷一串 CORS 报错。 */
	var ALLOWED_HOSTS = ["celeslime.github.io", "127.0.0.1", "localhost", "192.168.3.10"];
	function apiEnabled() {
		try { return ALLOWED_HOSTS.indexOf(location.hostname) !== -1; } catch (e) { return false; }
	}

	var listEl = document.getElementById("comment-list");
	var emptyEl = document.getElementById("comment-empty");
	var visitsEl = document.getElementById("visits");
	var formEl = document.getElementById("comment-form");
	var nameEl = document.getElementById("gb-name");
	var textEl = document.getElementById("gb-text");
	var countEl = document.getElementById("gb-count");
	var previewEl = document.getElementById("gb-avatar-preview");
	var btnEl = formEl ? formEl.querySelector("button") : null;
	var btnLabelEl = btnEl ? btnEl.querySelector(".gb-btn-label") : null;
	var ownerToggleEl = document.getElementById("gb-owner-toggle");
	var ownerPanelEl = document.getElementById("gb-owner-panel");
	var ownerTokenEl = document.getElementById("gb-owner-token");
	var ownerLoginEl = document.getElementById("gb-owner-login");
	var ownerLogoutEl = document.getElementById("gb-owner-logout");
	var ownerMsgEl = document.getElementById("gb-owner-msg");
	var visibilityEl = document.getElementById("gb-visibility");
	var footEl = document.getElementById("gb-list-foot");
	var statusEl = document.getElementById("gb-list-status");
	var moreEl = document.getElementById("gb-load-more");

	var i18n = window.CeleI18n;
	function t(key, vars, fallback) {
		if (i18n && i18n.t) {
			var value = i18n.t(key, vars);
			if (value !== key) return value;
		}
		return fallback == null ? key : fallback;
	}

	var MAX_LEN = 500;
	var PAGE_SIZE = 12;
	var OWNER_TOKEN_KEY = "gb-owner-token";
	var POLL_IDLE_MS = 60000;          /* 没有待打标任务时的轮询间隔 */
	var POLL_MIN_MS = 15000;           /* 有待打标任务时的最短 / 最长间隔 */
	var POLL_MAX_MS = 60000;
	var TRANSLATE_BATCH = 10;          /* 后端单次最多接收 10 个 id */
	var TRANSLATE_FOLLOWUP_MS = 300;   /* 后端把超出并行的条目标为排队（retryAfterMs=0）后的跟进间隔 */
	var TRANSLATE_NET_RETRY_MS = 30000;

	/* 留言列表（已按时间倒序）与当前展开数量 */
	var comments = [];
	var shownCount = PAGE_SIZE;
	var loading = false;
	var pollTimer = null;
	var ownerActive = false;
	var ownerMsgState = null;

	/* 译文状态：key = id + "|" + 目标语言 */
	var transDone = {};        /* { status: "done" | "same" | "missing", text? } */
	var transWait = {};        /* 下次可重试的时间戳（退避或网络失败） */
	var transRequesting = {};  /* 正在请求中，避免重复提交同一 id */
	var originalIds = {};      /* id -> true 时显示原文（默认显示译文） */
	var trBusy = false;
	var trTimer = null;
	var trHoldUntil = 0;

	function targetLang() {
		return i18n && i18n.lang === "en" ? "en" : "zh";
	}

	function transKey(id, to) { return id + "|" + to; }

	/* 与后端 detectLang 同一规则：汉字按 3 个字母计权，其余看拉丁字母数 */
	function detectLang(text) {
		var s = text == null ? "" : String(text);
		var cjk = (s.match(/[\u3400-\u9fff]/g) || []).length;
		var latin = (s.match(/[A-Za-z]/g) || []).length;
		if (!cjk && !latin) return "und";
		return cjk * 3 >= latin ? "zh" : "en";
	}

	function langOf(c) { return c.lang || detectLang(c.text); }

	function needsTranslation(c, to) {
		if (!c || !c.text) return false;
		var lang = langOf(c);
		return lang !== "und" && lang !== to;
	}

	/* 转义留言内容，避免把用户输入当 HTML 渲染 */
	function esc(s) {
		var div = document.createElement("div");
		div.textContent = s == null ? "" : String(s);
		return div.innerHTML;
	}

	/* ---------- 站长模式 ----------
	   口令只存在本机 localStorage，只随 cele-api 请求的 Authorization 头发送；
	   不写进 URL、不交给别的域名、不显示在页面内容里。 */
	function getOwnerToken() {
		try { return localStorage.getItem(OWNER_TOKEN_KEY) || ""; } catch (e) { return ""; }
	}

	function saveOwnerToken(token) {
		try {
			if (token) localStorage.setItem(OWNER_TOKEN_KEY, token);
			else localStorage.removeItem(OWNER_TOKEN_KEY);
		} catch (e) {}
	}

	function authHeaders(extra) {
		var headers = extra || {};
		var token = getOwnerToken();
		if (token) headers["Authorization"] = "Bearer " + token;
		return headers;
	}

	function ownerMsg(key, vars) {
		ownerMsgState = key ? { key: key, vars: vars } : null;
		if (!ownerMsgEl) return;
		ownerMsgEl.textContent = key ? t(key, vars, key) : "";
		ownerMsgEl.classList.toggle("show", !!key);
	}

	function updateOwnerUI() {
		if (ownerToggleEl) {
			ownerToggleEl.textContent = t(ownerActive ? "gb.owner_on" : "gb.owner", null, ownerActive ? "站长模式 · 已进入" : "站长");
			ownerToggleEl.classList.toggle("is-on", ownerActive);
		}
		if (visibilityEl) visibilityEl.hidden = !ownerActive;
		if (ownerLoginEl) ownerLoginEl.hidden = ownerActive;
		if (ownerLogoutEl) ownerLogoutEl.hidden = !ownerActive;
		if (ownerTokenEl) ownerTokenEl.hidden = ownerActive;
	}

	function loginOwner() {
		var token = ownerTokenEl ? ownerTokenEl.value.trim() : "";
		if (!token) return ownerMsg("gb.owner_need");
		ownerMsg("gb.owner_verifying");
		fetch(API + "/api/comments", { headers: { "Authorization": "Bearer " + token } })
			.then(function (r) { return r.json(); })
			.then(function (d) {
				if (d && d.ok && d.owner) {
					saveOwnerToken(token);
					ownerActive = true;
					ownerMsg(null);
					updateOwnerUI();
					applyData(d, true);
				} else {
					ownerActive = false;
					updateOwnerUI();
					ownerMsg("gb.owner_bad");
					loadComments(true);
				}
			})
			.catch(function () { ownerMsg("gb.owner_net"); });
	}

	function pad(n) {
		return (n < 10 ? "0" : "") + n;
	}

	function fmtTime(iso) {
		try {
			var d = new Date(iso);
			if (isNaN(d.getTime())) return "";
			return (
				d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) +
				" " + pad(d.getHours()) + ":" + pad(d.getMinutes())
			);
		} catch (e) {
			return "";
		}
	}

	/* 留言头像：按昵称复用 flower.js 的 generateAvatar 生成 SVG（无网格、透明、水印"鸿"）。
	   渲染失败/无依赖时静默返回空，不影响留言内容。 */
	function avatar(name, extraClass) {
		if (typeof FlowerGen === "undefined" || !FlowerGen.generateAvatar) return "";
		try {
			var svg = FlowerGen.generateAvatar(name || "", { size: 72, res: 90 });
			return '<img class="gb-avatar' + (extraClass ? " " + extraClass : "") +
				'" alt="" width="32" height="32" decoding="async" ' +
				'src="data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) + '">';
		} catch (e) {
			return "";
		}
	}

	/* 输入框左侧的头像预览：跟着昵称实时重绘。
	   去抖 90ms，连续输入（尤其拼音）时不至于每敲一下都重算 SVG。 */
	var previewTimer = null;

	function updatePreview() {
		previewTimer = null;
		if (!previewEl) return;
		var name = nameEl ? nameEl.value.trim() : "";
		previewEl.classList.toggle("is-empty", !name);
		previewEl.innerHTML = avatar(name, "gb-avatar-preview-img");
	}

	function schedulePreview() {
		if (previewTimer) clearTimeout(previewTimer);
		previewTimer = setTimeout(updatePreview, 90);
	}

	/* ---------- 瀑布流排版 ----------
	   留言已按时间倒序，逐条放进"当前最短的一列"（同高取靠左），
	   于是最新的一条总在左上角，阅读顺序变成从左到右、从上到下。
	   例外：内容是长文时给卡片加 .gb-item--wide，跨两栏放置（见 WIDE_TEXT_LEN）。 */
	var MASONRY = { minWidth: 230, maxCols: 3, gap: 14 };
	/* 超过这个字数就跨两栏：长文挤在单栏里又窄又高，跨栏后行更长、卡片更矮。 */
	var WIDE_TEXT_LEN = 160;

	function layoutMasonry() {
		if (!listEl) return;
		var items = listEl.getElementsByClassName("gb-item");
		if (!items.length) {
			listEl.style.height = "";
			return;
		}
		var width = listEl.clientWidth;
		if (!width) return;
		var cols = Math.max(1, Math.min(
			MASONRY.maxCols,
			Math.floor((width + MASONRY.gap) / (MASONRY.minWidth + MASONRY.gap))
		));
		var colWidth = (width - MASONRY.gap * (cols - 1)) / cols;
		var heights = [];
		var i;
		for (i = 0; i < cols; i++) heights.push(0);
		for (i = 0; i < items.length; i++) {
			var el = items[i];
			/* 跨栏数：最多 2 栏；只有一栏时自动退回 1（手机上不会溢出） */
			var span = el.classList.contains("gb-item--wide") ? Math.min(2, cols) : 1;
			el.style.width = (colWidth * span + MASONRY.gap * (span - 1)) + "px";
			var h = el.offsetHeight;
			var col = 0;
			var bestTop = Infinity;
			/* 在能容纳 span 栏的起点里，挑"这 span 栏中最高的那一栏最矮"的位置 */
			for (var c = 0; c + span <= cols; c++) {
				var top = 0;
				for (var k = 0; k < span; k++) {
					if (heights[c + k] > top) top = heights[c + k];
				}
				if (top < bestTop - 0.5) { bestTop = top; col = c; }
			}
			if (bestTop === Infinity) bestTop = 0;
			el.style.left = col * (colWidth + MASONRY.gap) + "px";
			el.style.top = bestTop + "px";
			for (var m = 0; m < span; m++) heights[col + m] = bestTop + h + MASONRY.gap;
		}
		var tallest = 0;
		for (i = 0; i < heights.length; i++) {
			if (heights[i] > tallest) tallest = heights[i];
		}
		listEl.style.height = (tallest - MASONRY.gap) + "px";
	}

	/* ---------- 结构化标签 ----------
	   后端打标给出中文原值（类型：观测/判断/决议/提问；议题：T1-T8；依据：A1-A3）。
	   类型和议题按当前语言显示，data-type 仍保留中文原值供样式匹配；依据 A1-A3 是编号不翻译。 */
	var SHOW_TAGS = true;
	var TAG_TYPE_KEY = { "观测": "gb.tag.obs", "判断": "gb.tag.judge", "决议": "gb.tag.decide", "提问": "gb.tag.question" };

	function tagBlock(c) {
		if (!SHOW_TAGS || !c.tags || !c.tags.type) return "";
		var typeText = t(TAG_TYPE_KEY[c.tags.type] || "", null, c.tags.type);
		var topicText = c.tags.topic ? t("gb.topic." + c.tags.topic, null, "") : "";
		var html = '<div class="gb-item-tags">' +
			'<span class="gb-tag gb-tag-type" data-type="' + esc(c.tags.type) + '">' + esc(typeText) + "</span>";
		if (topicText) html += '<span class="gb-tag">' + esc(topicText) + "</span>";
		if (c.tags.basis) html += '<span class="gb-tag gb-tag-basis">' + esc(c.tags.basis) + "</span>";
		return html + "</div>";
	}

	/* ---------- 译文展示 ----------
	   有可用译文时默认显示译文 + "机器翻译"标记，可切换看原文；
	   还没拿到时显示原文 + 状态说明（翻译中 / 暂时不可用）。 */
	function shownText(c, to) {
		var done = transDone[transKey(c.id, to)];
		if (needsTranslation(c, to) && done && done.status === "done" && done.text && !originalIds[c.id]) {
			return done.text;
		}
		return c.text || "";
	}

	function translationBlock(c, to) {
		if (!needsTranslation(c, to)) return "";
		var key = transKey(c.id, to);
		var done = transDone[key];
		if (done && done.status === "done" && done.text) {
			var showOriginal = !!originalIds[c.id];
			var badge = showOriginal
				? '<span class="gb-tr-badge">' + esc(t("gb.original_label", null, "原文")) + "</span>"
				: '<span class="gb-tr-badge gb-tr-badge--mt">' + esc(t("gb.mt", null, "机器翻译")) + "</span>";
			var toggle = '<button type="button" class="gb-tr-toggle" data-tr-toggle="' + esc(c.id) +
				'" aria-pressed="' + (showOriginal ? "true" : "false") + '">' +
				esc(t(showOriginal ? "gb.show_translation" : "gb.show_original", null, showOriginal ? "查看译文" : "查看原文")) + "</button>";
			return '<div class="gb-item-tr">' + badge + toggle + "</div>";
		}
		var note;
		if (transWait[key] && transWait[key] > Date.now()) {
			note = '<span class="gb-tr-note gb-tr-note--failed">' + esc(t("gb.trans_failed", null, "翻译暂时不可用，稍后重试")) + "</span>";
		} else {
			note = '<span class="gb-tr-note">' + esc(t("gb.translating", null, "翻译中…")) + "</span>";
		}
		return '<div class="gb-item-tr">' + note + "</div>";
	}

	function updateListFoot() {
		var total = comments.length;
		if (footEl) footEl.hidden = total === 0;
		if (statusEl) {
			statusEl.textContent = total
				? t("gb.list_status", { shown: Math.min(shownCount, total), total: total }, "已显示 {shown} / {total} 条")
				: "";
		}
		if (moreEl) moreEl.hidden = shownCount >= total;
	}

	function renderComments(animate) {
		if (!listEl) return;
		listEl.innerHTML = "";
		listEl.classList.toggle("gb-settled", !animate);
		if (!comments.length) {
			if (emptyEl) emptyEl.style.display = "";
			updateListFoot();
			layoutMasonry();
			return;
		}
		if (emptyEl) emptyEl.style.display = "none";
		var to = targetLang();
		comments.slice(0, shownCount).forEach(function (c) {
			var li = document.createElement("li");
			li.className = "gb-item" + (shownText(c, to).length >= WIDE_TEXT_LEN ? " gb-item--wide" : "");
			li.setAttribute("data-id", c.id);
			var visBadge = ownerActive && c.visibility === "self"
				? '<span class="gb-item-vis">' + esc(t("gb.only_me", null, "仅自己")) + "</span>"
				: "";
			li.innerHTML =
				'<div class="gb-item-head">' +
				'<span class="gb-item-user">' + avatar(c.name) +
				'<span class="gb-item-name">' + esc(c.name || t("gb.anon", null, "匿名")) + "</span>" + visBadge + "</span>" +
				'<span class="gb-item-time">' + esc(fmtTime(c.time)) + "</span>" +
				"</div>" +
				'<p class="gb-item-text">' + esc(shownText(c, to)) + "</p>" +
				tagBlock(c) +
				translationBlock(c, to);
			listEl.appendChild(li);
		});
		updateListFoot();
		layoutMasonry();
		pumpTranslations();
	}

	function sortComments(list) {
		return (list || []).slice().sort(function (a, b) {
			return (new Date(b.time).getTime() || 0) - (new Date(a.time).getTime() || 0);
		});
	}

	function applyData(d, animate) {
		comments = sortComments(d.comments);
		if (!comments.length) shownCount = PAGE_SIZE;
		renderComments(animate);
		schedulePoll(d.meta && d.meta.nextTagAt);
	}

	function loadComments(animate) {
		if (!apiEnabled() || !listEl || loading) return;
		loading = true;
		var hadToken = !!getOwnerToken();
		fetch(API + "/api/comments", { headers: authHeaders() })
			.then(function (r) { return r.json(); })
			.then(function (d) {
				if (!d || !d.ok) { schedulePoll(null); return; }
				if (d.owner) {
					ownerActive = true;
				} else if (hadToken) {
					/* 口令失效（或线上还没启用站长模式）：清掉本地口令，回到访客视图 */
					ownerActive = false;
					saveOwnerToken("");
					ownerMsg("gb.owner_expired");
				} else {
					ownerActive = false;
				}
				updateOwnerUI();
				applyData(d, animate);
			})
			.catch(function () { schedulePoll(null); })
			.finally(function () { loading = false; });
	}

	/* 轮询：有未完成的打标任务时按 meta.nextTagAt 调整间隔，空闲时降到 60s；标签页隐藏时停止 */
	function schedulePoll(nextTagAt) {
		if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
		if (document.hidden || !apiEnabled()) return;
		var now = Date.now();
		var delay = POLL_IDLE_MS;
		if (nextTagAt) {
			var at = Number(nextTagAt) - now;
			if (!isFinite(at)) at = 0;
			delay = Math.min(POLL_MAX_MS, Math.max(POLL_MIN_MS, at + 1500));
		}
		pollTimer = setTimeout(function () {
			pollTimer = null;
			if (document.hidden) return;
			loadComments();
		}, delay);
	}

	document.addEventListener("visibilitychange", function () {
		if (document.hidden) {
			if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
		} else {
			loadComments();
		}
	});

	/* ---------- 按需翻译 ----------
	   只为当前展开（comments.slice(0, shownCount)）且源语言与界面语言不同的留言请求译文。
	   后端单次最多同步 3 条、其余返回 pending(retryAfterMs=0) 让前端接着要；
	   退避中（retryAfterMs>0）或网络失败则记下下次可重试时间，到点自动重试。 */
	function setTrTimer(ms) {
		if (trTimer) clearTimeout(trTimer);
		trTimer = setTimeout(function () {
			trTimer = null;
			pumpTranslations();
		}, Math.max(50, ms));
	}

	function pumpTranslations() {
		if (!apiEnabled() || !listEl || trBusy) return;
		var now = Date.now();
		if (trHoldUntil && now < trHoldUntil) {
			setTrTimer(trHoldUntil - now + 20);
			return;
		}
		var to = targetLang();
		var batch = [];
		var nextAt = null;
		comments.slice(0, shownCount).forEach(function (c) {
			var key = transKey(c.id, to);
			if (transDone[key] || transRequesting[key] || !needsTranslation(c, to)) return;
			var wait = transWait[key];
			if (wait && wait > now) {
				if (nextAt === null || wait < nextAt) nextAt = wait;
				return;
			}
			if (batch.length < TRANSLATE_BATCH) batch.push(c.id);
		});
		if (!batch.length) {
			if (nextAt) setTrTimer(nextAt - now + 50);
			return;
		}
		if (trTimer) { clearTimeout(trTimer); trTimer = null; }
		batch.forEach(function (id) { transRequesting[transKey(id, to)] = true; });
		trBusy = true;
		fetch(API + "/api/translations", {
			method: "POST",
			headers: authHeaders({ "Content-Type": "application/json" }),
			body: JSON.stringify({ ids: batch, to: to })
		})
			.then(function (r) {
				if (!r.ok) throw new Error("http " + r.status);
				return r.json();
			})
			.then(function (d) {
				trBusy = false;
				var changed = false;
				var sawQueued = false;
				if (!d || !d.ok || !Array.isArray(d.results)) {
					batch.forEach(function (id) {
						var key = transKey(id, to);
						transRequesting[key] = false;
						transWait[key] = Date.now() + TRANSLATE_NET_RETRY_MS;
					});
					if (targetLang() === to) renderComments(false);
					return;
				}
				var byId = {};
				d.results.forEach(function (res) {
					if (res && res.id) byId[res.id] = res;
				});
				batch.forEach(function (id) {
					var key = transKey(id, to);
					transRequesting[key] = false;
					var res = byId[id];
					if (!res) {
						transWait[key] = Date.now() + TRANSLATE_NET_RETRY_MS;
						changed = true;
						return;
					}
					if (res.status === "done" && typeof res.text === "string" && res.text) {
						transDone[key] = { status: "done", text: res.text };
						delete transWait[key];
						changed = true;
					} else if (res.status === "same" || res.status === "missing") {
						transDone[key] = { status: res.status };
						delete transWait[key];
						changed = true;
					} else {
						var ra = Number(res.retryAfterMs);
						if (ra > 0) {
							transWait[key] = Date.now() + ra;
							changed = true;
						} else {
							sawQueued = true;
						}
					}
				});
				if (targetLang() !== to) {
					pumpTranslations();
					return;
				}
				if (sawQueued) {
					trHoldUntil = Date.now() + TRANSLATE_FOLLOWUP_MS;
					if (changed) renderComments(false);
					setTrTimer(TRANSLATE_FOLLOWUP_MS);
					return;
				}
				if (changed) renderComments(false);
				else pumpTranslations();
			})
			.catch(function () {
				trBusy = false;
				batch.forEach(function (id) {
					var key = transKey(id, to);
					transRequesting[key] = false;
					transWait[key] = Date.now() + TRANSLATE_NET_RETRY_MS;
				});
				if (targetLang() === to) renderComments(false);
			});
	}

	function postStats() {
		if (!apiEnabled() || !visitsEl) return;
		/* 记录本次访问，顺带返回全站计数；credentials 让浏览器回传 cookie，10 分钟去重才生效 */
		fetch(API + "/api/stats?path=" + encodeURIComponent(location.pathname), { method: "POST", credentials: "include" })
			.then(function (r) { return r.json(); })
			.then(function (d) {
				if (!d || !d.ok) return;
				visitsEl.textContent = d.total;
			})
			.catch(function () {});
	}

	if (ownerToggleEl) {
		ownerToggleEl.addEventListener("click", function () {
			if (!ownerPanelEl) return;
			var open = ownerPanelEl.hidden;
			ownerPanelEl.hidden = !open;
			ownerToggleEl.setAttribute("aria-expanded", open ? "true" : "false");
			if (open) {
				ownerMsg(null);
				if (!ownerActive && ownerTokenEl) ownerTokenEl.focus();
			}
		});
	}
	if (ownerLoginEl) ownerLoginEl.addEventListener("click", loginOwner);
	if (ownerTokenEl) {
		ownerTokenEl.addEventListener("keydown", function (e) {
			if (e.key === "Enter") {
				e.preventDefault();
				loginOwner();
			}
		});
	}
	if (ownerLogoutEl) {
		ownerLogoutEl.addEventListener("click", function () {
			saveOwnerToken("");
			ownerActive = false;
			ownerMsg(null);
			var pub = formEl ? formEl.querySelector('input[name="gb-visibility"][value="public"]') : null;
			if (pub) pub.checked = true;
			updateOwnerUI();
			loadComments(true);
		});
	}

	/* 译文 / 原文切换（事件委托：重排后卡片节点会重建） */
	if (listEl) {
		listEl.addEventListener("click", function (e) {
			var target = e.target && e.target.closest ? e.target.closest("[data-tr-toggle]") : null;
			if (!target) return;
			var id = target.getAttribute("data-tr-toggle");
			if (!id) return;
			if (originalIds[id]) delete originalIds[id];
			else originalIds[id] = true;
			renderComments(false);
		});
	}

	if (moreEl) {
		moreEl.addEventListener("click", function () {
			shownCount = Math.min(comments.length, shownCount + PAGE_SIZE);
			renderComments(false);
		});
	}

	if (formEl) {
		formEl.addEventListener("submit", function (e) {
			e.preventDefault();
			/* 本地环境发请求必被 CORS 拦截，直接提示而不是触发一串网络报错 */
			if (!apiEnabled()) {
				alert(t("gb.err_host", null, "留言功能只在正式站点和本地预览（127.0.0.1 / localhost）可用。"));
				return;
			}
			var name = (nameEl ? nameEl.value : "").trim().slice(0, 20);
			var text = (textEl ? textEl.value : "").trim().slice(0, 500);
			if (!text) return;
			var visibility = "public";
			if (ownerActive) {
				var checked = formEl.querySelector('input[name="gb-visibility"]:checked');
				if (checked) visibility = checked.value;
			}
			var btn = formEl.querySelector("button");
			if (btn) { btn.disabled = true; }
			if (btnLabelEl) { btnLabelEl.textContent = t("gb.posting", null, "发布中…"); }
			fetch(API + "/api/comments", {
				method: "POST",
				headers: authHeaders({ "Content-Type": "application/json" }),
				body: JSON.stringify({ name: name, text: text, visibility: visibility })
			})
				.then(function (r) { return r.json(); })
				.then(function (d) {
					if (d && d.ok) {
						if (textEl) textEl.value = "";
						shownCount = PAGE_SIZE;
						if (visibility === "hidden") {
							alert(t("gb.hidden_saved", null, "已保存为隐藏留言（仅本地管理工具可见）。"));
						}
						loadComments(true);
					} else {
						alert(d && d.error ? d.error : t("gb.post_fail", null, "留言失败，请稍后再试"));
					}
				})
				.catch(function () { alert(t("gb.post_net", null, "留言失败，请检查网络或稍后再试")); })
				.finally(function () {
					if (btn) { btn.disabled = false; }
					if (btnLabelEl) { btnLabelEl.textContent = t("gb.post", null, "发布"); }
					if (textEl) updateCount();
				});
		});
	}

	/* 字符计数：随输入实时更新 "n / 500"；顺带让输入框随内容长高 */
	function updateCount() {
		if (!textEl) return;
		if (countEl) {
			var n = textEl.value.length;
			countEl.textContent = n + " / " + MAX_LEN;
			countEl.style.opacity = n > MAX_LEN * 0.9 ? "1" : "0.5";
		}
		textEl.style.height = "auto";
		textEl.style.height = Math.min(textEl.scrollHeight, 260) + "px";
	}

	/* 空状态提示可点击：点击后聚焦输入框（帮助发现留言入口） */
	if (emptyEl) {
		emptyEl.addEventListener("click", function () {
			if (textEl) textEl.focus();
			if (formEl) formEl.scrollIntoView({ behavior: "smooth", block: "center" });
		});
	}

	if (textEl) {
		textEl.addEventListener("input", updateCount);
	}

	/* 昵称变化 → 头像预览实时跟着换；无昵称时显示匿名花朵 */
	if (nameEl) {
		nameEl.addEventListener("input", schedulePreview);
	}

	/* 切换界面语言：重绘留言（含标签译文）、状态文案与按钮，并按新目标语言请求译文 */
	function onLanguageChange() {
		updateOwnerUI();
		if (ownerMsgState) ownerMsg(ownerMsgState.key, ownerMsgState.vars);
		if (btnLabelEl) {
			var posting = btnEl && btnEl.disabled;
			btnLabelEl.textContent = t(posting ? "gb.posting" : "gb.post", null, posting ? "发布中…" : "发布");
		}
		renderComments(false);
	}
	if (i18n && i18n.onChange) i18n.onChange(onLanguageChange);

	updatePreview();
	updateCount();
	updateOwnerUI();

	/* 窗口尺寸变化后重排瀑布流（去抖；列数或宽度变了才需要重算） */
	var masonryTimer = null;
	window.addEventListener("resize", function () {
		if (masonryTimer) clearTimeout(masonryTimer);
		masonryTimer = setTimeout(layoutMasonry, 120);
	});
	/* 字体/图片就绪后高度可能微调，再排一次 */
	window.addEventListener("load", layoutMasonry);

	postStats();
	loadComments(true);
})();
