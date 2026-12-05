// NDU 3.0.4 "Support the creators": credit data, grouping, Files page panel and links, completion line, settings, safety fallbacks.
const { chromium } = require("playwright");
const assert = require("assert");
const fs = require("fs"), path = require("path");
const SCRIPT = path.join(__dirname, "../nexus-downloader-ultimate.user.js");
const OUT = path.join(__dirname, "../../work"); fs.mkdirSync(OUT, { recursive: true });
const source = fs.readFileSync(SCRIPT, "utf8");
const HOME = "https://www.nexusmods.com/games/skyrimspecialedition";
let failed = 0, passed = 0;
const check = async (n, f) => { try { await f(); passed++; console.log("ok   " + n); } catch (e) { failed++; console.log("FAIL " + n + "\n     " + String(e.stack || e.message).split("\n").slice(0, 4).join("\n     ")); } };

// Who uploaded which test mod. 104 is deliberately missing from the API answer (hidden/removed).
const UPLOADERS = { 101: { memberId: 501, name: "Alice" }, 102: { memberId: 501, name: "Alice" }, 103: { memberId: 777, name: "Bob <b>" } };
const AUTHORS = { 101: "Alice & Team", 102: "Alice", 103: "Bob" };
const FILES = [
  { key: { gameDomain: "skyrimspecialedition", modId: 101, fileId: 1 }, modName: "Alpha Mod", fileName: "alpha.7z", sizeBytes: 1000, sizePrecision: "exact" },
  { key: { gameDomain: "skyrimspecialedition", modId: 101, fileId: 2 }, modName: "Alpha Mod", fileName: "alpha-patch.7z", sizeBytes: 500, sizePrecision: "exact" },
  { key: { gameDomain: "skyrimspecialedition", modId: 102, fileId: 3 }, modName: "Beta Mod", fileName: "beta.7z", sizeBytes: 2000, sizePrecision: "exact" },
  { key: { gameDomain: "skyrimspecialedition", modId: 103, fileId: 4 }, modName: "Gamma Mod", fileName: "gamma.7z", sizeBytes: 3000, sizePrecision: "exact" },
  { key: { gameDomain: "skyrimspecialedition", modId: 104, fileId: 5 }, modName: "Delta Mod", fileName: "delta.7z", sizeBytes: 4000, sizePrecision: "exact" },
];

/** apiMode: "credits" (API serves uploader), "reject" (API refuses the credit fields), "none" (no API calls expected). */
async function openNdu(browser, { apiMode = "credits", store = new Map(), theme = "cyberpunk", seed = true } = {}) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  if (!store.has("ndu3:preferences")) store.set("ndu3:preferences", JSON.stringify({ schema: 3, settings: { worldChosen: true, theme, mode: "browser", failurePolicy: "skip" } }));
  await context.exposeBinding("__gm", async (_s, op, key, value) => { if (op === "get") return store.has(key) ? JSON.parse(store.get(key)) : value; if (op === "list") return [...store.keys()]; if (op === "set") store.set(key, JSON.stringify(value)); else store.delete(key); });
  await context.addInitScript(() => {
    window.GM = { getValue: (k, d) => window.__gm("get", k, d), setValue: (k, v) => window.__gm("set", k, v), deleteValue: k => window.__gm("del", k), listValues: () => window.__gm("list"), addValueChangeListener: () => 1, notification: () => {} };
    window.GM_info = { scriptHandler: "Tampermonkey", version: "5" }; window.GM_registerMenuCommand = () => 1; window.GM_notification = () => {};
    window.GM_download = () => ({ abort() {} }); window.GM_xmlhttpRequest = d => { setTimeout(() => d.onerror?.({}), 0); return { abort() {} }; };
  });
  const api = { requests: [] };
  await context.route("**/*", async route => {
    const req = route.request(), u = req.url();
    if (u === HOME) return route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Nexus</title><main>home</main>" });
    if (u.startsWith("https://api-router.nexusmods.com/graphql")) {
      const body = JSON.parse(req.postData() || "{}");
      if (!body.variables?.ids) return route.fulfill({ contentType: "application/json", body: '{"data":{"game":{"id":1704,"domainName":"skyrimspecialedition","name":"Skyrim Special Edition"}}}' });
      const asksCredits = /uploader\{memberId name\}/.test(body.query);
      api.requests.push({ asksCredits, ids: body.variables.ids.map(i => i.modId) });
      if (apiMode === "reject" && asksCredits)
        return route.fulfill({ contentType: "application/json", body: JSON.stringify({ errors: [{ message: 'Cannot query field "uploader" on type "Mod".' }] }) });
      const nodes = body.variables.ids.filter(i => UPLOADERS[i.modId]).map(i => ({ modId: i.modId, game: { domainName: i.gameDomain },
        ...(asksCredits ? { author: AUTHORS[i.modId], uploader: UPLOADERS[i.modId] } : {}),
        modRequirements: { nexusRequirements: { totalCount: 0, nodes: [] }, dlcRequirements: [] } }));
      return route.fulfill({ contentType: "application/json", body: JSON.stringify({ data: { legacyModsByDomain: { totalCount: nodes.length, nodes } } }) });
    }
    return route.abort();
  });
  const page = await context.newPage(); const errors = [];
  page.on("pageerror", e => errors.push(String(e.stack || e)));
  await page.goto(HOME);
  await page.addScriptTag({ content: source });
  await page.waitForFunction(() => globalThis.NDU3?.app?.ui, null, { timeout: 20000 });
  if (seed) await page.evaluate(files => {
    const ui = globalThis.NDU3.app.ui, s = ui.s;
    if (!s.foundation.collections.get("test")) { s.foundation.collections.create("test", "Support Test"); for (const f of files) s.foundation.collections.addFile("test", f); }
    s.activeCollectionId = "test"; ui.activeCollectionId = "test";
  }, FILES);
  return { context, page, errors, api, store };
}
const ui = (page, fn, arg) => page.evaluate(new Function("arg", `const ui = globalThis.NDU3.app.ui, q = s => ui.shadow.querySelector(s), qa = s => [...ui.shadow.querySelectorAll(s)]; return (${fn})(arg);`), arg);
async function openFiles(page) {
  await ui(page, () => { ui.open("files"); });
  await page.waitForFunction(() => { const sh = globalThis.NDU3.app.ui.shadow; return sh.querySelector("#filesSupport") && !/loading/.test(sh.querySelector(".files-req-summary")?.textContent || "loading") && /checked for/i.test(sh.querySelector(".files-req-summary")?.textContent || ""); }, null, { timeout: 15000 });
}

(async () => {
  const browser = await chromium.launch();
  const A = await openNdu(browser, { seed: false });
  const T = (fn, arg) => A.page.evaluate(new Function("arg", `const api = globalThis.NDU3.api; return (${fn})(arg);`), arg);

  // ---------- pure functions ----------
  await check("sanitizeModCredit keeps a valid uploader and drops a duplicate author label", async () => {
    const r = await T(() => [api.sanitizeModCredit({ memberId: 501, name: "  Alice  ", author: "Alice" }), api.sanitizeModCredit({ memberId: "501", name: "Alice", author: "Alice & Team" })]);
    assert.deepStrictEqual(r[0], { memberId: 501, name: "Alice" }); assert.deepStrictEqual(r[1], { memberId: 501, name: "Alice", author: "Alice & Team" });
  });
  await check("sanitizeModCredit rejects bad member IDs (0, negative, fraction, text, unsafe, missing)", async () => {
    const r = await T(() => [0, -3, 1.5, "abc", 2 ** 60, undefined, null, NaN, Infinity].map(id => api.sanitizeModCredit({ memberId: id, name: "x" })));
    assert(r.every(x => x === undefined || x === null), JSON.stringify(r));
  });
  await check("sanitizeModCredit strips control characters, caps lengths, names a nameless member", async () => {
    const r = await T(() => [api.sanitizeModCredit({ memberId: 9, name: "Ev\u0000il\nName" + "x".repeat(200), author: "a".repeat(500) }), api.sanitizeModCredit({ memberId: 9, name: "" })]);
    assert(!/[\u0000-\u001f]/.test(r[0].name) && r[0].name.length <= 64 && r[0].author.length <= 120, JSON.stringify(r[0]));
    assert.strictEqual(r[1].name, "Member 9");
  });
  await check("groupModCreators: groups by member ID (not name), counts each mod once, unknowns counted, most mods first", async () => {
    const r = await T(files => {
      const credits = { 101: { memberId: 501, name: "Alice" }, 102: { memberId: 501, name: "Alice (renamed)" }, 103: { memberId: 777, name: "Alice" } };
      return api.groupModCreators(files, f => credits[f.key.modId]);
    }, FILES);
    assert.strictEqual(r.totalMods, 4); assert.strictEqual(r.unknownMods, 1); assert.strictEqual(r.creators.length, 2);
    assert.strictEqual(r.creators[0].memberId, 501); assert.strictEqual(r.creators[0].mods.length, 2, "two files of mod 101 count as one mod");
    assert.strictEqual(r.creators[0].profileUrl, "https://www.nexusmods.com/users/501");
    assert.deepStrictEqual(r.creators[0].mods.map(m => m.url), ["https://www.nexusmods.com/skyrimspecialedition/mods/101", "https://www.nexusmods.com/skyrimspecialedition/mods/102"]);
    assert.strictEqual(r.creators[1].memberId, 777, "same display name, different member: kept apart");
  });
  await check("groupModCreators: empty and malformed input is safe", async () => {
    const r = await T(() => [api.groupModCreators([], () => null), api.groupModCreators(null, () => null), api.groupModCreators([{ key: { gameDomain: "BAD DOMAIN", modId: -1 } }], () => ({ memberId: 1 }))]);
    for (const x of r) assert.deepStrictEqual(x, { creators: [], unknownMods: 0, totalMods: 0 });
  });
  await check("groupModCreators: 2,500 files over 2,000 mods and 900 creators groups quickly", async () => {
    const ms = await T(() => {
      const files = Array.from({ length: 2500 }, (_, i) => ({ key: { gameDomain: "skyrimspecialedition", modId: 1 + (i % 2000), fileId: i + 1 }, modName: "M" + i }));
      const t = performance.now(); const g = api.groupModCreators(files, f => ({ memberId: 1 + (f.key.modId % 900), name: "C" + (f.key.modId % 900) }));
      if (g.creators.length !== 900 || g.totalMods !== 2000) throw new Error(JSON.stringify([g.creators.length, g.totalMods]));
      return performance.now() - t;
    });
    assert(ms < 200, ms + " ms");
  });
  await check("showsPremiumLine: hidden only after a run measured an uncapped (Premium) account", async () => {
    const r = await T(() => [null, undefined, {}, { accountCheck: "capped" }, { accountCheck: "slow" }, { accountCheck: "uncapped" }].map(m => api.showsPremiumLine(m)));
    assert.deepStrictEqual(r, [true, true, true, true, true, false]);
    assert.strictEqual(await T(() => api.NEXUS_PREMIUM_URL), "https://next.nexusmods.com/premium");
  });
  await check("requirementsFromApiNode: credit from uploader; none when absent; requirements unchanged", async () => {
    const r = await T(() => {
      const base = { modId: 5, game: { domainName: "skyrimspecialedition" }, modRequirements: { nexusRequirements: { totalCount: 1, nodes: [{ modId: 6, modName: "SKSE", url: "", externalRequirement: false }] }, dlcRequirements: [] } };
      return [api.requirementsFromApiNode({ ...base, author: "Team X", uploader: { memberId: 42, name: "Xan" } }), api.requirementsFromApiNode(base), api.requirementsFromApiNode({ ...base, uploader: { memberId: 0, name: "bad" } })];
    });
    assert.deepStrictEqual(r[0].credit, { memberId: 42, name: "Xan", author: "Team X" });
    assert.strictEqual(r[1].credit, undefined); assert.strictEqual(r[2].credit, undefined);
    assert.deepStrictEqual(r[0].entries, r[1].entries); assert.strictEqual(r[0].status, "ready");
  });
  await check("lookupModRequirements asks for credits in the same single request", async () => {
    A.api.requests.length = 0;
    const r = await T(async () => { api.resetCreditFields(); const m = await api.lookupModRequirements([{ gameDomain: "skyrimspecialedition", modId: 101 }, { gameDomain: "skyrimspecialedition", modId: 103 }]); return [...m].map(([k, v]) => [k, v.credit]); });
    assert.strictEqual(A.api.requests.length, 1); assert.strictEqual(A.api.requests[0].asksCredits, true);
    assert.deepStrictEqual(r, [["skyrimspecialedition:101", { memberId: 501, name: "Alice", author: "Alice & Team" }], ["skyrimspecialedition:103", { memberId: 777, name: "Bob <b>", author: "Bob" }]]);
  });
  await A.context.close();

  const R = await openNdu(browser, { apiMode: "reject", seed: false });
  await check("credit fields refused: one retry without them, requirements still answered, then never asked again", async () => {
    const r = await R.page.evaluate(async () => {
      const api = globalThis.NDU3.api; api.resetCreditFields();
      const first = await api.lookupModRequirements([{ gameDomain: "skyrimspecialedition", modId: 101 }]);
      const second = await api.lookupModRequirements([{ gameDomain: "skyrimspecialedition", modId: 103 }]);
      return { first: [...first.keys()], firstStatus: first.get("skyrimspecialedition:101")?.status, second: [...second.keys()], usable: api.creditFieldsUsable() };
    });
    assert.deepStrictEqual(r.first, ["skyrimspecialedition:101"]); assert.strictEqual(r.firstStatus, "none");
    assert.deepStrictEqual(r.second, ["skyrimspecialedition:103"]); assert.strictEqual(r.usable, false);
    assert.deepStrictEqual(R.api.requests.map(x => x.asksCredits), [true, false, false], "exactly one extra request, ever");
  });
  await R.context.close();

  const H = await openNdu(browser, { apiMode: "credits", seed: false });
  await check("HTTP 429 is not retried and does not switch the credit fields off", async () => {
    await H.context.unroute("**/*");
    let calls = 0;
    await H.context.route("https://api-router.nexusmods.com/graphql", r => { calls++; r.fulfill({ status: 429, body: "slow down" }); });
    const r = await H.page.evaluate(async () => { const api = globalThis.NDU3.api; api.resetCreditFields(); try { await api.lookupModRequirements([{ gameDomain: "skyrimspecialedition", modId: 101 }]); return "no error"; } catch (e) { return [e.status, api.creditFieldsUsable()]; } });
    assert.deepStrictEqual(r, [429, true]); assert.strictEqual(calls, 1);
  });
  await H.context.close();

  // ---------- Files page ----------
  const store = new Map();
  for (const theme of ["cyberpunk", "artdeco", "brutal", "solarpunk"]) {
    const B = await openNdu(browser, { theme, store: theme === "cyberpunk" ? store : new Map() });
    await openFiles(B.page);
    const closed = await ui(B.page, () => ({ summary: q("#filesSupport summary")?.textContent, open: q("#filesSupport").open, items: qa("#filesSupport li").length }));
    await check(`${theme}: panel starts closed, names 2 creators, builds no list while closed`, () => {
      assert.strictEqual(closed.summary, "♥ Support the 2 creators behind this collection"); assert.strictEqual(closed.open, false); assert.strictEqual(closed.items, 0);
    });
    await ui(B.page, () => { q("#filesSupport summary").click(); });
    await B.page.waitForFunction(() => globalThis.NDU3.app.ui.shadow.querySelectorAll("#filesSupport li").length > 0, null, { timeout: 5000 });
    const opened = await ui(B.page, () => ({ open: q("#filesSupport").open, rows: qa("#filesSupport li").map(li => ({ text: li.textContent, links: [...li.querySelectorAll("a")].map(a => [a.textContent, a.href, a.target, a.rel]) })), html: q("#filesSupport").innerHTML, hints: qa("#filesSupport .files-req-hint").map(p => p.textContent) }));
    await check(`${theme}: open panel lists Alice (2 mods) then Bob, links to member profiles and mod pages, names escaped`, () => {
      assert.strictEqual(opened.open, true); assert.strictEqual(opened.rows.length, 2);
      assert.deepStrictEqual(opened.rows[0].links[0], ["Alice ↗", "https://www.nexusmods.com/users/501", "_blank", "noopener noreferrer"]);
      assert(/2 mods: Alpha Mod, Beta Mod/.test(opened.rows[0].text), opened.rows[0].text);
      assert.deepStrictEqual(opened.rows[1].links[0].slice(0, 2), ["Bob <b> ↗", "https://www.nexusmods.com/users/777"]);
      assert(!/<b>/.test(opened.html.replace(/&lt;b&gt;/g, "")) || !opened.html.includes("Bob <b>"), "uploader name must be escaped");
      assert(opened.hints.some(h => /1 of 4 mods: creator not known yet/.test(h)), opened.hints.join(" | "));
      assert(opened.hints.some(h => /NDU never handles payments/.test(h)));
    });
    const nexus = await ui(B.page, () => qa("#filesSupport [data-support-nexus]").map(a => [a.href, a.target, a.rel, a.closest("p").textContent]));
    await check(`${theme}: open panel offers one Support Nexus Mods (Premium) link before the creators, new tab, no referrer`, () => {
      assert.strictEqual(nexus.length, 1); assert.deepStrictEqual(nexus[0].slice(0, 3), ["https://next.nexusmods.com/premium", "_blank", "noopener noreferrer"]);
      assert(/Donation Points/.test(nexus[0][3]) && /speed cap/.test(nexus[0][3]), nexus[0][3]);
    });
    const links = await ui(B.page, () => qa("[data-files-support]").map(a => [a.dataset.filesSupport, a.href, a.target, a.getAttribute("rel"), a.title]));
    await check(`${theme}: every file row has a Support link to its own mod page (new tab, no referrer), naming the uploader when known`, () => {
      assert.strictEqual(links.length, 5, JSON.stringify(links));
      for (const [key, href, target, rel] of links) { const modId = key.split(":")[1]; assert.strictEqual(href, `https://www.nexusmods.com/skyrimspecialedition/mods/${modId}`); assert.strictEqual(target, "_blank"); assert.strictEqual(rel, "noopener noreferrer"); }
      assert(links.find(l => l[1].endsWith("/101"))[4].includes("by Alice")); assert(!links.find(l => l[1].endsWith("/104"))[4].includes(" by "));
    });
    // A requirements redraw must keep the panel open.
    await ui(B.page, () => { ui.renderFiles(); });
    const still = await ui(B.page, () => [q("#filesSupport").open, qa("#filesSupport li").length]);
    await check(`${theme}: panel stays open across redraws; closing it drops the list`, async () => {
      assert.deepStrictEqual(still, [true, 2]);
      await ui(B.page, () => { q("#filesSupport summary").click(); });
      await B.page.waitForTimeout(100);
      await ui(B.page, () => { ui.renderFiles(); });
      assert.deepStrictEqual(await ui(B.page, () => [q("#filesSupport").open, qa("#filesSupport li").length]), [false, 0]);
    });
    await ui(B.page, () => { q("#filesSupport summary").click(); });
    await B.page.waitForTimeout(150);
    await B.page.screenshot({ path: path.join(OUT, `support_files_${theme}.png`) });
    const overflow = await ui(B.page, () => { const r = q("#filesSupport").getBoundingClientRect(), c = q("#content").getBoundingClientRect(); return [r.left >= c.left - 1, r.right <= c.right + 1, r.height]; });
    await check(`${theme}: panel fits inside the content area; no page errors`, () => { assert(overflow[0] && overflow[1], JSON.stringify(overflow)); assert.deepStrictEqual(B.errors, []); });
    if (theme === "cyberpunk") for (let i = 0; i < 50 && !store.has("ndu3:requirements-v3"); i++) await B.page.waitForTimeout(100);
    await B.context.close();
  }

  // ---------- cache: a reload shows creators with no new API request ----------
  const C = await openNdu(browser, { store, seed: true });
  await openFiles(C.page);
  const cached = await ui(C.page, () => q("#filesSupport summary").textContent);
  await check("credits are cached with requirements: after reload, panel names 2 creators and NDU asks only about the mod Nexus did not return", () => {
    assert.strictEqual(cached, "♥ Support the 2 creators behind this collection");
    // Only the mod Nexus did not return is asked about again (unavailable answers are never cached, as before).
    assert.deepStrictEqual(C.api.requests.map(r => r.ids), [[104]], JSON.stringify(C.api.requests));
    const rec = JSON.parse(store.get("ndu3:requirements-v3")).records.find(r => r.key === "skyrimspecialedition:101");
    assert.deepStrictEqual(rec.credit, { memberId: 501, name: "Alice", author: "Alice & Team" });
  });
  await check("a tampered cache entry is cleaned on read (bad member ID dropped, name stripped)", async () => {
    const recs = JSON.parse(store.get("ndu3:requirements-v3"));
    for (const r of recs.records) if (r.key === "skyrimspecialedition:103") r.credit = { memberId: -5, name: "<img src=x onerror=alert(1)>" };
    store.set("ndu3:requirements-v3", JSON.stringify(recs));
    const D = await openNdu(browser, { store, seed: true });
    await openFiles(D.page);
    const t = await ui(D.page, () => q("#filesSupport summary").textContent);
    assert.strictEqual(t, "♥ Support the 1 creator behind this collection"); assert.deepStrictEqual(D.errors, []);
    await D.context.close();
  });
  await C.context.close();

  // ---------- credits refused: Files page still works ----------
  const E = await openNdu(browser, { apiMode: "reject", store: new Map() });
  await openFiles(E.page);
  const rej = await ui(E.page, () => ({ summary: q("#filesSupport summary").textContent, req: q(".files-req-summary").textContent, support: qa("[data-files-support]").length }));
  await check("credit fields refused on the Files page: requirements checked, panel shows no count, Support links still there", () => {
    assert.strictEqual(rej.summary, "♥ Support the creators behind this collection");
    assert(/checked for 3 of 4 mods/i.test(rej.req), rej.req); assert.strictEqual(rej.support, 5);
    assert.deepStrictEqual(E.api.requests.map(r => r.asksCredits), [true, false]); assert.deepStrictEqual(E.errors, []);
  });
  await E.context.close();

  // ---------- completion line, mute, settings ----------
  const F = await openNdu(browser, { store: new Map() });
  const show = r => ui(F.page, r => { ui.showCompletionNotice(r); return { hidden: q("#nduCompletionSupport").hidden, text: q("#nduCompletionSupportText").textContent, visible: getComputedStyle(q("#nduCompletionSupport")).display !== "none" }; }, r);
  const base = { title: "Run Complete", detail: "5 files completed in 2 min." };
  await check("completion line: shown after a complete run with creators; hidden for partial runs and when no creator is known", async () => {
    const a = await show({ ...base, kind: "complete", creators: 3 });
    assert.strictEqual(a.hidden, false); assert(a.visible); assert.strictEqual(a.text, "♥ These mods come from 3 creators. Endorsing their mods helps them.");
    assert.strictEqual((await show({ ...base, kind: "complete", creators: 1 })).text, "♥ These mods come from 1 creator. Endorsing their mods helps them.");
    assert.strictEqual((await show({ ...base, kind: "partial", creators: 3 })).hidden, true);
    assert.strictEqual((await show({ ...base, kind: "complete", creators: 0 })).hidden, true);
    assert.strictEqual((await show({ ...base, kind: "complete" })).hidden, true);
  });
  await show({ ...base, kind: "complete", creators: 3 });
  await F.page.screenshot({ path: path.join(OUT, "support_notice.png") });
  await check("“Don't show again” hides the line, saves the setting, and later notices stay quiet", async () => {
    await ui(F.page, () => q("#nduSupportMute").click());
    await F.page.waitForTimeout(300);
    const r = await ui(F.page, () => [q("#nduCompletionSupport").hidden, ui.s.settings.supportReminder, q("#nduSaveNotice").textContent]);
    assert.deepStrictEqual(r.slice(0, 2), [true, false]); assert(/turned off/.test(r[2]));
    assert.strictEqual(JSON.parse(F.store.get("ndu3:preferences")).settings.supportReminder, false);
    assert.strictEqual((await show({ ...base, kind: "complete", creators: 3 })).hidden, true);
  });
  await check("Settings has a checkbox that turns the reminder back on and saves it", async () => {
    await ui(F.page, () => ui.open("settings"));
    const before = await ui(F.page, () => q("#supportReminder")?.checked);
    await ui(F.page, () => q("#supportReminder").click());
    await F.page.waitForTimeout(300);
    assert.strictEqual(before, false); assert.strictEqual(await ui(F.page, () => ui.s.settings.supportReminder), true);
    assert.strictEqual(JSON.parse(F.store.get("ndu3:preferences")).settings.supportReminder, true);
    assert.strictEqual((await show({ ...base, kind: "complete", creators: 2 })).hidden, false);
  });
  await check("“See creators” opens the Files page with the creators panel open", async () => {
    await ui(F.page, () => { ui.close(); ui.showCompletionNotice({ title: "Run Complete", detail: "x", kind: "complete", creators: 2 }); q("#nduSupportShow").click(); });
    await openFiles(F.page);
    await F.page.waitForFunction(() => globalThis.NDU3.app.ui.shadow.querySelectorAll("#filesSupport li").length === 2, null, { timeout: 5000 });
    assert.deepStrictEqual(await ui(F.page, () => [ui.activeTab, q("#filesSupport").open, q("#nduCompletionNotice").hidden]), ["files", true, true]);
    assert.deepStrictEqual(F.errors, []);
  });
  await F.context.close();

  // ---------- Premium line hidden for an uncapped account ----------
  const P = await openNdu(browser, { store: new Map([["ndu3:measured-speed", JSON.stringify({ schema: 1, speedBps: 9000000, at: Date.now(), accountCheck: "uncapped", source: "speed-check", samples: 0 })]]) });
  await openFiles(P.page);
  await ui(P.page, () => q("#filesSupport summary").click());
  await P.page.waitForFunction(() => globalThis.NDU3.app.ui.shadow.querySelectorAll("#filesSupport li").length > 0, null, { timeout: 5000 });
  const pFiles = await ui(P.page, () => qa("[data-support-nexus]").length);
  await ui(P.page, () => ui.open("settings"));
  const pSettings = await ui(P.page, () => qa("[data-support-nexus]").length);
  await check("after a run measured an uncapped (Premium) account, no Premium link on the Files page or in Settings", () => { assert.deepStrictEqual([pFiles, pSettings], [0, 0]); assert.deepStrictEqual(P.errors, []); });
  await P.context.close();
  const Q = await openNdu(browser, { store: new Map(), seed: false });
  await ui(Q.page, () => ui.open("settings"));
  await check("Settings shows the Premium link when no fast run has been measured", async () => { assert.deepStrictEqual(await ui(Q.page, () => qa("[data-support-nexus]").map(a => a.href)), ["https://next.nexusmods.com/premium"]); });
  await Q.page.screenshot({ path: path.join(OUT, "support_settings.png") });
  await Q.context.close();

  // ---------- settings migration ----------
  for (const [label, saved, want] of [["missing", undefined, true], ["junk", "yes", true], ["false kept", false, true === false]]) {
    const st = new Map([["ndu3:preferences", JSON.stringify({ schema: 3, settings: { worldChosen: true, theme: "cyberpunk", ...(saved === undefined ? {} : { supportReminder: saved }) } })]]);
    const G = await openNdu(browser, { store: st, seed: false });
    const v = await ui(G.page, () => ui.s.settings.supportReminder);
    await check(`setting on upgrade (${label}) -> ${want}`, () => assert.strictEqual(v, want));
    await G.context.close();
  }

  await check("script size and version", () => {
    const b = Buffer.byteLength(source); assert(b < 1_200_000, String(b));
    assert(/@version\s+3\.0\.4\b/.test(source)); console.log("     size: " + b.toLocaleString() + " bytes");
  });
  await browser.close();
  console.log(`support (browser): ${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
