/* 检查用的运行环境：本地静态服务 + headless Chrome + 一个 CDP 页面封装。
 * 页面封装里顺手把 cele-api 的请求 mock 掉（留言 / 访问量），这样离线也能跑。 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { startServer } from "./server.mjs";
import { launchChrome } from "./chrome.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, "../..");
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const FIXTURES = path.resolve(here, "../fixtures");

async function loadFixtures() {
	const [comments, empty] = await Promise.all([
		readFile(path.join(FIXTURES, "mock-comments.json"), "utf8"),
		readFile(path.join(FIXTURES, "empty-comments.json"), "utf8")
	]);
	return { comments, empty };
}

export async function start(options = {}) {
	const server = await startServer(options.root || repoRoot);
	const chrome = await launchChrome();
	const fixtures = await loadFixtures();
	let closed = false;

	async function openPage({ width = 1280, height = 900 } = {}) {
		const target = await (
			await fetch(`http://127.0.0.1:${chrome.port}/json/new?${encodeURIComponent("about:blank")}`, { method: "PUT" })
		).json();
		const ws = new WebSocket(target.webSocketDebuggerUrl);
		await new Promise((resolve, reject) => {
			ws.onopen = resolve;
			ws.onerror = reject;
		});

		let seq = 0;
		const pending = new Map();
		const errors = [];
		const paused = [];

		/* 留言与翻译的 mock 状态（每个页面独立）。
		 * translations.mode:
		 *   done       —— 每个 id 立即给出译文（默认）
		 *   pending    —— 全部 pending，retryAfterMs=translations.retryMs（测自动重试）
		 *   queue-once —— 第一次只完成前 3 条，其余 pending(0)（测连续跟进）
		 *   error      —— HTTP 500（测失败降级与稍后重试） */
		const commentsData = JSON.parse(fixtures.comments);
		const translations = {
			mode: "done",
			retryMs: 300,
			calls: [],
			queueUsed: false,
			reset() {
				this.mode = "done";
				this.retryMs = 300;
				this.calls.length = 0;
				this.queueUsed = false;
			}
		};

		function detectLang(text) {
			const s = text == null ? "" : String(text);
			const cjk = (s.match(/[\u3400-\u9fff]/g) || []).length;
			const latin = (s.match(/[A-Za-z]/g) || []).length;
			if (!cjk && !latin) return "und";
			return cjk * 3 >= latin ? "zh" : "en";
		}

		function translationFor(id, to) {
			const c = commentsData.comments.find((x) => x.id === id);
			if (!c) return { id, status: "missing" };
			const lang = c.lang || detectLang(c.text);
			if (lang === to) return { id, status: "same", lang };
			if (lang === "und") return { id, status: "same", lang };
			return { id, status: "done", lang: to, text: "[" + to.toUpperCase() + " translation] " + c.text };
		}

		function fulfillTranslation(p) {
			let body = {};
			try { body = JSON.parse(p.request.postData || "{}"); } catch (e) {}
			const ids = Array.isArray(body.ids) ? body.ids : [];
			const to = body.to;
			translations.calls.push({ ids: ids.slice(), to });
			let code = 200;
			let payload;
			if (translations.mode === "error") {
				code = 500;
				payload = { ok: false, error: "mock failure" };
			} else {
				let results;
				if (translations.mode === "pending") {
					results = ids.map((id) => ({ id, status: "pending", retryAfterMs: translations.retryMs }));
				} else if (translations.mode === "queue-once" && !translations.queueUsed) {
					translations.queueUsed = true;
					results = ids.map((id, i) =>
						i < 3 ? translationFor(id, to) : { id, status: "pending", retryAfterMs: 0 }
					);
				} else {
					results = ids.map((id) => translationFor(id, to));
				}
				payload = { ok: true, to, results };
			}
			const origin = p.request.headers.Origin || p.request.headers.origin || "*";
			const headers = [
				{ name: "Content-Type", value: "application/json; charset=utf-8" },
				{ name: "Access-Control-Allow-Origin", value: origin },
				{ name: "Access-Control-Allow-Credentials", value: "true" },
				{ name: "Access-Control-Allow-Methods", value: "GET, POST, OPTIONS" },
				{ name: "Access-Control-Allow-Headers", value: "Content-Type, Authorization" },
				{ name: "Vary", value: "Origin" }
			];
			send("Fetch.fulfillRequest", {
				requestId: p.requestId,
				responseCode: code,
				responseHeaders: headers,
				body: Buffer.from(JSON.stringify(payload), "utf8").toString("base64")
			}).catch(() => {});
		}

		ws.onmessage = (ev) => {
			const msg = JSON.parse(ev.data);
			if (msg.id && pending.has(msg.id)) {
				const { resolve, reject } = pending.get(msg.id);
				pending.delete(msg.id);
				msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
				return;
			}
			if (msg.method === "Fetch.requestPaused") paused.push(msg.params);
			if (msg.method === "Runtime.exceptionThrown") {
				const d = msg.params.exceptionDetails;
				errors.push("exception: " + (d.exception?.description || d.text));
			}
			if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") {
				errors.push("log: " + msg.params.entry.text + " " + (msg.params.entry.url || ""));
			}
		};

		const send = (method, params = {}) =>
			new Promise((resolve, reject) => {
				const id = ++seq;
				pending.set(id, { resolve, reject });
				ws.send(JSON.stringify({ id, method, params }));
			});

		/* 把 API 请求排空（mock 留言、翻译与访问量），其它请求继续。
		 * stats 用的是 credentials:include，所以 Access-Control-Allow-Origin 必须回显 Origin。 */
		const pump = setInterval(() => {
			while (paused.length) {
				const p = paused.shift();
				const isComments = p.request.url.includes("/api/comments");
				const isTranslations = p.request.url.includes("/api/translations");
				if (isTranslations && p.request.method !== "OPTIONS") {
					fulfillTranslation(p);
					continue;
				}
				const origin = p.request.headers.Origin || p.request.headers.origin || "*";
				const headers = [
					{ name: "Content-Type", value: "application/json; charset=utf-8" },
					{ name: "Access-Control-Allow-Origin", value: origin },
					{ name: "Access-Control-Allow-Credentials", value: "true" },
					{ name: "Access-Control-Allow-Methods", value: "GET, POST, OPTIONS" },
					{ name: "Access-Control-Allow-Headers", value: "Content-Type, Authorization" },
					{ name: "Vary", value: "Origin" }
				];
				if (p.request.method === "OPTIONS") {
					send("Fetch.fulfillRequest", {
						requestId: p.requestId,
						responseCode: 204,
						responseHeaders: headers,
						body: ""
					}).catch(() => {});
					continue;
				}
				const body = isComments ? JSON.stringify(commentsData) : JSON.stringify({ ok: true, total: 1234 });
				send("Fetch.fulfillRequest", {
					requestId: p.requestId,
					responseCode: 200,
					responseHeaders: headers,
					body: Buffer.from(body, "utf8").toString("base64")
				}).catch(() => {});
			}
		}, 10);

		const evaluate = async (expression) => {
			const r = await send("Runtime.evaluate", {
				expression: `(async () => { ${expression} })()`,
				awaitPromise: true,
				returnByValue: true
			});
			if (r.exceptionDetails) {
				const d = r.exceptionDetails;
				throw new Error((d.exception?.description || d.text) + " :: " + expression.slice(0, 260));
			}
			return r.result.value;
		};

		await send("Page.enable");
		await send("Runtime.enable");
		await send("Log.enable");
		await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 520 });
		await send("Fetch.enable", {
			patterns: [
				{ urlPattern: "*cele-api.pages.dev/api/comments*", requestStage: "Request" },
				{ urlPattern: "*cele-api.pages.dev/api/translations*", requestStage: "Request" },
				{ urlPattern: "*cele-api.pages.dev/api/stats*", requestStage: "Request" }
			]
		});
		/* 自检只校验站点自己的主题逻辑，不该跟着跑测试那台机器的系统配色变：
		 * 统一模拟浅色系统偏好（theme=system 的用例会在 theme.mjs 里再显式改深/改浅）。 */
		await send("Emulation.setEmulatedMedia", {
			features: [{ name: "prefers-color-scheme", value: "light" }]
		});

		const page = {
			send,
			evaluate,
			errors,
			translations,
			/* 替换 mock 留言数据（例如加入英文原文测试英译中） */
			setComments(list) {
				commentsData.comments = list;
			},
			/* 进页面 → 写 localStorage → 重载，保证主题在首次绘制时就正确 */
			async load(pathname, storage = {}) {
				await send("Page.navigate", { url: server.url + pathname });
				await wait(700);
				await evaluate(`
					localStorage.clear();
					${Object.entries({ lang: "zh", ...storage })
						.map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`)
						.join("\n")}
					localStorage.setItem("vis", "1");
					return 1;
				`);
				/* 首次导航时页面可能还沿用上一个页面留下的语言，重新装载前清掉翻译 mock 记录 */
				translations.calls.length = 0;
				translations.queueUsed = false;
				await send("Page.reload", { ignoreCache: true });
				await wait(900);
			},
			async setViewport(width, height = 900) {
				await send("Emulation.setDeviceMetricsOverride", {
					width,
					height,
					deviceScaleFactor: 1,
					mobile: width < 520
				});
				await evaluate("window.dispatchEvent(new Event('resize')); return 1;");
				await wait(450);
			},
			async close() {
				clearInterval(pump);
				try {
					ws.close();
				} catch (e) {}
				await fetch(`http://127.0.0.1:${chrome.port}/json/close/${target.id}`).catch(() => {});
			}
		};
		return page;
	}

	return {
		SITE: server.url,
		openPage,
		mockComments: fixtures.comments,
		async close() {
			if (closed) return;
			closed = true;
			chrome.kill();
			await server.close();
		}
	};
}
