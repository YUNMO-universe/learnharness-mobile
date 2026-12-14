/* LearnHarness Mobile — plugin runtime.
 *
 * Two kinds of plugin exist on the phone:
 *   1. mobile manifests (this app's format) — declarative prompt packs and
 *      feature switches the WebView client can actually honour;
 *   2. desktop plugins from learnharness.ai/community-plugins.json — real
 *      Node/Electron plugins whose main.js + backend.cjs need the desktop
 *      plugin host. They are browsable and searchable here, never faked.
 */
(function () {
  "use strict";

  const q = (s, r) => (r || document).querySelector(s);
  const qa = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const FEED_URL = "https://learnharness.ai/community-plugins.json";
  const SEED = window.LH_COMMUNITY_SEED || { plugins: [], fetchedAt: null };
  const FEED_TTL = 10 * 60 * 1000;

  /* ------------------------------------------------------------------ *
   * built-in mobile plugins
   * ------------------------------------------------------------------ */
  const BUILTIN = [
    {
      id: "socratic-mode",
      name: "苏格拉底模式",
      glyph: "问",
      version: "1.0.0",
      author: "LearnHarness Mobile",
      kind: "prompt",
      tags: ["教学方式"],
      description: "每一步都先让你自己推。模型不再替你走完那段推理，而是在你会卡住的地方停下来提问。",
      effects: ["教学阶段先反问，等你尝试后再给结论", "你卡住时收窄问题，而不是降低难度"],
      capabilities: {
        prompt: [{
          phase: "teach",
          text: "For every step the learner could plausibly derive himself, pose one concrete question and wait for his attempt before revealing the step. Do not answer your own question. If he stalls, narrow the question instead of giving the conclusion."
        }]
      }
    },
    {
      id: "exam-drill",
      name: "应试训练",
      glyph: "考",
      version: "1.0.0",
      author: "LearnHarness Mobile",
      kind: "prompt",
      tags: ["练习"],
      description: "把练习变成卷面题：给出分值、限时和评分点，按点判分，告诉你分丢在哪一步。",
      effects: ["练习题带分值、限时与评分点", "按评分点判分并指出失分位置"],
      capabilities: {
        prompt: [{
          phase: "practice",
          text: "Frame every practice problem as an exam item: state the marks, a time budget and the scoring points. After the learner submits, grade against those points and name exactly where marks were lost."
        }]
      }
    },
    {
      id: "bilingual-terms",
      name: "双语术语",
      glyph: "双",
      version: "1.0.0",
      author: "LearnHarness Mobile",
      kind: "prompt",
      tags: ["语言", "术语"],
      description: "每个术语第一次出现时附上英文原词，之后只用中文，避免读英文资料时对不上号。",
      effects: ["术语首次出现时括注英文", "同一术语在全课保持一致"],
      capabilities: {
        prompt: [{
          phase: "all",
          text: "When a technical term appears for the first time, put the English term in parentheses right after the Chinese; afterwards use the Chinese term only. Keep the glossary consistent for the whole session."
        }]
      }
    },
    {
      id: "rigor-proof",
      name: "严谨证明",
      glyph: "证",
      version: "1.0.0",
      author: "LearnHarness Mobile",
      kind: "prompt",
      tags: ["数学", "证明"],
      description: "每一步都标出依据：定义、定理还是代数变形。未证明的断言必须写成假设，不许含糊过去。",
      effects: ["推理链每步标注依据", "未证明的断言显式标为假设"],
      capabilities: {
        prompt: [{
          phase: "teach",
          text: "In every derivation, mark the warrant for each step: definition, theorem, algebraic manipulation, or assumption. Never present an unproved claim as established; label assumptions explicitly."
        }]
      }
    },
    {
      id: "intuition-first",
      name: "直觉先行",
      glyph: "直",
      version: "1.0.0",
      author: "LearnHarness Mobile",
      kind: "prompt",
      tags: ["教学方式"],
      description: "先给一个图像、物理画面或能动手的小例子，再上形式定义。概念不空降。",
      effects: ["每个新概念先给可感知的图景", "定义与符号放在图景之后"],
      capabilities: {
        prompt: [{
          phase: "teach",
          text: "Before any formalism for a new concept, give one concrete image, physical picture or tiny worked example. Only then state the definition. Never reverse this order."
        }]
      }
    },
    {
      id: "terse-mode",
      name: "极简模式",
      glyph: "简",
      version: "1.0.0",
      author: "LearnHarness Mobile",
      kind: "prompt",
      tags: ["教学方式"],
      description: "把每条回复压到 120 字以内。去掉总结、复述和鼓励，只留下一步。",
      effects: ["回复压到 120 字以内", "删除总结句与客套话"],
      capabilities: {
        prompt: [{
          phase: "all",
          text: "Keep every message under 120 words unless the learner asks for more. No summaries, no restating the question, no closing encouragement."
        }]
      }
    },
    {
      id: "flashcards",
      name: "闪卡复习",
      glyph: "卡",
      version: "1.0.0",
      author: "LearnHarness Mobile",
      kind: "feature",
      feature: "review",
      tags: ["复习", "记忆"],
      description: "把知识图谱里的概念变成抽认卡，用 SM-2 间隔重复安排复习。装完在「图谱」右上角出现入口。",
      effects: ["从已建立的概念生成抽认卡", "按遗忘曲线安排下次复习"],
      capabilities: {
        features: ["flashcards"],
        prompt: [{
          phase: "all",
          text: "When you emit an lh-graph block, write each concept summary as one self-contained proposition that works as the back of a flashcard."
        }]
      }
    },
    {
      id: "mistake-book",
      name: "错题本",
      glyph: "错",
      version: "1.0.0",
      author: "LearnHarness Mobile",
      kind: "feature",
      feature: "mistakes",
      tags: ["复习", "练习"],
      description: "自动收好每一次答错的检查题：你选了什么、错在哪个模型。可以按概念直接重出一题变式。",
      effects: ["收集答错的检查题与错误模型", "按概念重出一道变式题"],
      capabilities: {
        features: ["mistakes"],
        prompt: [{
          phase: "practice",
          text: "When the learner misses a check, name the mistaken model in one clause and give the smallest repair, so the error can be revisited later."
        }]
      }
    }
  ];

  /* ------------------------------------------------------------------ *
   * factory
   * ------------------------------------------------------------------ */
  window.LHPlugins = function (api) {
    const State = api.State;
    const ui = { q: "", filter: "all", gh: null, ghLoading: false, ghQ: "", feedErr: null, feedLoading: false };
    const readmeCache = {};
    let ghTimer = null;
    let reviewIdx = 0, flipped = false;

    function ensure() {
      if (!State.plugins || typeof State.plugins !== "object") State.plugins = {};
      const p = State.plugins;
      if (!p.installed || typeof p.installed !== "object") p.installed = {};
      if (!Array.isArray(p.favorites)) p.favorites = [];
      if (!p.cache || typeof p.cache !== "object") p.cache = {};
      if (!p.drafts || typeof p.drafts !== "object") p.drafts = {};
      if (!p.data || typeof p.data !== "object") p.data = {};
      if (!State.review || typeof State.review !== "object") State.review = { cards: {} };
      if (!State.review.cards) State.review.cards = {};
    }

    /* ---------------- manifests / entries ---------------- */

    function communityList() {
      ensure();
      const live = State.plugins.cache.feed;
      const raw = (live && Array.isArray(live.plugins) && live.plugins.length) ? live.plugins : SEED.plugins;
      return raw.map(p => ({
        id: p.id,
        name: p.name,
        author: p.author || "unknown",
        description: p.description || "",
        repository: p.repository,
        version: (p.version || (p.releases && p.releases[0] && p.releases[0].version) || ""),
        minAppVersion: p.minAppVersion || (p.releases && p.releases[0] && p.releases[0].minAppVersion) || "",
        downloadCount: p.downloadCount || 0
      }));
    }

    function entryFromBuiltin(b) {
      const inst = State.plugins.installed[b.id];
      return {
        id: b.id, name: b.name, author: b.author, description: b.description,
        version: b.version, glyph: b.glyph, kind: b.kind, tags: b.tags || [],
        source: "builtin", feature: b.feature || null, manifest: b,
        installed: !!inst, enabled: !!(inst && inst.enabled), fav: fav(b.id)
      };
    }

    function entryFromCommunity(c) {
      const inst = State.plugins.installed[c.id];
      return {
        id: c.id, name: c.name, author: c.author, description: c.description,
        version: c.version, glyph: (c.name || "?").trim().charAt(0).toUpperCase(),
        kind: "desktop", tags: [], source: "community",
        repo: c.repository, downloads: c.downloadCount, minAppVersion: c.minAppVersion,
        installed: !!inst, enabled: !!(inst && inst.enabled), fav: fav(c.id)
      };
    }

    function entryFromGithub(r) {
      const full = r.full_name || "";
      return {
        id: "gh:" + full,
        name: r.name || full,
        author: (r.owner && r.owner.login) || "",
        description: r.description || "（仓库没有写描述）",
        version: "", glyph: "G", kind: "unknown", tags: (r.topics || []).slice(0, 2),
        source: "github", repo: full, stars: r.stargazers_count || 0, fav: fav("gh:" + full),
        installed: false, enabled: false
      };
    }

    function entryFromCreated(id) {
      const inst = State.plugins.installed[id];
      const draft = State.plugins.drafts[id];
      const instRec = inst && inst.source === "created" ? inst : null;
      const m = instRec || draft;
      if (!m) return null;
      const caps = m.capabilities || {};
      const feats = Array.isArray(caps.features) ? caps.features : [];
      return {
        id, name: m.name || id, author: m.author || "我", description: m.description || "",
        version: m.version || "0.0.0", glyph: m.glyph || "✦", kind: m.kind || "prompt",
        feature: m.feature || feats[0] || null,
        tags: m.tags || [], source: "created", manifest: m,
        installed: !!instRec, enabled: !!(instRec && instRec.enabled), fav: fav(id)
      };
    }

    function creatorEntries() {
      ensure();
      const ids = [];
      Object.keys(State.plugins.drafts).forEach(id => ids.push(id));
      Object.keys(State.plugins.installed).forEach(id => {
        if (State.plugins.installed[id] && State.plugins.installed[id].source === "created" && ids.indexOf(id) < 0) ids.push(id);
      });
      return ids.map(entryFromCreated).filter(Boolean);
    }

    function fav(id) { return State.plugins.favorites.indexOf(id) >= 0; }

    function allEntries() {
      ensure();
      const list = creatorEntries().concat(BUILTIN.map(entryFromBuiltin)).concat(communityList().map(entryFromCommunity));
      if (ui.gh && ui.gh.items) {
        const known = new Set(communityList().map(c => (c.repository || "").toLowerCase()));
        ui.gh.items.forEach(r => {
          if (!known.has((r.full_name || "").toLowerCase())) list.push(entryFromGithub(r));
        });
      }
      return list;
    }

    function lookup(id) {
      return allEntries().find(e => e.id === id) || null;
    }

    function matches(e, text) {
      if (!text) return true;
      const hay = [e.name, e.author, e.description, (e.tags || []).join(" "), e.repo || "", e.id].join(" ").toLowerCase();
      return text.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.indexOf(w) >= 0);
    }

    function visibleEntries() {
      let list = allEntries().filter(e => matches(e, ui.q.trim()));
      if (ui.filter === "installed") list = list.filter(e => e.installed);
      else if (ui.filter === "mobile") list = list.filter(e => e.source === "builtin" || (e.installed && e.source !== "community"));
      else if (ui.filter === "created") list = list.filter(e => e.source === "created");
      else if (ui.filter === "community") list = list.filter(e => e.source === "community" || e.source === "github");
      else if (ui.filter === "fav") list = list.filter(e => e.fav);
      return list;
    }

    /* ---------------- prompt contribution ---------------- */

    function promptBlock(phase) {
      ensure();
      const rules = [];
      Object.keys(State.plugins.installed).forEach(id => {
        const p = State.plugins.installed[id];
        if (!p || !p.enabled) return;
        const caps = p.capabilities || {};
        (caps.prompt || []).forEach(r => {
          if (!r || !r.text) return;
          if (!r.phase || r.phase === "all" || r.phase === phase) rules.push(r.text.trim());
        });
      });
      if (!rules.length) return "";
      return "\n\n# Installed teaching extensions (learner-installed; follow strictly)\n\n" +
        rules.map((r, i) => (i + 1) + ". " + r).join("\n");
    }

    function installedCount() {
      ensure();
      return Object.keys(State.plugins.installed).filter(id => State.plugins.installed[id].enabled).length;
    }

    function featureOn(name) {
      ensure();
      return Object.keys(State.plugins.installed).some(id => {
        const p = State.plugins.installed[id];
        if (!p || !p.enabled) return false;
        const f = (p.capabilities && p.capabilities.features) || [];
        return f.indexOf(name) >= 0;
      });
    }

    /* ---------------- store page ---------------- */

    function renderStore() {
      ensure();
      ui.q = "";
      api.main.scrollTop = 0;
      api.setHeader("插件", "检索并安装教学扩展", {
        action: { label: "从链接安装", onClick: importSheet }
      });
      api.main.innerHTML = `
        <div class="store-wrap">
          <button class="creator-banner" id="plCreator">
            <span class="cb-ic"><svg viewBox="0 0 24 24"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/></svg></span>
            <span class="cb-main"><strong>创造模式</strong><small>说一句话，让模型给自己做一个新插件</small></span>
            <svg class="cb-arrow" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>
          </button>
          <div class="search-box">
            <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4.2-4.2"/></svg>
            <input id="plQuery" placeholder="搜索插件、作者、能力…" autocapitalize="off" autocorrect="off" spellcheck="false">
            <button class="icon-btn" id="plClear" aria-label="清空"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
          </div>
          <div class="fchips" id="plFilters">
            ${[["all", "全部"], ["mobile", "手机可用"], ["created", "我的创造"], ["community", "社区"], ["installed", "已安装"], ["fav", "收藏"]]
          .map(([k, label]) => `<button class="chip ${k === "all" ? "on" : ""}" data-f="${k}">${label}</button>`).join("")}
          </div>
          <div class="store-meta"><span id="plMeta"></span><button class="linkbtn" id="plRefresh">刷新目录</button></div>
          <div id="plList"></div>
          <div class="store-note" id="plNote"></div>
        </div>`;

      q("#plCreator").onclick = () => api.openCreator("store");
      const input = q("#plQuery");
      input.addEventListener("input", () => {
        ui.q = input.value;
        q("#plClear").style.visibility = input.value ? "visible" : "hidden";
        paint();
        scheduleGithub();
      });
      q("#plClear").style.visibility = "hidden";
      q("#plClear").onclick = () => {
        input.value = ""; ui.q = ""; ui.gh = null; ui.ghQ = "";
        q("#plClear").style.visibility = "hidden";
        paint(); scheduleGithub();
      };
      qa("[data-f]", q("#plFilters")).forEach(b => b.onclick = () => {
        ui.filter = b.dataset.f;
        qa("[data-f]", q("#plFilters")).forEach(x => x.classList.toggle("on", x === b));
        paint();
      });
      q("#plRefresh").onclick = () => { refreshFeed(true); };

      paint();
      if (!State.plugins.cache.feed || Date.now() - State.plugins.cache.feed.ts > FEED_TTL) refreshFeed(false);
    }

    function sectionFor(list, title, note) {
      if (!list.length) return "";
      return `<div class="section-label">${esc(title)}${note ? `<span class="sl-note">${esc(note)}</span>` : ""}</div>` +
        list.map(card).join("");
    }

    function card(e) {
      const state = e.installed
        ? (e.enabled && e.kind === "app"
          ? `<button class="pstate on pop" data-run="${esc(e.id)}">打开</button>`
          : e.enabled && e.kind === "feature"
            ? `<button class="pstate on pop" data-open="${esc(e.feature || "")}">打开</button>`
            : `<span class="pstate ${e.enabled ? "on" : ""}">${e.enabled ? "已启用" : "已停用"}</span>`)
        : e.source === "community" ? `<span class="pstate desk">桌面专用</span>`
          : e.source === "github" ? `<span class="pstate desk">未验证</span>`
            : `<span class="pstate">安装</span>`;
      const meta = [];
      if (e.source === "builtin") meta.push("内置 · 手机原生");
      else if (e.source === "created") meta.push(e.installed ? "我的创造 · 创造模式生成" : "我的创造 · 待安装");
      else if (e.source === "community") meta.push("社区 · " + (e.downloads || 0) + " 次安装");
      else meta.push("GitHub · " + (e.stars || 0) + " stars");
      if ((e.tags || []).length) meta.push(e.tags.join(" / "));
      const dim = e.source === "community" || e.source === "github";
      return `<div class="plug" data-pid="${esc(e.id)}" role="button" tabindex="0">
        <span class="pico ${dim ? "dim" : ""}">${esc(e.glyph || "?")}</span>
        <span class="pmain">
          <span class="prow"><span class="pname">${esc(e.name)}</span>${e.version ? `<span class="ptag">v${esc(e.version)}</span>` : ""}</span>
          <span class="pdesc">${esc(e.description)}</span>
          <span class="pmeta">${esc(meta.join(" · "))}</span>
        </span>
        ${state}
      </div>`;
    }

    function paint() {
      ensure();
      if (!q("#plList")) return;
      const list = visibleEntries();
      let html = "";
      if (ui.filter === "all" && !ui.q.trim()) {
        const inst = list.filter(e => e.installed);
        html += sectionFor(inst, "已安装", inst.length ? "开关随时生效" : "");
        const mine = list.filter(e => e.source === "created" && !e.installed);
        html += sectionFor(mine, "我的创造", mine.length ? "待安装" : "");
        html += sectionFor(list.filter(e => e.source === "builtin" && !e.installed), "内置插件", "手机原生实现");
        html += sectionFor(list.filter(e => e.source === "community"), "社区目录", "learnharness.ai");
        html += sectionFor(list.filter(e => e.source === "github"), "GitHub 检索", ui.ghQ || "");
      } else {
        html += list.length ? list.map(card).join("") : `<div class="empty">没有匹配的插件。<br>换个关键词，或点右上角从链接安装。</div>`;
      }
      if (ui.ghLoading) html += `<div class="store-loading">正在 GitHub 上检索…</div>`;
      else if (ui.ghQ && ui.gh && ui.gh.items && ui.q.trim()) {
        const hits = visibleEntries().filter(e => e.source === "github").length;
        html += `<div class="store-loading">GitHub 检索「${esc(ui.ghQ)}」· ${hits} 个仓库 · 未经验证，安装前先看源码</div>`;
      }
      q("#plList").innerHTML = html;

      const total = allEntries().filter(e => e.source === "community").length;
      const meta = q("#plMeta");
      meta.textContent = installedCount() + " 个启用 · " + total + " 个社区插件" + (ui.feedLoading ? " · 更新中…" : "");
      q("#plNote").innerHTML = ui.feedErr
        ? `社区目录获取失败（${esc(ui.feedErr)}），当前显示的是打包快照。`
        : "内置插件离线可用；「创造模式」生成的插件在沙盒里运行；社区插件由第三方作者发布，安装到手机前会说明它需要什么运行时。";

      qa(".plug", q("#plList")).forEach(el => {
        const open = () => openDetail(el.dataset.pid);
        el.onclick = open;
        el.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); open(); } };
      });
      qa("[data-open]", q("#plList")).forEach(b => b.onclick = (ev) => {
        ev.stopPropagation();
        if (b.dataset.open) api.showView(b.dataset.open);
      });
      qa("[data-run]", q("#plList")).forEach(b => b.onclick = (ev) => {
        ev.stopPropagation();
        if (State.plugins.installed[b.dataset.run]) openRunner(b.dataset.run);
      });
    }

    /* ---------------- feed / github ---------------- */

    async function refreshFeed(force) {
      if (ui.feedLoading) return;
      ui.feedLoading = true;
      ui.feedErr = null;
      if (force) paint();
      try {
        const body = await api.httpGet(FEED_URL);
        const data = JSON.parse(body);
        if (!data || !Array.isArray(data.plugins)) throw new Error("目录格式不正确");
        State.plugins.cache.feed = { ts: Date.now(), plugins: data.plugins };
        api.save();
      } catch (e) {
        ui.feedErr = String(e.message || e).slice(0, 60);
      }
      ui.feedLoading = false;
      if (force) api.toast(ui.feedErr ? "刷新失败，用离线快照" : "目录已更新");
      paint();
    }

    function scheduleGithub() {
      clearTimeout(ghTimer);
      const text = ui.q.trim();
      if (text.length < 2) { ui.gh = null; ui.ghQ = ""; paint(); return; }
      ghTimer = setTimeout(() => runGithub(text), 650);
    }

    async function runGithub(text) {
      ui.ghLoading = true;
      paint();
      const url = "https://api.github.com/search/repositories?q=" +
        encodeURIComponent(text + " learnharness plugin") + "&sort=stars&order=desc&per_page=6";
      try {
        const body = await api.httpGet(url);
        const data = JSON.parse(body);
        if (ui.q.trim() !== text) { ui.ghLoading = false; return; }
        ui.gh = { items: (data.items || []).slice(0, 6) };
        ui.ghQ = text;
      } catch (e) {
        ui.gh = null;
        const msg = String(e.message || e);
        if (msg.indexOf("403") >= 0 || msg.indexOf("429") >= 0) api.toast("GitHub 检索被限流，稍后再试");
      }
      ui.ghLoading = false;
      paint();
    }

    /* ---------------- detail sheet ---------------- */

    function mask() {
      let m = q("#sheetMask");
      if (!m) {
        m = document.createElement("div");
        m.id = "sheetMask";
        m.innerHTML = `<div id="sheet"></div>`;
        document.body.appendChild(m);
        m.addEventListener("click", (e) => { if (e.target === m) m.classList.remove("show"); });
      }
      return m;
    }

    function closeSheet() { const m = q("#sheetMask"); if (m) m.classList.remove("show"); }

    function openDetail(id) {
      const e = lookup(id) || (function () {
        // an installed manifest that is no longer in any catalog
        const inst = State.plugins.installed[id];
        if (!inst) return null;
        return {
          id: inst.id, name: inst.name, author: inst.author || "", description: inst.description || "",
          version: inst.version || "", glyph: inst.glyph || "?", kind: inst.kind || "prompt",
          tags: inst.tags || [], source: inst.source || "url", repo: inst.repo || "",
          installed: true, enabled: !!inst.enabled, fav: fav(inst.id)
        };
      })();
      if (!e) { api.toast("插件不存在了"); return; }

      const m = mask();
      const sheet = q("#sheet");
      sheet.className = "plug-sheet";
      const inst = State.plugins.installed[e.id];
      const tags = [];
      if (e.source === "builtin") tags.push("手机原生");
      if (e.source === "created") tags.push("创造模式");
      if (e.kind === "app") tags.push("界面插件");
      if (e.source === "community") tags.push("桌面版插件");
      if (e.source === "github") tags.push("GitHub 仓库");
      if (e.source === "url") tags.push("第三方清单");
      if (e.kind === "feature") tags.push("带界面");
      if (e.installed) tags.push(e.enabled ? "已启用" : "已停用");

      const effects = (e.manifest && e.manifest.effects) || (inst && inst.effects) || [];
      const mf = (e.manifest && e.manifest.capabilities) ? e.manifest : (inst && inst.capabilities ? inst : null);
      const prules = (mf && mf.capabilities.prompt) || [];
      const uiEntry = (mf && mf.capabilities.ui && mf.capabilities.ui.entry) || "";
      const compat = e.source === "builtin"
        ? "由本 App 直接实现：安装后立即改变提示词或解锁对应页面，不下载任何代码。"
        : e.source === "created"
          ? (e.kind === "app"
            ? "创造模式在对话里生成：提示词规则会追加到教学系统提示词；界面是离线单文件页面，在受限沙盒里运行——不能联网、不能读取应用数据，只能通过 LH 接口保存自己的状态或调用你配置的模型。"
            : "创造模式在对话里生成：安装后会把下面的提示词规则追加到教学系统提示词，不执行任何下载的代码。")
        : e.source === "community"
          ? "这是桌面版 LearnHarness 的插件：包内是 main.js 与 Node 后端（backend.cjs），运行在 Electron 的插件宿主里。手机版没有该运行时，不能执行它；你可以查看说明、收藏，或安装下面的手机等价插件。"
          : e.source === "url"
            ? "第三方清单：只会改写提示词、解锁内置功能，或在沙盒中运行单文件界面（不能联网、不能读取应用数据，只能通过 LH 接口工作）。安装前确认来源可信。"
            : "从 GitHub 搜到的仓库，未经验证是否为本项目插件，也不保证能安装。请先看 README 和源码。";

      const equiv = equivalentFor(e);

      sheet.innerHTML = `
        <div class="ph">
          <span class="pico ${e.source === "community" || e.source === "github" ? "dim" : ""}">${esc(e.glyph || "?")}</span>
          <div style="min-width:0">
            <h3 style="margin:0">${esc(e.name)}</h3>
            <div class="sheet-sub" style="margin:2px 0 0">${esc(e.author)}${e.version ? " · v" + esc(e.version) : ""}</div>
          </div>
        </div>
        <div class="badges">${tags.filter(Boolean).map(t => `<span class="badge2">${esc(t)}</span>`).join("")}</div>
        <p class="pdetail">${esc(e.description)}</p>
        ${effects.length ? `<div class="peffects"><span class="lbl">装完会变什么</span>${effects.map(x => `<div class="eff">· ${esc(x)}</div>`).join("")}</div>` : ""}
        ${prules.length ? `<div class="peffects"><span class="lbl">追加的提示词规则</span>${prules.map(r => `<div class="eff">· [${esc(r.phase || "all")}] ${esc(r.text)}</div>`).join("")}</div>` : ""}
        <div class="pcompat">${esc(compat)}</div>
        ${e.id === "on-device-dictation" ? `<div class="pcompat">手机版已经内置系统语音听写：输入框左侧的麦克风就能用，不需要安装这个插件。</div>` : ""}
        ${uiEntry ? `<details class="pcode"><summary>查看界面代码（${Math.max(1, Math.round(uiEntry.length / 1024))} KB）</summary><pre>${esc(uiEntry)}</pre></details>` : ""}
        <div class="readme" id="pReadme"></div>
        <div class="sheet-actions" id="pActions" style="margin-top:14px"></div>`;

      const actions = q("#pActions");
      const addBtn = (label, cls, fn) => {
        const b = document.createElement("button");
        b.className = "btn " + (cls || "");
        b.textContent = label;
        b.onclick = fn;
        actions.appendChild(b);
      };

      if (e.source === "builtin") {
        if (inst) {
          addBtn(inst.enabled ? "停用" : "启用", "", () => togglePlugin(e.id));
          if (e.kind === "feature" && inst.enabled) addBtn(e.feature === "review" ? "打开闪卡复习" : "打开错题本", "ghost", () => { closeSheet(); api.showView(e.feature); });
          addBtn("卸载", "ghost", () => uninstall(e.id));
        } else {
          addBtn("安装", "", () => install(e));
        }
      } else if (e.source === "created") {
        if (inst) {
          if (inst.enabled && inst.kind === "app") addBtn("打开", "", () => { closeSheet(); openRunner(e.id); });
          if (inst.enabled && inst.kind === "feature" && inst.feature) addBtn(inst.feature === "review" ? "打开闪卡复习" : "打开错题本", "ghost", () => { closeSheet(); api.showView(inst.feature); });
          addBtn(inst.enabled ? "停用" : "启用", "", () => togglePlugin(e.id));
          addBtn("卸载", "ghost", () => uninstall(e.id));
        } else {
          addBtn("安装并启用", "", () => install(e));
        }
      } else if (e.source === "community") {
        addBtn(fav(e.id) ? "取消收藏" : "收藏", "", () => { toggleFav(e.id); openDetail(e.id); });
        if (equiv) addBtn("安装手机等价插件 · " + equiv.name, "ghost", () => { install(lookup(equiv.id)); closeSheet(); });
        if (e.repo) addBtn("打开仓库", "ghost", () => api.openUrl("https://github.com/" + e.repo));
      } else if (e.source === "github") {
        addBtn(fav(e.id) ? "取消收藏" : "收藏", "", () => { toggleFav(e.id); openDetail(e.id); });
        addBtn("打开仓库", "ghost", () => api.openUrl("https://github.com/" + e.repo));
      } else {
        if (inst) {
          addBtn(inst.enabled ? "停用" : "启用", "", () => togglePlugin(e.id));
          addBtn("卸载", "ghost", () => uninstall(e.id));
        }
      }
      addBtn("关闭", "ghost", closeSheet);

      // third-party prompt packs get an explicit warning
      if (e.source === "url" || (inst && inst.source === "url")) {
        const warn = document.createElement("div");
        warn.className = "pwarn";
        warn.textContent = "第三方插件会改写发给模型的系统提示词。只安装你信任来源的清单。";
        actions.parentNode.insertBefore(warn, actions);
      }

      requestAnimationFrame(() => m.classList.add("show"));

      if (e.repo) {
        const box = q("#pReadme");
        box.innerHTML = `<div class="readme-loading">正在读取 README…</div>`;
        fetchReadme(e.repo).then(txt => {
          if (!q("#pReadme")) return;
          const base = "https://raw.githubusercontent.com/" + e.repo + "/HEAD/";
          let fixed = String(txt || "").replace(/(!?\[[^\]]*\]\()(?!https?:|\/\/|#|mailto:)([^)\s]+)/g,
            (m, head, path) => head + base + path.replace(/^\.\//, ""));
          fixed = fixed.replace(/\b(src|srcset|href)="(?!https?:|\/\/|#|mailto:|data:)([^"]+)"/g,
            (m, attr, path) => attr + '="' + base + path.replace(/^\.\//, "") + '"');
          box.innerHTML = fixed
            ? `<div class="readme-body">${api.renderMarkdown(fixed.slice(0, 6000))}</div>`
            : `<div class="readme-loading">没有取到 README。可以直接打开仓库查看。</div>`;
        });
      }
    }

    function equivalentFor(e) {
      const text = (e.id + " " + e.name + " " + e.description).toLowerCase();
      if (/flashcard|闪卡|spaced|anki/.test(text)) return BUILTIN.find(b => b.id === "flashcards");
      if (/mistake|错题|error.log/.test(text)) return BUILTIN.find(b => b.id === "mistake-book");
      return null;
    }

    async function fetchReadme(repo) {
      const key = repo.toLowerCase();
      if (readmeCache[key] != null) return readmeCache[key];
      try {
        const raw = await api.httpGet("https://api.github.com/repos/" + repo + "/readme");
        const j = JSON.parse(raw);
        readmeCache[key] = j && j.content ? b64utf8(j.content) : "";
      } catch (e) {
        try {
          readmeCache[key] = await api.httpGet("https://raw.githubusercontent.com/" + repo + "/HEAD/README.md");
        } catch (e2) {
          readmeCache[key] = "";
        }
      }
      return readmeCache[key];
    }

    function b64utf8(s) {
      const bin = atob(String(s).replace(/[\r\n\s]/g, ""));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      try { return new TextDecoder("utf-8").decode(bytes); } catch (e) { return bin; }
    }

    /* ---------------- install / uninstall ---------------- */

    function normalizeManifest(raw, source, repo) {
      if (!raw || typeof raw !== "object") throw new Error("清单不是 JSON 对象");
      const id = String(raw.id || "").trim();
      if (!/^[a-z0-9][a-z0-9-]{1,47}$/.test(id)) throw new Error("id 必须是 2–48 位小写字母、数字或连字符");
      if (BUILTIN.some(b => b.id === id)) throw new Error("id 与内置插件冲突，换一个 id");
      const caps = raw.capabilities && typeof raw.capabilities === "object" ? raw.capabilities : {};
      const prompts = Array.isArray(caps.prompt) ? caps.prompt : [];
      const features = (Array.isArray(caps.features) ? caps.features : []).filter(f => f === "flashcards" || f === "mistakes");
      const cleanPrompts = prompts.slice(0, 6).map(r => {
        if (typeof r === "string") return { phase: "all", text: r.slice(0, 1200) };
        if (r && typeof r.text === "string") return { phase: String(r.phase || "all"), text: r.text.slice(0, 1200) };
        return null;
      }).filter(Boolean);
      let ui = null;
      const capsUi = caps.ui && typeof caps.ui === "object" ? caps.ui : null;
      if (capsUi) {
        if (typeof capsUi.entry !== "string" || !capsUi.entry.trim()) throw new Error("capabilities.ui 需要 entry（完整的单文件 HTML 字符串）");
        const entry = capsUi.entry.trim();
        if (entry.length > 60000) throw new Error("界面代码太长（" + Math.round(entry.length / 1024) + " KB，上限 60 KB），请精简后再试");
        if (!/<[a-zA-Z][^>]*>/.test(entry)) throw new Error("ui.entry 不是 HTML 文档");
        if (/\b(window\.)?Android\s*\.|\b__lh(Delta|Done|Error|Http)\b|addJavascriptInterface/.test(entry)) {
          throw new Error("界面代码不能访问 Android 宿主桥或内部回调；请只用 window.LH 接口");
        }
        ui = { title: String(capsUi.title || raw.name || id).slice(0, 40), entry };
      }
      if (!cleanPrompts.length && !features.length && !ui) throw new Error("清单里没有任何可用能力（prompt、features 或 ui）");
      const glyphChars = Array.from(String(raw.glyph || raw.name || "?").trim());
      return {
        id,
        name: String(raw.name || id).slice(0, 60),
        version: String(raw.version || "0.0.0").slice(0, 20),
        author: String(raw.author || "未署名作者").slice(0, 60),
        description: String(raw.description || "").slice(0, 400),
        glyph: (glyphChars[0] || "?").toUpperCase(),
        kind: ui ? "app" : (features.length && !cleanPrompts.length ? "feature" : "prompt"),
        feature: ui ? (features[0] || null) : (features[0] || null),
        tags: Array.isArray(raw.tags) ? raw.tags.slice(0, 3).map(x => String(x).slice(0, 16)) : [],
        effects: Array.isArray(raw.effects) ? raw.effects.slice(0, 4).map(x => String(x).slice(0, 120)) : [],
        capabilities: { prompt: cleanPrompts, features, ui },
        source, repo: repo || null
      };
    }

    function install(e) {
      if (!e) return;
      ensure();
      const manifest = e.manifest || (e.id && e.manifest) || e;
      const stored = Object.assign({}, e.manifest || e, { enabled: true, installedAt: api.nowISO(), source: e.source || "url" });
      delete stored.installed; delete stored.fav;
      stored.capabilities = stored.capabilities || { prompt: [] };
      State.plugins.installed[e.id] = stored;
      api.save();
      api.toast(e.kind === "feature" ? "已安装 · " + e.name + " 已解锁" : e.kind === "app" ? "已安装 · 打开就能用" : "已安装 · 下一条消息开始生效");
      if (e.kind === "feature" && e.feature) {
        closeSheet();
        api.showView(e.feature);
        return;
      }
      openDetail(e.id);
      paint();
    }

    function uninstall(id) {
      ensure();
      delete State.plugins.installed[id];
      api.save();
      api.toast("已卸载");
      if (!lookup(id)) closeSheet(); else openDetail(id);
      paint();
    }

    function togglePlugin(id) {
      ensure();
      const p = State.plugins.installed[id];
      if (!p) return;
      p.enabled = !p.enabled;
      api.save();
      api.toast(p.enabled ? "已启用 · 下一条消息生效" : "已停用");
      openDetail(id);
      paint();
    }

    function toggleFav(id) {
      ensure();
      const i = State.plugins.favorites.indexOf(id);
      if (i >= 0) State.plugins.favorites.splice(i, 1);
      else State.plugins.favorites.push(id);
      api.save();
    }

    /* ---------------- import by URL ---------------- */

    function importSheet() {
      const m = mask();
      const sheet = q("#sheet");
      sheet.className = "plug-sheet";
      sheet.innerHTML = `
        <h3>从链接安装插件</h3>
        <div class="sheet-sub">粘贴一个手机插件清单（JSON）的地址。它会以提示词或内置功能的方式运行，不会下载可执行代码。</div>
        <input class="input" id="pUrl" placeholder="https://example.com/plugin.json" autocapitalize="off" autocorrect="off" spellcheck="false">
        <div class="hint" style="font-size:11.5px;color:var(--muted);margin-top:8px;line-height:1.5">
          清单字段：id、name、version、author、description，以及 capabilities.prompt[{phase,text}]、capabilities.features["flashcards"] 或 capabilities.ui{entry}（沙盒中运行的离线单文件 HTML）。
        </div>
        <div class="sheet-actions">
          <button class="btn" id="pDo">读取并安装</button>
          <button class="btn ghost" id="pCancel">取消</button>
        </div>`;
      requestAnimationFrame(() => m.classList.add("show"));
      q("#pCancel").onclick = closeSheet;
      q("#pDo").onclick = async () => {
        const url = q("#pUrl").value.trim();
        if (!/^https?:\/\//i.test(url)) { api.toast("先填一个 http(s) 地址"); return; }
        const btn = q("#pDo");
        btn.disabled = true;
        btn.textContent = "读取中…";
        try {
          const body = await api.httpGet(url);
          const raw = JSON.parse(body);
          const man = normalizeManifest(raw, "url", null);
          if (State.plugins.installed[man.id]) { api.toast("同名插件已安装，先卸载它"); return; }
          install(Object.assign({}, man, { manifest: man }));
          closeSheet();
        } catch (e) {
          api.toast("安装失败：" + String(e.message || e).slice(0, 70));
          btn.disabled = false;
          btn.textContent = "读取并安装";
        }
      };
    }

    /* ---------------- flashcards ---------------- */

    function localDay(ts) {
      const d = new Date(ts);
      return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
    }

    function syncCards(silent) {
      ensure();
      let added = 0;
      State.sessions.forEach(s => {
        (s.graph.concepts || []).forEach(c => {
          const key = s.id + "::" + c.id;
          const cur = State.review.cards[key];
          if (!cur) {
            State.review.cards[key] = {
              key, front: c.title || c.id, back: c.summary || "",
              sessionId: s.id, sessionTitle: s.title,
              due: Date.now(), interval: 0, reps: 0, ease: 2.5, last: null
            };
            added++;
          } else {
            cur.front = c.title || cur.front;
            cur.back = c.summary || cur.back;
            cur.sessionTitle = s.title;
          }
        });
      });
      api.save();
      if (!silent) api.toast(added ? "已同步 " + added + " 张卡片" : "没有新概念可以做成卡片");
      return added;
    }

    function pruneCards() {
      ensure();
      const ids = new Set(State.sessions.map(s => s.id));
      let changed = false;
      Object.keys(State.review.cards).forEach(k => {
        if (!ids.has(State.review.cards[k].sessionId)) { delete State.review.cards[k]; changed = true; }
      });
      if (changed) api.save();
    }

    function dueCards() {
      ensure();
      pruneCards();
      const now = Date.now();
      return Object.values(State.review.cards)
        .filter(c => (c.due || 0) <= now)
        .sort((a, b) => (a.due || 0) - (b.due || 0));
    }

    function renderReview() {
      ensure();
      if (!Object.keys(State.review.cards).length) syncCards(true);
      const all = Object.keys(State.review.cards).length;
      const due = dueCards();
      api.setHeader("闪卡复习", due.length ? due.length + " 张待复习 · 共 " + all + " 张" : "共 " + all + " 张", {
        back: true,
        action: { label: "同步概念", onClick: () => { syncCards(false); renderReview(); } }
      });
      q("#backBtn").onclick = () => api.backSub();

      if (!all) {
        api.main.innerHTML = `<div class="empty" style="margin-top:20px">还没有可复习的概念。<br>上完一段课、图谱里有了节点，再来这里。</div>`;
        return;
      }
      if (!due.length) {
        const next = Object.values(State.review.cards).sort((a, b) => (a.due || 0) - (b.due || 0))[0];
        api.main.innerHTML = `<div class="review-wrap">
          <div class="rdone"><div class="rdone-ic">✓</div>
          <h3>今天的卡片清空了</h3>
          <p>下一张 ${next ? new Date(next.due).toLocaleDateString("zh-CN") : "—"} 到期。间隔重复的价值在于停在这里。</p>
          <button class="btn ghost" id="rAll">现在复习全部</button></div></div>`;
        q("#rAll").onclick = () => { Object.values(State.review.cards).forEach(c => c.due = Date.now()); api.save(); reviewIdx = 0; flipped = false; renderReview(); };
        return;
      }

      if (reviewIdx >= due.length) reviewIdx = 0;
      const c = due[reviewIdx];
      api.main.innerHTML = `
        <div class="review-wrap">
          <div class="rprog"><span>${reviewIdx + 1} / ${due.length}</span><div class="rbar"><i style="width:${Math.round((reviewIdx / due.length) * 100)}%"></i></div></div>
          <div class="rcard ${flipped ? "flip" : ""}" id="rcard">
            <div class="rtag">${esc(c.sessionTitle || "")}${c.reps ? " · 第 " + (c.reps + 1) + " 次" : ""}</div>
            <div class="rfront">${api.renderMarkdown(c.front).replace(/^<p>|<\/p>$/g, "")}</div>
            <div class="rback">${c.back ? api.renderMarkdown(c.back) : "<em>这个概念没有留下摘要。</em>"}</div>
            <div class="rhint">${flipped ? "先自己说一遍，再选" : "点一下看答案"}</div>
          </div>
          <div class="rgrade ${flipped ? "" : "hidden"}">
            <button class="gr bad" data-g="1"><b>忘了</b><span>明天再来</span></button>
            <button class="gr mid" data-g="3"><b>有点难</b><span>缩短间隔</span></button>
            <button class="gr ok" data-g="5"><b>记得</b><span>拉长间隔</span></button>
          </div>
        </div>`;

      q("#rcard").onclick = () => { if (!flipped) { flipped = true; renderReview(); } };
      qa("[data-g]").forEach(b => b.onclick = () => {
        grade(c, +b.dataset.g);
        flipped = false;
        renderReview();
      });
    }

    function grade(card, g) {
      const now = Date.now();
      card.reps = card.reps || 0;
      card.ease = card.ease || 2.5;
      card.interval = card.interval || 0;
      if (g < 3) {
        card.reps = 0;
        card.interval = 0;
        card.due = now + 10 * 60 * 1000;
      } else {
        card.reps += 1;
        card.interval = card.reps === 1 ? 1 : card.reps === 2 ? 3 : Math.max(4, Math.round(card.interval * card.ease));
        card.ease = Math.min(2.8, Math.max(1.3, card.ease + (0.1 - (5 - g) * (0.08 + (5 - g) * 0.02))));
        card.due = now + card.interval * 86400000;
      }
      card.last = now;
      api.save();
    }

    /* ---------------- mistake book ---------------- */

    function questionOf(session, msg) {
      const threads = [session.threads.learn, session.threads.practice];
      for (const th of threads) {
        const i = th.indexOf(msg);
        if (i < 0) continue;
        for (let j = i - 1; j >= 0; j--) {
          const m = th[j];
          if (m.role === "assistant" && m.blocks) {
            const b = m.blocks.find(x => x.type === "question");
            if (b) return b.data;
          }
        }
      }
      return null;
    }

    function answersOf(qd) {
      if (!qd) return [];
      if (Array.isArray(qd.answer)) return qd.answer.slice().sort((a, b) => a - b);
      if (typeof qd.answer === "number") return [qd.answer];
      return [];
    }

    function answerLettersOf(qd) {
      return answersOf(qd).map(i => "ABCDEFGH"[i]).join("、");
    }

    function collectMistakes() {
      const out = [];
      State.sessions.forEach(s => {
        const threads = [s.threads.learn, s.threads.practice];
        threads.forEach(th => th.forEach(m => {
          if (!(m.meta && m.meta.kind === "answer" && m.meta.correct === false)) return;
          const qd = questionOf(s, m);
          out.push({ session: s, msg: m, q: qd });
        }));
      });
      return out.sort((a, b) => String(b.msg.createdAt).localeCompare(String(a.msg.createdAt)));
    }

    function renderMistakes() {
      ensure();
      const list = collectMistakes();
      api.setHeader("错题本", list.length ? list.length + " 道答错的检查题" : "还没有错题", { back: true });
      q("#backBtn").onclick = () => api.backSub();

      if (!list.length) {
        api.main.innerHTML = `<div class="empty" style="margin-top:20px">还没有答错的检查题。<br>答错不是问题，错在哪个模型才是信息。</div>`;
        return;
      }

      api.main.innerHTML = `<div class="mist-wrap">
        <div class="store-meta"><span>按时间倒序 · 只收选择题的错答</span></div>
        ${list.map((it, i) => {
          const qd = it.q;
          const correct = qd && qd.options && answersOf(qd).length ? answerLettersOf(qd) : null;
          const picked = it.msg.meta && it.msg.meta.letter ? it.msg.meta.letter : "—";
          return `<div class="mist" data-i="${i}">
            <div class="mtop"><span class="mtag">${esc((qd && qd.node) || it.msg.meta && it.msg.meta.node || "未标注")}</span>
              <span class="mtime">${esc(String(it.msg.createdAt || "").slice(0, 10))}</span></div>
            <div class="mq">${qd ? api.renderMarkdown(qd.prompt) : "<em>原题已不在对话里。</em>"}</div>
            <div class="mrow"><span>你选 <b>${esc(picked)}</b></span>${correct ? `<span>正确 <b class="ok">${esc(correct)}</b></span>` : ""}</div>
            ${qd && qd.explain ? `<div class="mexp">${api.renderMarkdown(qd.explain)}</div>` : ""}
            <div class="mfoot"><span>${esc(it.session.title)}</span>
              <button class="btn small" data-retry="${i}">再练一题</button></div>
          </div>`;
        }).join("")}
        <div class="store-note">「再练一题」会在原对话的练习线程里，让模型换一个情境重出同结构的题。</div>
      </div>`;

      qa("[data-retry]").forEach(b => b.onclick = () => {
        const it = list[+b.dataset.retry];
        retryMistake(it);
      });
    }

    function retryMistake(it) {
      const s = it.session;
      const qd = it.q || {};
      const picked = (it.msg.meta && it.msg.meta.letter) || "—";
      const correct = qd && qd.options && answersOf(qd).length ? answerLettersOf(qd) : "—";
      const plain = (x) => String(x || "").replace(/```[\s\S]*?```/g, "").replace(/[$#*`>]/g, "").replace(/\s+/g, " ").trim().slice(0, 220);
      s.phase = "practice";
      api.openSession(s.id);
      api.pushUser(s, `【系统】错题重练。原题：${plain(qd.prompt)}。我上次选 ${picked}，正确是 ${correct}。${qd.explain ? "错误模型：" + plain(qd.explain) + "。" : ""}请针对这个概念另出一道变式题（lh-problem）：换一个表面情境，考同一个结构，不要重复原题。`, { system: true, label: "错题重练" });
      api.sendToModel(s);
    }

    /* ---------------- creator: validation & drafts ---------------- */

    function validateCreatorPlugin(raw) {
      const errors = [], warnings = [];
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return { ok: false, errors: ["plugin 必须是一个 JSON 对象"], warnings: [] };
      }
      let manifest = null;
      try {
        manifest = normalizeManifest(raw, "created", null);
      } catch (e) {
        errors.push(String((e && e.message) || e));
      }
      if (manifest && State.plugins.installed[manifest.id] && State.plugins.installed[manifest.id].source !== "created") {
        errors.push("id「" + manifest.id + "」已被另一个已安装插件占用，换一个 id");
        manifest = null;
      }
      const caps = raw.capabilities && typeof raw.capabilities === "object" ? raw.capabilities : {};
      const prompts = Array.isArray(caps.prompt) ? caps.prompt : [];
      const PH = ["all", "probe", "plan", "teach", "practice"];
      prompts.forEach((r, i) => {
        const ph = typeof r === "string" ? "all" : (r && r.phase) || "all";
        if (PH.indexOf(String(ph).toLowerCase()) < 0) errors.push("capabilities.prompt[" + i + "].phase 只能是 all / probe / plan / teach / practice");
        const tx = typeof r === "string" ? r : (r && r.text) || "";
        if (!String(tx).trim()) errors.push("capabilities.prompt[" + i + "].text 不能为空");
      });
      if (prompts.length > 6) errors.push("提示词规则最多 6 条");
      if (caps.ui && typeof caps.ui === "object" && typeof caps.ui.entry === "string") {
        const h = caps.ui.entry;
        if (h.length > 60000) errors.push("界面代码 " + Math.round(h.length / 1024) + " KB，超过 60 KB 上限");
        const bad = [
          [/<script[^>]+\bsrc\s*=/i, "不要引用外部脚本（<script src=...>）：所有 JS 必须内联"],
          [/<link[^>]+href\s*=\s*["']?https?:/i, "不要引用外部样式表或字体"],
          [/@import\s+/i, "CSS 里不要用 @import"],
          [/\bfetch\s*\(/, "界面不能直接 fetch：需要模型回答请用 LH.ai()"],
          [/XMLHttpRequest/, "界面不能直接用 XMLHttpRequest：需要模型回答请用 LH.ai()"],
          [/WebSocket|EventSource|sendBeacon/, "界面不能直接开网络连接：需要模型回答请用 LH.ai()"],
          [/https?:\/\/[^\s"'<>)]+\.(png|jpe?g|gif|webp|svg|woff2?|ttf|css|js)(\?|["')\s]|$)/i, "不要引用外部图片/字体/脚本资源：改用内联 SVG、emoji 或 data URI"],
          [/\b(localStorage|sessionStorage|indexedDB)\b/, "沙盒里没有 localStorage：请改用 LH.store.get / LH.store.set"]
        ];
        bad.forEach(([re, msg]) => { if (re.test(h)) errors.push(msg); });
        if (/\balert\s*\(|\bconfirm\s*\(|\bprompt\s*\(/.test(h)) warnings.push("沙盒里 alert/confirm 会被拦截：提示请用 LH.toast()");
        if (!/LH\.store/.test(h)) warnings.push("没有用到 LH.store：刷新或重开后数据会丢失（如果不需要保存可以忽略）");
        // catch broken inline JS early (e.g. smart quotes / mangled $) instead of installing a dead UI
        const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
        let sm, scriptIdx = 0;
        while ((sm = scriptRe.exec(h))) {
          scriptIdx++;
          const attrs = sm[1] || "";
          const tm = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs);
          if (tm && !/^(text\/javascript|application\/javascript)$/i.test(tm[1])) continue;
          const code = sm[2] || "";
          if (!code.trim()) continue;
          try {
            new Function(code);
          } catch (e) {
            errors.push("第 " + scriptIdx + " 段 <script> 有语法错误：" + String((e && e.message) || e).slice(0, 140) + "。请检查括号与引号（不要使用全角或智能引号，例如把 $ 写成 ′）");
            break;
          }
        }
      }
      if (!raw.name || !String(raw.name).trim()) warnings.push("建议填 name");
      if (!raw.description) warnings.push("建议填 description：安装卡片上会显示");
      if (!Array.isArray(raw.effects) || !raw.effects.length) warnings.push("建议填 effects：告诉用户装完会变什么");
      const res = { ok: errors.length === 0 && !!manifest, errors, warnings };
      if (manifest) {
        const c = manifest.capabilities || {};
        res.summary = {
          id: manifest.id, name: manifest.name, version: manifest.version, kind: manifest.kind,
          promptRules: (c.prompt || []).length,
          features: c.features || [],
          uiKB: c.ui ? Math.round(c.ui.entry.length / 1024 * 10) / 10 : 0,
          effects: manifest.effects || []
        };
      }
      return res;
    }

    function saveDraft(manifest) {
      ensure();
      const m = normalizeManifest(manifest, "created", null);
      State.plugins.drafts[m.id] = m;
      api.save();
      return m;
    }

    function installCreator(id) {
      ensure();
      const draft = State.plugins.drafts[id];
      if (!draft) throw new Error("草稿不存在");
      const man = normalizeManifest(draft, "created", null);
      const stored = Object.assign({}, man, { enabled: true, installedAt: api.nowISO(), source: "created" });
      State.plugins.installed[id] = stored;
      api.save();
      return stored;
    }

    /* ---------------- creator: sandboxed runner ---------------- */

    let runner = null;
    const uiReturn = { to: null };

    const PLUGIN_BASE_CSS = `
:root{color-scheme:light;--lh-bg:#f7f5f0;--lh-surface:#ffffff;--lh-surface-2:#f1eee7;--lh-ink:#17171a;--lh-ink-2:#3f3f46;--lh-muted:#76767f;--lh-line:#e3ded3;--lh-line-strong:#d2cbbc;--lh-accent:#3f3ac7;--lh-accent-ink:#ffffff;--lh-accent-soft:#eceafe;--lh-ok:#1f6f4d;--lh-ok-soft:#e3f2e9;--lh-warn:#9a5b00;--lh-warn-soft:#fbf0dd;--lh-bad:#a8321c;--lh-bad-soft:#fbe7e2;--lh-radius:18px;--lh-font:-apple-system,"Segoe UI",Roboto,"PingFang SC","Noto Sans CJK SC",sans-serif;--lh-font-read:"Iowan Old Style",Georgia,"Songti SC","Noto Serif CJK SC",serif}
html[data-theme="dark"]{color-scheme:dark;--lh-bg:#101012;--lh-surface:#191a1d;--lh-surface-2:#212226;--lh-ink:#f0efec;--lh-ink-2:#cfcfd4;--lh-muted:#8f8f99;--lh-line:#2c2d32;--lh-line-strong:#3b3c42;--lh-accent:#8f8aff;--lh-accent-ink:#14142a;--lh-accent-soft:#23223c;--lh-ok:#66c79a;--lh-ok-soft:#17291f;--lh-warn:#e0a95a;--lh-warn-soft:#2a2318;--lh-bad:#f0836a;--lh-bad-soft:#2e1c18}
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;padding:0;background:var(--lh-bg);color:var(--lh-ink);font-family:var(--lh-font);font-size:15px;line-height:1.55;-webkit-text-size-adjust:100%;-webkit-tap-highlight-color:transparent}
button,input,select,textarea{font:inherit;color:inherit}
`;

    function shimScript(dark) {
      return "<scr" + "ipt>(function(){" +
        "try{delete window.Android;}catch(e){}" +
        "try{Object.defineProperty(window,'Android',{value:undefined,writable:false,configurable:false});}catch(e){try{window.Android=undefined;}catch(e2){}}" +
        "try{if(!document.documentElement.dataset.theme)document.documentElement.dataset.theme=" + (dark ? "'dark'" : "'light'") + ";}catch(e){}" +
        "var seq=0,pending={};" +
        "function call(method,args){return new Promise(function(resolve,reject){var id=++seq;pending[id]={resolve:resolve,reject:reject};parent.postMessage({lh:1,id:id,method:method,args:args||{}},'*');});}" +
        "window.addEventListener('message',function(e){var m=e.data;if(!m||m.lh!==1)return;" +
        "if(m.ev==='theme'){document.documentElement.dataset.theme=m.dark?'dark':'light';return;}" +
        "if(m.res!=null){var p=pending[m.res];if(!p)return;delete pending[m.res];if(m.ok)p.resolve(m.value);else p.reject(new Error(m.error||'调用失败'));}});" +
        "window.LH={" +
        "store:{get:function(key,fallback){return call('store.get',{key:String(key),fallback:fallback});},set:function(key,value){return call('store.set',{key:String(key),value:value});},remove:function(key){return call('store.remove',{key:String(key)});},keys:function(){return call('store.keys',{});}}," +
        "ai:function(prompt,options){return call('ai',{prompt:String(prompt),options:options||{}});}," +
        "chat:function(messages,options){return call('ai',{messages:messages,options:options||{}});}," +
        "context:function(){return call('context',{});}," +
        "toast:function(message){return call('toast',{message:String(message)});}," +
        "close:function(){return call('close',{});}," +
        "version:'1.0'};" +
        "})();<\/scr" + "ipt>";
    }

    function buildFrameHtml(man, dark) {
      const ui = man.capabilities && man.capabilities.ui;
      if (!ui || !ui.entry) return "<!doctype html><html><body>没有界面</body></html>";
      const csp = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'\">";
      const inject = csp + "<style id=\"lh-base-style\">" + PLUGIN_BASE_CSS + "</style>" + shimScript(dark);
      let html = String(ui.entry);
      if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, m => m + inject);
      else if (/<html[^>]*>/i.test(html)) html = html.replace(/<html[^>]*>/i, m => m + "<head>" + inject + "</head>");
      else html = inject + html;
      const theme = dark ? "dark" : "light";
      if (/<html(\s[^>]*)?>/i.test(html)) {
        html = html.replace(/<html([^>]*)>/i, (m, attrs) => "<html data-theme=\"" + theme + "\"" + String(attrs || "").replace(/\sdata-theme\s*=\s*["'][^"']*["']/i, "") + ">");
      }
      // strip the native bridge before any plugin script can touch it
      const early = "<scr" + "ipt>try{delete window.Android;}catch(e){}try{Object.defineProperty(window,'Android',{value:undefined,writable:false,configurable:false});}catch(e){try{window.Android=undefined;}catch(e2){}}</scr" + "ipt>";
      if (/<html[^>]*>/i.test(html)) html = html.replace(/<html[^>]*>/i, m => m + early);
      else if (/^\s*<!doctype[^>]*>/i.test(html)) html = html.replace(/^\s*<!doctype[^>]*>/i, m => m + early);
      else html = early + html;
      return html;
    }

    const SHELL_HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;padding:0;height:100%;overflow:hidden;background:transparent}iframe{display:block;width:100%;height:100%;border:0;background:transparent}</style>
</head><body><iframe id="stage" sandbox="allow-scripts allow-forms allow-modals"></iframe>
<script>
(function(){
  var stage = document.getElementById("stage");
  window.addEventListener("message", function(e){
    var m = e.data; if (!m) return;
    if (m.__lh === 1 && m.dir === "down") {
      if (m.type === "mount") { stage.srcdoc = m.html; }
      else if (m.type === "theme") { stage.contentWindow.postMessage({ lh: 1, ev: "theme", dark: !!m.dark }, "*"); }
      else if (m.type === "result") { stage.contentWindow.postMessage({ lh: 1, res: m.id, ok: m.ok, value: m.value, error: m.error }, "*"); }
      return;
    }
    if (m.lh === 1 && m.method) {
      parent.postMessage({ __lh: 1, dir: "up", type: "call", id: m.id, method: m.method, args: m.args || {} }, "*");
    }
  });
  parent.postMessage({ __lh: 1, dir: "up", type: "ready" }, "*");
})();
<\/script></body></html>`;

    function postDown(msg) {
      if (!runner || !runner.frame || !runner.frame.contentWindow) return;
      try { runner.frame.contentWindow.postMessage(Object.assign({ __lh: 1, dir: "down" }, msg), "*"); } catch (e) {}
    }

    function mountRunner() {
      if (!runner || !runner.frame) return;
      if (runner.mounted) return;
      runner.mounted = true;
      const dark = document.documentElement.dataset.theme === "dark";
      postDown({ type: "mount", html: buildFrameHtml(runner.manifest, dark) });
    }

    function openRunner(id, opts) {
      ensure();
      const preview = !!(opts && opts.preview);
      const man = preview ? State.plugins.drafts[id] : State.plugins.installed[id];
      if (!man) { api.toast("找不到这个插件"); return; }
      if (!man.capabilities || !man.capabilities.ui) { api.toast("这个插件没有界面"); return; }
      if (State.view !== "pluginrun") uiReturn.to = State.view === "creator" ? "creator" : (State.view === "ability" ? "ability" : "store");
      State.activePlugin = id;
      runner = { id, preview, manifest: man, frame: null, mounted: false };
      api.showView("pluginrun");
    }

    function closeRunner() {
      runner = null;
      State.activePlugin = null;
      const to = uiReturn.to || "ability";
      uiReturn.to = null;
      api.showView(to === "creator" ? "creator" : (to === "ability" ? "ability" : "store"));
    }

    function renderRunner() {
      ensure();
      if (!runner) { api.showView("ability"); return; }
      const m = runner.manifest;
      api.setHeader(m.name || m.id, runner.preview ? "预览 · 沙盒中运行" : "沙盒运行 · 只能通过 LH 接口工作", {
        back: true,
        action: { label: "重载", onClick: () => renderRunner() }
      });
      q("#backBtn").onclick = closeRunner;
      api.main.classList.add("no-scroll", "runner");
      api.main.innerHTML = `<div class="runner-wrap"><iframe id="plFrame" sandbox="allow-scripts" title="${esc(m.name || m.id)}"></iframe></div>`;
      runner.frame = q("#plFrame");
      runner.mounted = false;
      runner.frame.srcdoc = SHELL_HTML;
    }

    window.addEventListener("message", (e) => {
      if (!runner || !runner.frame || e.source !== runner.frame.contentWindow) return;
      const m = e.data;
      if (!m || m.__lh !== 1 || m.dir !== "up") return;
      if (m.type === "ready") { mountRunner(); return; }
      if (m.type !== "call") return;
      handleCall(m);
    });

    function clampText(v, n) { return String(v == null ? "" : v).slice(0, n); }

    async function execBridge(method, args) {
      ensure();
      const pid = runner ? runner.id : null;
      const data = (State.plugins.data[pid] = State.plugins.data[pid] || {});
      const key = clampText(args.key, 80);
      if (method === "store.get") {
        if (!key) throw new Error("key 不能为空");
        return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : args.fallback;
      }
      if (method === "store.set") {
        if (!key) throw new Error("key 不能为空");
        let raw;
        try { raw = JSON.stringify(args.value); } catch (e) { throw new Error("值必须是可序列化的 JSON"); }
        if (raw == null) throw new Error("值不能是 undefined");
        if (raw.length > 200000) throw new Error("单个值超过 200KB 上限");
        if (JSON.stringify(data).length > 600000) throw new Error("这个插件保存的数据超过 600KB 上限");
        data[key] = JSON.parse(raw);
        api.save();
        return true;
      }
      if (method === "store.remove") {
        delete data[key];
        api.save();
        return true;
      }
      if (method === "store.keys") return Object.keys(data);
      if (method === "toast") {
        api.toast(clampText(args.message, 160) || "（空提示）");
        return null;
      }
      if (method === "close") { setTimeout(closeRunner, 0); return null; }
      if (method === "context") {
        return {
          app: "LearnHarness Mobile 1.2.0",
          platform: "android-webview",
          theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
          model: State.settings.model,
          sessions: State.sessions.slice(0, 12).map(s => ({
            id: s.id, title: s.title, goal: s.goal, phase: s.phase,
            concepts: ((s.graph && s.graph.concepts) || []).slice(0, 40).map(c => ({ title: c.title, summary: c.summary }))
          }))
        };
      }
      if (method === "ai") {
        let msgs = [];
        const opts = args.options && typeof args.options === "object" ? args.options : {};
        if (opts.system) msgs.push({ role: "system", content: clampText(opts.system, 4000) });
        if (typeof args.prompt === "string" && args.prompt.trim()) {
          msgs.push({ role: "user", content: clampText(args.prompt.trim(), 6000) });
        } else if (Array.isArray(args.messages)) {
          args.messages.slice(-16).forEach(x => {
            if (!x || ["system", "user", "assistant"].indexOf(x.role) < 0) return;
            const c = clampText(typeof x.content === "string" ? x.content : JSON.stringify(x.content), 6000);
            if (c.trim()) msgs.push({ role: x.role, content: c });
          });
        }
        if (!msgs.some(x => x.role === "user")) throw new Error("LH.ai 需要 prompt 或至少一条 user 消息");
        const lastUser = [...msgs].reverse().find(x => x.role === "user");

        // hand the message to the host composer-free chat pipeline
        let chatId = null;
        let streamingText = "";
        const text = api.isDemo
          ? "（演示模式）已收到：" + lastUser.content.slice(0, 40) + "。填入 API Key 后会返回模型的真实回答。"
          : await api.chatRequest({
            messages: msgs,
            onId: (id) => { chatId = id; },
            onDelta: (t) => { streamingText += t; }
          });
        return String(text || streamingText || "");
      }
      throw new Error("未知接口：" + method);
    }

    async function handleCall(m) {
      try {
        const value = await execBridge(m.method, m.args || {});
        postDown({ type: "result", id: m.id, ok: true, value: value === undefined ? null : value });
      } catch (err) {
        postDown({ type: "result", id: m.id, ok: false, error: clampText((err && err.message) || err, 300) });
      }
    }

    function renderRunnerBridge() { renderRunner(); }

    /* ---------------- export ---------------- */

    return {
      renderStore, renderReview, renderMistakes,
      promptBlock, installedCount, featureOn,
      syncCards, openDetail, ensure,
      validateCreatorPlugin, saveDraft, installCreator, openRunner,
      renderRunner: renderRunnerBridge, closeRunner
    };
  };
})();
