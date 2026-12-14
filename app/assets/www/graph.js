/* LearnHarness Mobile — knowledge graph view (v1.3.2).
 * A touch-first port of the desktop LearnHarness graph canvas:
 *   - one Canvas 2D surface, cluster region tints (dilate → blur → alpha),
 *     hairline arrows with heads, one-color node discs, labels wrapped
 *     under the node, zoom-gated node labels cross-faded with screen-fixed
 *     cluster labels (the desktop's single zoom control);
 *   - pan / pinch / wheel camera, tap a node for the anchored detail card;
 *   - search filter, session chips, display settings, chains overlay. */
window.LHGraph = function (ctx) {
  const { State, save, main, setHeader, toast, esc, renderMarkdown, showView, openSession, Plugins } = ctx;

  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* ---------------- settings ---------------- */
  /* Desktop defaults are tuned for a ~1440px canvas; on a phone the fit
   * zoom is several times larger, so the world-unit sizes are scaled down
   * to keep the same "tiny dots + hairline arrows" overview look (node
   * radius ≈ 4px, labels ≈ 13px once zoomed past the label threshold). */
  const DEFAULT_GRAPH_SETTINGS = {
    nodeSize: 1.3,
    edgeWidth: 1,
    arrowLength: 2.2,
    labelSize: 2.4,
    labelZoom: 0.5,
    clusterLabels: true,
    regions: true
  };
  const LIMITS = {
    nodeSize: [0.5, 4], edgeWidth: [0, 3], arrowLength: [0, 6],
    labelSize: [1, 6], labelZoom: [0.125, 1.6]
  };
  function graphSettings() {
    const raw = (State.graphSettings && typeof State.graphSettings === "object") ? State.graphSettings : {};
    const out = Object.assign({}, DEFAULT_GRAPH_SETTINGS);
    Object.keys(LIMITS).forEach(k => {
      const v = Number(raw[k]);
      if (Number.isFinite(v)) out[k] = clamp(v, LIMITS[k][0], LIMITS[k][1]);
    });
    if (typeof raw.clusterLabels === "boolean") out.clusterLabels = raw.clusterLabels;
    if (typeof raw.regions === "boolean") out.regions = raw.regions;
    return out;
  }
  function setGraphSetting(key, value) {
    const cur = graphSettings();
    cur[key] = value;
    State.graphSettings = cur;
    save();
  }

  /* ---------------- geometry constants (world units, desktop parity) ---------------- */
  const LABEL_WEIGHT = 500;
  const LABEL_LINE_HEIGHT = 1.3;
  const LABELS_FADE_RATIO = 0.5;
  const LABEL_GAP_FACTOR = 0.75;        // label gap = labelSize × this
  const LABEL_WRAP_CHARS = 14;          // max label width ≈ 14 glyphs (170/12 on desktop)
  const GLOW_SCALE = 1.7;
  const GLOW_ALPHA = 0.3;
  const REGION_MAX_W = 220;             // screen px
  const REGION_MAX_LINES = 3;
  const REGION_LINE_H = 1.3;
  const REGION_DILATION = 20;           // world units
  const REGION_BLUR = 34;
  const REGION_ALPHA = 0.2;
  const REGION_BITMAP = 256;
  const CLUSTER_LIGHT = { light: { ring: 42, label: 30 }, dark: { ring: 60, label: 78 } };

  /* ---------------- data ---------------- */
  let graphFilter = "all";
  let graphQuery = "";
  let overlayOpen = false;
  let panelOpen = false;

  function clusterHue(id) {
    let h = 0;
    for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return h;
  }
  function isDark() { return document.documentElement.dataset.theme === "dark"; }

  function allWorld() {
    const nodes = [], edges = [], clusters = [];
    State.sessions.forEach(s => {
      const g = s.graph || {};
      const cs = Array.isArray(g.concepts) ? g.concepts : [];
      if (!cs.length) return;
      const memberSet = new Set();
      const members = [];
      const hue = clusterHue(s.id);
      cs.forEach(c => {
        if (!c || !c.id) return;
        const key = s.id + "::" + c.id;
        if (memberSet.has(key)) return;
        memberSet.add(key);
        members.push(key);
        nodes.push({
          key, id: String(c.id), label: String(c.title || c.id),
          statement: String(c.summary || ""), session: s.id,
          sessionTitle: String(s.title || "未命名"), hue
        });
      });
      const seenEdge = new Set();
      (g.edges || []).forEach(e => {
        if (!e || !e.from || !e.to) return;
        const from = s.id + "::" + e.from, to = s.id + "::" + e.to;
        if (from === to || !memberSet.has(from) || !memberSet.has(to)) return;
        const sig = from + ">" + to;
        if (seenEdge.has(sig)) return;
        seenEdge.add(sig);
        edges.push({ from, to });
      });
      if (members.length) clusters.push({ id: s.id, label: String(s.title || "未命名"), members, hue });
    });
    return { nodes, edges, clusters };
  }

  function collectWorld() {
    const all = allWorld();
    if (graphFilter === "all") return all;
    if (!all.clusters.some(c => c.id === graphFilter)) { graphFilter = "all"; return all; }
    const keep = new Set();
    all.nodes.forEach(n => { if (n.session === graphFilter) keep.add(n.key); });
    return {
      nodes: all.nodes.filter(n => keep.has(n.key)),
      edges: all.edges.filter(e => keep.has(e.from) && keep.has(e.to)),
      clusters: all.clusters.filter(c => c.id === graphFilter)
    };
  }

  function visibleSet(world) {
    const q = graphQuery.trim().toLowerCase();
    if (!q) return null;
    const set = new Set();
    world.nodes.forEach(n => {
      if (n.label.toLowerCase().includes(q) || n.statement.toLowerCase().includes(q)) set.add(n.key);
    });
    return set;
  }

  /* ---------------- force layout (desktop-like constants) ---------------- */
  const LAYOUT = { link: 40, charge: -240, gravity: 0.12, clusterPull: 0.15, velocityDecay: 0.4, ticks: 320 };

  function hash01(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return (h >>> 0) / 4294967296;
  }

  function forceLayout(world) {
    const nodes = world.nodes;
    const byKey = new Map();
    const arr = nodes.map(n => {
      const o = { key: n.key, x: 0, y: 0, vx: 0, vy: 0 };
      byKey.set(n.key, o);
      return o;
    });
    // deterministic seed: clusters on a ring, members on a golden-angle spiral around the cluster centre
    const cIdx = new Map();
    world.clusters.forEach((c, i) => cIdx.set(c.id, i));
    const C = Math.max(1, world.clusters.length);
    const ringR = C > 1 ? 68 : 0;
    const perCluster = new Map();
    nodes.forEach((n, i) => {
      const ci = cIdx.has(n.session) ? cIdx.get(n.session) : 0;
      const a = (ci / C) * Math.PI * 2 - Math.PI / 2 + 0.35;
      const cx = Math.cos(a) * ringR, cy = Math.sin(a) * ringR;
      const k = perCluster.get(ci) || 0;
      perCluster.set(ci, k + 1);
      const ang = hash01(n.key) * Math.PI * 2 + k * 2.39996323;
      const rad = 14 + Math.sqrt(k + 1) * 11;
      const o = arr[i];
      o.x = cx + Math.cos(ang) * rad;
      o.y = cy + Math.sin(ang) * rad;
    });

    const deg = new Map();
    world.edges.forEach(e => {
      deg.set(e.from, (deg.get(e.from) || 0) + 1);
      deg.set(e.to, (deg.get(e.to) || 0) + 1);
    });
    const clusterMembers = world.clusters.map(c => c.members.map(k => byKey.get(k)).filter(Boolean));

    const alphaDecay = 1 - Math.pow(0.001, 1 / LAYOUT.ticks);
    let alpha = 1;
    const n = arr.length;
    for (let t = 0; t < LAYOUT.ticks; t++) {
      alpha += (0 - alpha) * alphaDecay;
      // links — d3 forceLink semantics (degree-scaled springs, degree bias)
      for (const e of world.edges) {
        const a = byKey.get(e.from), b = byKey.get(e.to);
        if (!a || !b) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 0.01;
        const da = deg.get(e.from) || 1, db = deg.get(e.to) || 1;
        const strength = 1 / Math.min(da, db);
        const f = ((d - LAYOUT.link) / d) * strength * alpha;
        const bias = da / (da + db);
        a.vx += dx * f * (1 - bias); a.vy += dy * f * (1 - bias);
        b.vx -= dx * f * bias; b.vy -= dy * f * bias;
      }
      // charge — many-body repulsion (1/d falloff, clamped at distanceMin = 1)
      for (let i = 0; i < n; i++) {
        const a = arr[i];
        for (let j = i + 1; j < n; j++) {
          const b = arr[j];
          let dx = a.x - b.x, dy = a.y - b.y;
          let d = Math.hypot(dx, dy);
          if (d < 1e-4) { dx = 0.02; dy = 0.02; d = Math.hypot(dx, dy); }
          const w = -LAYOUT.charge * alpha / Math.max(d, 1) / d;
          a.vx += dx * w; a.vy += dy * w;
          b.vx -= dx * w; b.vy -= dy * w;
        }
      }
      // gravity + cluster pull toward centroids
      const cents = clusterMembers.map(list => {
        if (!list.length) return null;
        let sx = 0, sy = 0;
        for (const o of list) { sx += o.x; sy += o.y; }
        return { x: sx / list.length, y: sy / list.length };
      });
      for (let c = 0; c < clusterMembers.length; c++) {
        const cen = cents[c];
        if (!cen) continue;
        for (const o of clusterMembers[c]) {
          o.vx += (cen.x - o.x) * LAYOUT.clusterPull * alpha;
          o.vy += (cen.y - o.y) * LAYOUT.clusterPull * alpha;
        }
      }
      for (const o of arr) {
        o.vx += (0 - o.x) * LAYOUT.gravity * alpha;
        o.vy += (0 - o.y) * LAYOUT.gravity * alpha;
        o.vx *= LAYOUT.velocityDecay;
        o.vy *= LAYOUT.velocityDecay;
        o.x += o.vx;
        o.y += o.vy;
      }
    }
    const pos = new Map();
    arr.forEach(o => pos.set(o.key, { x: o.x, y: o.y }));
    return pos;
  }

  let layoutCache = { sig: "", pos: null };
  function ensureLayout(world) {
    const sig = world.nodes.map(n => n.key).join("|") + "#" + world.edges.map(e => e.from + ">" + e.to).join("|");
    if (layoutCache.sig === sig && layoutCache.pos) return layoutCache.pos;
    layoutCache = { sig, pos: forceLayout(world) };
    return layoutCache.pos;
  }

  /* ---------------- canvas helpers ---------------- */
  function cssColorToHex(css, fallback) {
    try {
      const c = document.createElement("canvas");
      c.width = 1; c.height = 1;
      const x = c.getContext("2d");
      x.fillStyle = fallback || "#888888";
      x.fillStyle = css;
      x.fillRect(0, 0, 1, 1);
      const d = x.getImageData(0, 0, 1, 1).data;
      if (!d[3]) return fallback || "#888888";
      return "#" + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, "0")).join("");
    } catch (e) { return fallback || "#888888"; }
  }
  function tokenHex(name, fallback) {
    try {
      const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return v ? cssColorToHex(v, fallback) : (fallback || "#888888");
    } catch (e) { return fallback || "#888888"; }
  }
  function rgbaFromHex(hex, alpha) {
    const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  function wrapLabel(text, maxWidth, measure) {
    const lines = [];
    const words = String(text || "").split(/\s+/).filter(Boolean);
    for (const word of words) {
      const last = lines.length ? lines[lines.length - 1] : null;
      if (last !== null) {
        const joined = last + " " + word;
        if (measure(joined) <= maxWidth) { lines[lines.length - 1] = joined; continue; }
      }
      let chunk = "";
      for (const ch of Array.from(word)) {
        if (chunk && measure(chunk + ch) > maxWidth) { lines.push(chunk); chunk = ch; }
        else chunk += ch;
      }
      if (chunk) lines.push(chunk);
    }
    return lines.length ? lines : [String(text || "")];
  }
  function wrapCapped(text, maxWidth, maxLines, measure) {
    const lines = wrapLabel(text, maxWidth, measure);
    if (lines.length <= maxLines) return lines;
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && measure(last + "…") > maxWidth) last = last.slice(0, -1);
    kept[maxLines - 1] = last + "…";
    return kept;
  }
  /* Premultiplied RGBA box blur (ported from the desktop renderer). */
  function boxBlurRound(src, tmp, dst, w, h, radius) {
    if (radius <= 0) { dst.set(src); return; }
    const div = radius * 2 + 1;
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
      for (let x = -radius; x <= radius; x++) {
        const i = row + Math.min(Math.max(x, 0), w - 1) * 4;
        s0 += src[i]; s1 += src[i + 1]; s2 += src[i + 2]; s3 += src[i + 3];
      }
      for (let x = 0; x < w; x++) {
        const o = row + x * 4;
        tmp[o] = s0 / div; tmp[o + 1] = s1 / div; tmp[o + 2] = s2 / div; tmp[o + 3] = s3 / div;
        const ai = row + Math.min(x + radius + 1, w - 1) * 4;
        const si = row + Math.max(x - radius, 0) * 4;
        s0 += src[ai] - src[si]; s1 += src[ai + 1] - src[si + 1];
        s2 += src[ai + 2] - src[si + 2]; s3 += src[ai + 3] - src[si + 3];
      }
    }
    for (let x = 0; x < w; x++) {
      const col = x * 4;
      let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
      for (let y = -radius; y <= radius; y++) {
        const i = col + Math.min(Math.max(y, 0), h - 1) * w * 4;
        s0 += tmp[i]; s1 += tmp[i + 1]; s2 += tmp[i + 2]; s3 += tmp[i + 3];
      }
      for (let y = 0; y < h; y++) {
        const o = col + y * w * 4;
        dst[o] = s0 / div; dst[o + 1] = s1 / div; dst[o + 2] = s2 / div; dst[o + 3] = s3 / div;
        const ai = col + Math.min(y + radius + 1, h - 1) * w * 4;
        const si = col + Math.max(y - radius, 0) * w * 4;
        s0 += tmp[ai] - tmp[si]; s1 += tmp[ai + 1] - tmp[si + 1];
        s2 += tmp[ai + 2] - tmp[si + 2]; s3 += tmp[ai + 3] - tmp[si + 3];
      }
    }
  }
  function fitTransform(bbox, w, h, padding) {
    const bw = Math.max(bbox.maxX - bbox.minX, 1e-6);
    const bh = Math.max(bbox.maxY - bbox.minY, 1e-6);
    const k = Math.min((w - 2 * padding) / bw, (h - 2 * padding) / bh);
    const cx = (bbox.minX + bbox.maxX) / 2, cy = (bbox.minY + bbox.maxY) / 2;
    return { x: w / 2 - cx * k, y: h / 2 - cy * k, k: Math.max(0.02, Math.min(40, k)) };
  }

  /* ---------------- runtime state ---------------- */
  let world = null;
  let view = { nodes: [], edges: [], clusters: [], visible: null, col: null };
  let cam = { k: 1, x: 0, y: 0 };
  let kFit = 1;
  let hasFit = false;
  let fitCam = null;
  let selectedKey = null;
  let regionCanvas = null;
  let regionRect = null;
  let regionMeta = [];
  let labelLines = new Map();
  let worldSizes = { nodeR: 2, labelSize: 3, labelGap: 2.25 };
  let regionCacheSig = "";
  let geomSig = "";
  let canvas = null, gctx = null, stage = null;
  let cssW = 0, cssH = 0, dpr = 1;
  let ro = null;
  let raf = null;
  let cardEl = null, panelEl = null, noMatchEl = null, footEl = null;
  let pointers = new Map();
  let gesture = null;

  function invalidate() { geomSig = ""; regionCacheSig = ""; }

  function screenPos(key) {
    const p = world.col.get(key);
    if (!p) return null;
    return { x: p.x * cam.k + cam.x, y: p.y * cam.k + cam.y };
  }
  function worldPoint(sx, sy) { return { x: (sx - cam.x) / cam.k, y: (sy - cam.y) / cam.k }; }

  function nodeById(key) { return world.nodes.find(n => n.key === key) || null; }

  function pickNode(sx, sy) {
    if (!world || !world.col) return null;
    const s = graphSettings();
    let best = null, bestD = Infinity;
    for (const n of world.nodes) {
      if (view.visible && !view.visible.has(n.key)) continue;
      const sp = screenPos(n.key);
      if (!sp) continue;
      const d = Math.hypot(sp.x - sx, sp.y - sy);
      const maxD = Math.max(s.nodeSize * cam.k + 10, 16);
      if (d <= maxD && d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  /* ---------------- geometry build ---------------- */
  function buildGeometry() {
    const s = graphSettings();
    const sig = [s.nodeSize, s.labelSize, s.arrowLength, s.edgeWidth, s.labelZoom,
      world.nodes.map(n => n.key).join(","),
      view.visible ? Array.from(view.visible).sort().join(",") : "*"].join("|");
    if (sig === geomSig && labelLines.size) return;
    geomSig = sig;
    worldSizes = {
      nodeR: s.nodeSize,
      labelSize: s.labelSize,
      labelGap: s.labelSize * LABEL_GAP_FACTOR
    };
    labelLines = new Map();
    if (!gctx) return;
    gctx.save();
    gctx.font = `${LABEL_WEIGHT} ${s.labelSize}px ${bodyFont()}`;
    const maxW = s.labelSize * LABEL_WRAP_CHARS;
    for (const n of world.nodes) {
      if (view.visible && !view.visible.has(n.key)) continue;
      labelLines.set(n.key, wrapLabel(n.label, maxW, (t) => gctx.measureText(t).width));
    }
    gctx.restore();
    regionCacheSig = "";
  }
  function bodyFont() {
    try { return getComputedStyle(document.body).fontFamily || "sans-serif"; } catch (e) { return "sans-serif"; }
  }

  /* ---------------- cluster region bitmap (dilate → blur → alpha) ------- */
  function buildRegions() {
    const s = graphSettings();
    regionMeta = [];
    if (!s.regions) { regionCanvas = null; regionRect = null; return; }
    const vis = (key) => !view.visible || view.visible.has(key);
    const members = [];
    for (const c of view.clusters) for (const m of c.members) if (vis(m)) members.push(m);
    if (!members.length) { regionCanvas = null; regionRect = null; return; }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const key of members) {
      const p = world.col.get(key);
      if (!p) continue;
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    if (minX > maxX) { regionCanvas = null; regionRect = null; return; }

    const padWorld = REGION_DILATION + REGION_BLUR * 2;
    const spanNow = Math.max(maxX - minX, maxY - minY);
    const cell = Math.max(spanNow, padWorld * 2) / REGION_BITMAP;
    minX -= padWorld; minY -= padWorld; maxX += padWorld; maxY += padWorld;
    const spanX = maxX - minX, spanY = maxY - minY;
    const bw = Math.max(1, Math.ceil(spanX / cell));
    const bh = Math.max(1, Math.ceil(spanY / cell));
    const rc = document.createElement("canvas");
    rc.width = bw; rc.height = bh;
    const rctx = rc.getContext("2d", { willReadFrequently: true });
    if (!rctx) return;
    const light = CLUSTER_LIGHT[isDark() ? "dark" : "light"].ring;
    rctx.lineCap = "round";
    rctx.lineWidth = Math.max(1, (REGION_DILATION * 2) / cell);

    const clusterOf = new Map();
    view.clusters.forEach((c, ci) => c.members.forEach(k => clusterOf.set(k, ci)));

    view.clusters.forEach((cluster, ci) => {
      const hue = clusterHue(cluster.id);
      const colour = `hsla(${hue}, 65%, ${light}%, 1)`;
      rctx.strokeStyle = colour;
      rctx.fillStyle = colour;
      rctx.beginPath();
      const touched = new Set();
      for (const e of view.edges) {
        if (clusterOf.get(e.from) !== ci || clusterOf.get(e.to) !== ci) continue;
        if (!vis(e.from) || !vis(e.to)) continue;
        const a = world.col.get(e.from), b = world.col.get(e.to);
        if (!a || !b) continue;
        rctx.moveTo((a.x - minX) / cell, (a.y - minY) / cell);
        rctx.lineTo((b.x - minX) / cell, (b.y - minY) / cell);
        touched.add(e.from); touched.add(e.to);
      }
      rctx.stroke();
      const discR = Math.max(1, REGION_DILATION / cell);
      for (const key of cluster.members) {
        if (touched.has(key) || !vis(key)) continue;
        const p = world.col.get(key);
        if (!p) continue;
        rctx.beginPath();
        rctx.arc((p.x - minX) / cell, (p.y - minY) / cell, discR, 0, Math.PI * 2);
        rctx.fill();
      }
    });

    const img = rctx.getImageData(0, 0, bw, bh);
    const n = bw * bh * 4;
    const a = new Float32Array(n), b = new Float32Array(n), tmp = new Float32Array(n);
    for (let i = 0; i < n; i += 4) {
      const al = img.data[i + 3] / 255;
      a[i] = img.data[i] * al; a[i + 1] = img.data[i + 1] * al;
      a[i + 2] = img.data[i + 2] * al; a[i + 3] = img.data[i + 3];
    }
    const blurPx = Math.max(1, Math.round(REGION_BLUR / cell));
    boxBlurRound(a, tmp, b, bw, bh, blurPx);
    boxBlurRound(b, tmp, a, bw, bh, blurPx);
    boxBlurRound(a, tmp, b, bw, bh, blurPx);
    for (let i = 0; i < n; i += 4) {
      const al = b[i + 3];
      if (al <= 0) { img.data[i] = img.data[i + 1] = img.data[i + 2] = img.data[i + 3] = 0; }
      else {
        img.data[i] = Math.round((b[i] / al) * 255);
        img.data[i + 1] = Math.round((b[i + 1] / al) * 255);
        img.data[i + 2] = Math.round((b[i + 2] / al) * 255);
        img.data[i + 3] = Math.round(al * REGION_ALPHA);
      }
    }
    rctx.putImageData(img, 0, 0);
    regionCanvas = rc;
    regionRect = { minX, minY, w: spanX, h: spanY };

    // cluster label anchors + wrapped lines (screen-fixed font)
    const dark = isDark();
    const fontPx = 14;
    if (gctx && s.clusterLabels) {
      gctx.save();
      gctx.font = `${LABEL_WEIGHT} ${fontPx}px ${bodyFont()}`;
      const maxW = REGION_MAX_W;
      view.clusters.forEach(c => {
        let cnt = 0, sx = 0, sy = 0;
        for (const key of c.members) {
          if (!vis(key)) continue;
          const p = world.col.get(key);
          if (!p) continue;
          cnt++; sx += p.x; sy += p.y;
        }
        if (!cnt) return;
        const lines = wrapCapped(c.label, maxW, REGION_MAX_LINES, (t) => gctx.measureText(t).width);
        regionMeta.push({ id: c.id, cx: sx / cnt, cy: sy / cnt, hue: clusterHue(c.id), lines });
      });
      gctx.restore();
    }
  }

  /* ---------------- draw ---------------- */
  function labelAlphaOf(zoomRatio, labelZoom) {
    const span = labelZoom * LABELS_FADE_RATIO;
    return clamp(1 - (zoomRatio - labelZoom) / Math.max(span, 1e-6), 0, 1);
  }

  function draw() {
    if (!canvas || !gctx || !world) return;
    const s = graphSettings();
    if (cssW < 10 || cssH < 10) return;
    const ctx = gctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    if (geomSig === "" || regionCacheSig !== geomSig) {
      buildGeometry();
      if (s.regions) buildRegions();
      regionCacheSig = geomSig;
    }
    buildGeometry();

    const nodeHex = tokenHex("--accent", "#3f3ac7");
    const edgeHex = tokenHex("--muted", "#76767f");
    const labelHex = tokenHex("--muted", "#76767f");
    const strongHex = tokenHex("--ink", "#17171a");
    const light = CLUSTER_LIGHT[isDark() ? "dark" : "light"];

    ctx.setTransform(dpr * cam.k, 0, 0, dpr * cam.k, dpr * cam.x, dpr * cam.y);
    const ratio = kFit > 0 ? kFit / cam.k : 1;
    const nodeAlpha = labelAlphaOf(ratio, s.labelZoom);
    const clusterAlpha = 1 - nodeAlpha;
    const vis = (key) => !view.visible || view.visible.has(key);
    const { nodeR, labelSize, labelGap } = worldSizes;

    // 1. cluster regions
    if (s.regions && regionCanvas && regionRect) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(regionCanvas, regionRect.minX, regionRect.minY, regionRect.w, regionRect.h);
    }

    // 2. edges: shafts + arrowheads (edges hidden entirely at width 0)
    if (s.edgeWidth > 0) {
      const arrowLen = s.arrowLength;
      ctx.strokeStyle = edgeHex;
      ctx.fillStyle = edgeHex;
      ctx.lineWidth = s.edgeWidth / cam.k;   // constant on screen
      ctx.lineCap = "round";
      for (const e of view.edges) {
        if (!vis(e.from) || !vis(e.to)) continue;
        const a = world.col.get(e.from), b = world.col.get(e.to);
        if (!a || !b) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len < 1e-6) continue;
        const ux = dx / len, uy = dy / len;
        const tip = { x: b.x - ux * nodeR, y: b.y - uy * nodeR };
        const base = { x: tip.x - ux * arrowLen, y: tip.y - uy * arrowLen };
        ctx.beginPath();
        ctx.moveTo(a.x + ux * nodeR, a.y + uy * nodeR);
        ctx.lineTo(base.x, base.y);
        ctx.stroke();
        if (arrowLen > 0.05) {
          const halfW = 0.4 * arrowLen;
          ctx.beginPath();
          ctx.moveTo(tip.x, tip.y);
          ctx.lineTo(base.x - uy * halfW, base.y + ux * halfW);
          ctx.lineTo(base.x + uy * halfW, base.y - ux * halfW);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // 3. nodes
    ctx.fillStyle = nodeHex;
    for (const n of world.nodes) {
      if (!vis(n.key)) continue;
      const p = world.col.get(n.key);
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, nodeR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. node labels (zoom-gated, wrapped, centred under the disc)
    if (nodeAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = nodeAlpha;
      ctx.fillStyle = labelHex;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.font = `${LABEL_WEIGHT} ${labelSize}px ${bodyFont()}`;
      for (const n of world.nodes) {
        if (!vis(n.key)) continue;
        const p = world.col.get(n.key);
        const lines = labelLines.get(n.key);
        if (!p || !lines) continue;
        const top = p.y + nodeR + labelGap;
        lines.forEach((line, i) => ctx.fillText(line, p.x, top + i * labelSize * LABEL_LINE_HEIGHT));
      }
      ctx.restore();
    }

    // 5. selected node: glow halo + brightened name (hover equivalent)
    if (selectedKey && vis(selectedKey)) {
      const p = world.col.get(selectedKey);
      if (p) {
        const outer = nodeR * GLOW_SCALE;
        const grad = ctx.createRadialGradient(p.x, p.y, nodeR, p.x, p.y, outer);
        grad.addColorStop(0, rgbaFromHex(nodeHex, GLOW_ALPHA));
        grad.addColorStop(1, rgbaFromHex(nodeHex, 0));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, outer, 0, Math.PI * 2);
        ctx.arc(p.x, p.y, nodeR, 0, Math.PI * 2, true);
        ctx.fill("evenodd");
        const lines = labelLines.get(selectedKey) || [];
        ctx.fillStyle = strongHex;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.font = `${LABEL_WEIGHT} ${labelSize}px ${bodyFont()}`;
        const top = p.y + nodeR + labelGap;
        lines.forEach((line, i) => ctx.fillText(line, p.x, top + i * labelSize * LABEL_LINE_HEIGHT));
      }
    }

    // 6. cluster region labels — topmost, screen-fixed, inverse-gated
    if (s.clusterLabels && clusterAlpha > 0.01 && regionMeta.length) {
      ctx.save();
      ctx.globalAlpha = clusterAlpha;
      const screenFont = 14;
      ctx.font = `${LABEL_WEIGHT} ${screenFont / cam.k}px ${bodyFont()}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const lineH = (screenFont * REGION_LINE_H) / cam.k;
      const maxWWorld = REGION_MAX_W / cam.k;
      for (const rm of regionMeta) {
        ctx.fillStyle = `hsla(${rm.hue}, 55%, ${light.label}%, 0.85)`;
        // re-wrap at the current zoom so the screen-fixed wrap width holds
        const lines = wrapCapped(rm.lines.map(l => l.replace(/…$/, "")).join(""), maxWWorld, REGION_MAX_LINES, (t) => {
          // measure at world font size
          return t.length * (screenFont / cam.k) * 0.98;
        });
        const first = (-(lines.length - 1) / 2) * lineH;
        lines.forEach((line, i) => ctx.fillText(line, rm.cx, rm.cy + first + i * lineH));
      }
      ctx.restore();
    }
  }

  function scheduleDraw() {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = null; try { draw(); } catch (e) {} });
  }

  /* ---------------- sizing / camera ---------------- */
  function syncSize() {
    if (!canvas) return;
    const rect = stage.getBoundingClientRect();
    cssW = Math.max(0, Math.round(rect.width));
    cssH = Math.max(0, Math.round(rect.height));
    dpr = Math.min(3, window.devicePixelRatio || 1);
    const bw = Math.max(1, Math.round(cssW * dpr)), bh = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
  }
  function worldBBox() {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of world.nodes) {
      const p = world.col.get(n.key);
      if (!p) continue;
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    if (minX > maxX) return { minX: -10, maxX: 10, minY: -10, maxY: 10 };
    const pad = 7;
    return { minX: minX - pad, maxX: maxX + pad, minY: minY - pad, maxY: maxY + pad };
  }
  function fit() {
    if (!world || !canvas) return;
    syncSize();
    if (cssW < 10 || cssH < 10) return;
    const t = fitTransform(worldBBox(), cssW, cssH, 26);
    cam = { k: t.k, x: t.x, y: t.y };
    kFit = t.k;
    fitCam = { k: t.k, x: t.x, y: t.y };
    hasFit = true;
  }

  /* ---------------- card / panel ---------------- */
  function dismissCard() {
    if (!selectedKey && (!cardEl || cardEl.classList.contains("hidden"))) return;
    selectedKey = null;
    if (cardEl) { cardEl.classList.add("hidden"); cardEl.innerHTML = ""; }
    scheduleDraw();
  }

  function selectNode(key, opts) {
    if (!nodeById(key)) return;
    if (!opts || !opts.keepCamera) {
      const p = screenPos(key);
      if (p && (p.x < 6 || p.y < 6 || p.x > cssW - 6 || p.y > cssH - 6)) {
        const wp = world.col.get(key);
        cam.x = cssW / 2 - wp.x * cam.k;
        cam.y = cssH / 2 - wp.y * cam.k;
      }
    }
    selectedKey = key;
    renderCard();
    draw();
  }

  function renderCard() {
    if (!cardEl || !selectedKey) return;
    const n = nodeById(selectedKey);
    if (!n) { dismissCard(); return; }
    const hue = n.hue;
    cardEl.innerHTML = `
      <div class="g2-card-name">${renderMarkdown(n.label).replace(/^<p>|<\/p>$/g, "")}</div>
      ${n.statement ? `<div class="g2-card-stmt">${renderMarkdown(n.statement).replace(/^<p>|<\/p>$/g, "")}</div>` : ""}
      <div class="g2-card-label">来源会话</div>
      <button type="button" class="g2-card-src" data-session="${esc(n.session)}">
        <i style="background:hsl(${hue}, 65%, 52%)"></i><span>${esc(n.sessionTitle)}</span>
      </button>`;
    const btn = $(".g2-card-src", cardEl);
    if (btn) btn.onclick = () => {
      const sid = btn.dataset.session;
      if (ctx.getSession && ctx.getSession(sid)) openSession(sid);
    };
    cardEl.classList.remove("hidden");
    placeCard();
  }

  function placeCard() {
    if (!cardEl || !selectedKey || !stage) return;
    const p = screenPos(selectedKey);
    if (!p) return;
    const margin = 8, gap = 14;
    const cw = cardEl.offsetWidth || Math.min(300, cssW - 16);
    const ch = cardEl.offsetHeight || 90;
    let left = clamp(p.x - cw / 2, margin, Math.max(margin, cssW - cw - margin));
    let top = p.y + gap;
    if (top + ch > cssH - margin) top = Math.max(margin, p.y - gap - ch);
    cardEl.style.left = left + "px";
    cardEl.style.top = top + "px";
  }

  function openPanel() {
    if (!panelEl) return;
    panelOpen = true;
    panelEl.classList.remove("hidden");
    renderPanel();
  }
  function closePanel() {
    panelOpen = false;
    if (panelEl) panelEl.classList.add("hidden");
  }
  function renderPanel() {
    if (!panelEl) return;
    const s = graphSettings();
    const row = (label, key, min, max, step, display) => `
      <div class="g2-set-row">
        <div class="g2-set-head"><span>${label}</span><b data-val="${key}">${display}</b></div>
        <input type="range" min="${min}" max="${max}" step="${step}" value="${s[key]}" data-set="${key}" aria-label="${label}">
      </div>`;
    const zoomFactor = 1 / s.labelZoom;
    panelEl.innerHTML = `
      <div class="g2-set-title">显示设置</div>
      ${row("节点大小", "nodeSize", 0.5, 4, 0.1, s.nodeSize.toFixed(1))}
      ${row("连线粗细", "edgeWidth", 0, 3, 0.2, s.edgeWidth.toFixed(1))}
      ${row("箭头大小", "arrowLength", 0, 6, 0.2, s.arrowLength.toFixed(1))}
      ${row("标签大小", "labelSize", 1, 6, 0.1, s.labelSize.toFixed(1))}
      ${row("放大到此倍数显示节点名", "labelZoom", 1 / 6, 1 / 0.125, 1 / (1 / 6) - 1, "≤ " + 0)}
      <div class="g2-set-row">
        <label class="g2-set-toggle"><span>区域背景色</span><input type="checkbox" data-toggle="regions" ${s.regions ? "checked" : ""}></label>
        <label class="g2-set-toggle"><span>区域名称</span><input type="checkbox" data-toggle="clusterLabels" ${s.clusterLabels ? "checked" : ""}></label>
      </div>
      <div class="g2-set-foot"><button type="button" class="g2-set-reset" id="g2SetReset">恢复默认</button></div>`;

    // label-zoom slider is inverted (1/labelZoom = zoom factor)
    const zoomInput = $('input[data-set="labelZoom"]', panelEl);
    if (zoomInput) {
      zoomInput.min = "0.7"; zoomInput.max = "5"; zoomInput.step = "0.1";
      zoomInput.value = String(Math.min(5, Math.max(0.7, 1 / s.labelZoom)));
      zoomInput.dataset.set = "labelZoomInv";
      const val = $('[data-val="labelZoom"]', panelEl);
      if (val) val.textContent = "≥ " + zoomFactor.toFixed(1) + "×";
    }
    $$('input[type="range"]', panelEl).forEach(inp => {
      inp.oninput = () => {
        const key = inp.dataset.set;
        if (key === "labelZoomInv") {
          const factor = clamp(parseFloat(inp.value) || 2, 0.7, 5);
          setGraphSetting("labelZoom", 1 / factor);
          const val = $('[data-val="labelZoom"]', panelEl);
          if (val) val.textContent = "≥ " + factor.toFixed(1) + "×";
        } else {
          const v = parseFloat(inp.value);
          if (!Number.isFinite(v)) return;
          setGraphSetting(key, v);
          const val = $('[data-val="' + key + '"]', panelEl);
          if (val) val.textContent = v.toFixed(1);
        }
        invalidate();
        scheduleDraw();
        updateMeta();
      };
    });
    $$('input[data-toggle]', panelEl).forEach(cb => {
      cb.onchange = () => {
        setGraphSetting(cb.dataset.toggle, cb.checked);
        invalidate();
        scheduleDraw();
      };
    });
    const rst = $("#g2SetReset", panelEl);
    if (rst) rst.onclick = () => {
      State.graphSettings = Object.assign({}, DEFAULT_GRAPH_SETTINGS);
      save();
      invalidate();
      renderPanel();
      scheduleDraw();
    };
  }

  /* ---------------- chrome helpers ---------------- */
  function updateMeta() {
    if (!footEl || !world) return;
    const s = graphSettings();
    const visN = view.visible ? world.nodes.filter(n => view.visible.has(n.key)).length : world.nodes.length;
    const total = world.nodes.length;
    const edgeN = world.edges.length;
    const showZoom = "缩放 " + Math.round((cam.k / Math.max(kFit, 1e-6)) * 100) / 100 + "×";
    footEl.textContent = `${visN === total ? total : visN + " / " + total} 个概念 · ${edgeN} 条依赖 · ${showZoom}`;
    if (noMatchEl) noMatchEl.classList.toggle("hidden", !(view.visible && visN === 0));
  }

  function updateFilters(world) {
    const gh = $("#g2Filters");
    if (!gh) return;
    const all = allWorld();
    const chips = [{ id: "all", title: "全部", hue: null }].concat(
      all.clusters.map(c => ({ id: c.id, title: c.label, hue: c.hue }))
    );
    gh.innerHTML = chips.map(c =>
      `<button type="button" class="g2-chip-filter ${graphFilter === c.id ? "on" : ""}" data-f="${esc(c.id)}">
        ${c.hue == null ? "" : `<i style="background:hsl(${c.hue}, 65%, 52%)"></i>`}<span>${esc(c.title)}</span></button>`
    ).join("");
    $$("[data-f]", gh).forEach(b => {
      b.onclick = () => {
        const id = b.dataset.f;
        if (graphFilter === id) return;
        graphFilter = id;
        render();
      };
    });
  }

  function applySearch() {
    if (!world) return;
    view.visible = visibleSet(world);
    view.edges = world.edges;
    invalidate();
    if (selectedKey && view.visible && !view.visible.has(selectedKey)) dismissCard();
    const clearBtn = $("#g2Clear");
    if (clearBtn) clearBtn.classList.toggle("hidden", !graphQuery);
    updateMeta();
    scheduleDraw();
  }

  /* ---------------- chains overlay ---------------- */
  function chainRows(world, query) {
    const q = String(query || "").trim().toLowerCase();
    const byKey = new Map(world.nodes.map(n => [n.key, n]));
    const incoming = new Map();
    world.edges.forEach(e => {
      if (!incoming.has(e.to)) incoming.set(e.to, []);
      incoming.get(e.to).push(e.from);
    });
    const out = [];
    for (const cluster of world.clusters) {
      const bySession = world.nodes.filter(n => n.session === cluster.id);
      const rows = bySession.map(n => {
        const pre = (incoming.get(n.key) || []).map(k => byKey.get(k)).filter(Boolean);
        const chips = pre.map(p => p.label).concat([n.label]);
        const hay = chips.join(" ").toLowerCase();
        if (q && !hay.includes(q)) return null;
        return { key: n.key, premises: pre.map(p => ({ key: p.key, label: p.label })), conclusion: { key: n.key, label: n.label } };
      }).filter(Boolean);
      if (rows.length) out.push({ cluster, rows });
    }
    return out;
  }

  function renderChains() {
    const body = $("#g2ChainsBody");
    const input = $("#g2ChainSearch");
    if (!body) return;
    const w = collectWorld();
    const groups = chainRows(w, input ? input.value : "");
    if (!groups.length) {
      body.innerHTML = `<div class="g2-chains-empty">${input && input.value.trim() ? "没有匹配的推理链。" : "还没有沉淀下概念。"}</div>`;
      return;
    }
    body.innerHTML = groups.map(g => `
      <div class="g2-chain-group">
        <div class="g2-chain-head"><i style="background:hsl(${g.cluster.hue}, 65%, 52%)"></i><span>${esc(g.cluster.label)}</span><em>${g.rows.length}</em></div>
        ${g.rows.map(r => {
          const parts = [];
          r.premises.forEach((p, i) => {
            if (i > 0) parts.push(`<span class="g2-logic">∧</span>`);
            parts.push(`<button type="button" class="g2-prop" data-node="${esc(p.key)}">${esc(p.label)}</button>`);
          });
          if (r.premises.length) parts.push(`<span class="g2-logic">⟹</span>`);
          parts.push(`<button type="button" class="g2-prop g2-prop-concl" data-node="${esc(r.conclusion.key)}">${esc(r.conclusion.label)}</button>`);
          return `<div class="g2-chain-row">${parts.join("")}</div>`;
        }).join("")}
      </div>`).join("");
    $$("[data-node]", body).forEach(b => {
      b.onclick = (e) => {
        e.stopPropagation();
        pickFromChain(b.dataset.node);
      };
    });
  }

  function pickFromChain(key) {
    closeChains();
    if (!world) return;
    // make sure the node is in the current filtered world & not hidden by search
    if (!world.col.has(key)) {
      graphFilter = "all";
      render();
    }
    const n = nodeById(key);
    if (!n) return;
    if (view.visible && !view.visible.has(key)) {
      graphQuery = "";
      const inp = $("#g2Search");
      if (inp) inp.value = "";
      applySearch();
    }
    selectNode(key);
  }

  function openChains() {
    if (!world || !world.nodes.length) return;
    overlayOpen = true;
    const ov = $("#g2ChainsOverlay");
    if (!ov) return;
    ov.classList.remove("hidden");
    const input = $("#g2ChainSearch");
    if (input) input.value = "";
    renderChains();
    if (input) {
      input.oninput = () => renderChains();
    }
  }
  function closeChains() {
    overlayOpen = false;
    const ov = $("#g2ChainsOverlay");
    if (ov) ov.classList.add("hidden");
  }

  /* ---------------- canvas interaction ---------------- */
  function bindCanvas() {
    canvas.addEventListener("pointerdown", (e) => {
      if (panelOpen) closePanel();
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        gesture = { mode: "pan", x: e.clientX, y: e.clientY, camX: cam.x, camY: cam.y, moved: false };
      } else if (pointers.size === 2) {
        const pts = Array.from(pointers.values());
        const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
        const rect = canvas.getBoundingClientRect();
        const lx = mx - rect.left, ly = my - rect.top;
        const wpt = worldPoint(lx, ly);
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
        gesture = { mode: "pinch", dist, k: cam.k, wx: wpt.x, wy: wpt.y };
        if (selectedKey) dismissCard();
      }
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!pointers.has(e.pointerId) || !gesture) return;
      const p = pointers.get(e.pointerId);
      p.x = e.clientX; p.y = e.clientY;
      if (gesture.mode === "pan" && pointers.size === 1) {
        if (Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y) > 4) gesture.moved = true;
        if (gesture.moved) {
          cam.x = gesture.camX + (e.clientX - gesture.x);
          cam.y = gesture.camY + (e.clientY - gesture.y);
          if (selectedKey) dismissCard();
          scheduleDraw(); updateMeta();
        }
      } else if (gesture.mode === "pinch" && pointers.size >= 2) {
        const pts = Array.from(pointers.values());
        const mx = (pts[0].x + pts[1].x) / 2, my = (pts[0].y + pts[1].y) / 2;
        const rect = canvas.getBoundingClientRect();
        const lx = mx - rect.left, ly = my - rect.top;
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
        const k = clamp(gesture.k * (dist / gesture.dist), 0.02, 40);
        cam.k = k;
        cam.x = lx - gesture.wx * k;
        cam.y = ly - gesture.wy * k;
        if (selectedKey) dismissCard();
        scheduleDraw(); updateMeta();
      }
    });
    const endPointer = (e) => {
      if (!pointers.has(e.pointerId)) return;
      const wasTap = gesture && gesture.mode === "pan" && !gesture.moved && pointers.size === 1;
      const tapX = e.clientX, tapY = e.clientY;
      pointers.delete(e.pointerId);
      try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
      if (pointers.size === 0) {
        gesture = null;
        if (wasTap && e.type === "pointerup") handleTap(tapX, tapY);
      } else if (pointers.size === 1) {
        const p = Array.from(pointers.values())[0];
        gesture = { mode: "pan", x: p.x, y: p.y, camX: cam.x, camY: cam.y, moved: true };
      }
    };
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const lx = e.clientX - rect.left, ly = e.clientY - rect.top;
      const wpt = worldPoint(lx, ly);
      const nextK = clamp(cam.k * Math.exp(-e.deltaY * 0.0015), 0.02, 40);
      cam.k = nextK;
      cam.x = lx - wpt.x * nextK;
      cam.y = ly - wpt.y * nextK;
      if (selectedKey) dismissCard();
      if (panelOpen) closePanel();
      scheduleDraw(); updateMeta();
    }, { passive: false });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  function handleTap(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left, sy = clientY - rect.top;
    const n = pickNode(sx, sy);
    if (n) selectNode(n.key);
    else dismissCard();
  }

  /* ---------------- screen ---------------- */
  function cleanup() {
    if (ro) { try { ro.disconnect(); } catch (_) {} ro = null; }
    if (raf) { cancelAnimationFrame(raf); raf = null; }
    canvas = null; gctx = null; stage = null; cardEl = null; panelEl = null; noMatchEl = null; footEl = null;
    pointers.clear(); gesture = null;
    hasFit = false; fitCam = null;
    closeChains(); panelOpen = false;
  }

  function renderEmpty() {
    setHeader("知识图谱", "概念的依赖结构", Plugins.featureOn("flashcards")
      ? { action: { label: "闪卡复习", onClick: () => showView("review") } } : {});
    main.innerHTML = `
      <div class="g2-screen">
        <div class="g2-empty">
          <svg class="g2-empty-icon" viewBox="0 0 24 24"><circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="7" r="2.2"/><circle cx="12" cy="18" r="2.2"/><path d="M8 6.7l7.9.3M7.3 8.1l3.7 8.1M16.5 9.1l-3.4 7.2"/></svg>
          <div class="g2-empty-title">知识图谱</div>
          <div class="g2-empty-sub">开始一段学习后，这里会长出你的知识结构。<br>上完一段课后，概念会沉淀成节点与依赖。</div>
        </div>
      </div>`;
  }

  function render() {
    cleanup();
    setHeader("知识图谱", "概念的依赖结构", Plugins.featureOn("flashcards")
      ? { action: { label: "闪卡复习", onClick: () => showView("review") } } : {});
    main.classList.add("graph-on");
    const all = allWorld();
    if (!all.nodes.length) { renderEmpty(); return; }
    if (graphFilter !== "all" && !all.clusters.some(c => c.id === graphFilter)) graphFilter = "all";

    world = collectWorld();
    world.col = ensureLayout(world);
    view.nodes = world.nodes;
    view.edges = world.edges;
    view.clusters = world.clusters;
    view.visible = visibleSet(world);
    selectedKey = null;
    invalidate();
    labelLines = new Map();

    main.innerHTML = `
      <div class="g2-screen">
        <div class="g2-top">
          <div class="g2-search">
            <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>
            <input id="g2Search" type="search" placeholder="搜索节点…" spellcheck="false" autocomplete="off" aria-label="搜索节点">
            <button type="button" id="g2Clear" class="g2-clear hidden" aria-label="清除搜索">×</button>
          </div>
          <button type="button" class="g2-tool" id="g2ChainsBtn" aria-label="所有推理链">
            <svg viewBox="0 0 24 24"><path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1.3"/><circle cx="4" cy="12" r="1.3"/><circle cx="4" cy="18" r="1.3"/></svg>
            <span>链</span>
          </button>
          <button type="button" class="g2-tool" id="g2SettingsBtn" aria-label="显示设置">
            <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.1"/><path d="M19.1 14.9a1.6 1.6 0 0 0 .32 1.77l.06.06a1.9 1.9 0 1 1-2.69 2.69l-.06-.06a1.6 1.6 0 0 0-1.77-.32 1.6 1.6 0 0 0-.97 1.47V21a1.9 1.9 0 1 1-3.8 0v-.1a1.6 1.6 0 0 0-1.04-1.47 1.6 1.6 0 0 0-1.77.32l-.06.06a1.9 1.9 0 1 1-2.69-2.69l.06-.06a1.6 1.6 0 0 0 .32-1.77 1.6 1.6 0 0 0-1.47-.97H3a1.9 1.9 0 1 1 0-3.8h.1a1.6 1.6 0 0 0 1.47-1.04 1.6 1.6 0 0 0-.32-1.77l-.06-.06a1.9 1.9 0 1 1 2.69-2.69l.06.06a1.6 1.6 0 0 0 1.77.32H9a1.6 1.6 0 0 0 .97-1.47V3a1.9 1.9 0 1 1 3.8 0v.1a1.6 1.6 0 0 0 .97 1.47 1.6 1.6 0 0 0 1.77-.32l.06-.06a1.9 1.9 0 1 1 2.69 2.69l-.06.06a1.6 1.6 0 0 0-.32 1.77V9a1.6 1.6 0 0 0 1.47.97H21a1.9 1.9 0 1 1 0 3.8h-.1a1.6 1.6 0 0 0-1.47.97z"/></svg>
          </button>
        </div>
        <div class="g2-filters" id="g2Filters"></div>
        <div class="g2-stage" id="g2Stage">
          <canvas id="g2Canvas" aria-label="知识图谱画布"></canvas>
          <div class="g2-help" id="g2Help">双指放大显示节点名 · 拖动平移 · 点节点看详情</div>
          <button type="button" class="g2-fit" id="g2FitBtn" aria-label="适应画布">适应</button>
          <div class="g2-nomatch hidden" id="g2NoMatch">没有匹配的节点</div>
          <div class="g2-card hidden" id="g2Card"></div>
          <div class="g2-settings hidden" id="g2Panel"></div>
        </div>
        <div class="g2-foot" id="g2Foot"></div>
        <div class="g2-chains hidden" id="g2ChainsOverlay">
          <div class="g2-chains-head">
            <button type="button" class="g2-tool" id="g2ChainsClose" aria-label="关闭">←</button>
            <div class="g2-chains-title">所有推理链</div>
            <div class="g2-search g2-chains-search">
              <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>
              <input id="g2ChainSearch" type="search" placeholder="搜索推理链…" spellcheck="false" autocomplete="off" aria-label="搜索推理链">
            </div>
          </div>
          <div class="g2-chains-body" id="g2ChainsBody"></div>
        </div>
      </div>`;

    stage = $("#g2Stage");
    canvas = $("#g2Canvas");
    cardEl = $("#g2Card");
    panelEl = $("#g2Panel");
    noMatchEl = $("#g2NoMatch");
    footEl = $("#g2Foot");
    gctx = canvas.getContext("2d");

    updateFilters(world);
    bindCanvas();

    const search = $("#g2Search");
    search.value = graphQuery;
    const clearBtn = $("#g2Clear");
    clearBtn.classList.toggle("hidden", !graphQuery);
    search.oninput = () => { graphQuery = search.value; applySearch(); };
    clearBtn.onclick = () => { graphQuery = ""; search.value = ""; applySearch(); search.focus(); };

    $("#g2ChainsBtn").onclick = openChains;
    $("#g2ChainsClose").onclick = closeChains;

    const setBtn = $("#g2SettingsBtn");
    setBtn.onclick = (e) => {
      e.stopPropagation();
      if (panelOpen) closePanel(); else openPanel();
    };
    const fitBtn = $("#g2FitBtn");
    fitBtn.onclick = () => { fit(); dismissCard(); draw(); updateMeta(); };

    $('#g2Stage').addEventListener("pointerdown", (e) => {
      if (e.target === stage || e.target === canvas) {
        if (panelOpen) closePanel();
        if (selectedKey) dismissCard();
      }
    }, true);

    ro = new ResizeObserver(() => {
      if (!canvas) return;
      const atFit = hasFit && fitCam && Math.abs(cam.k - fitCam.k) < 1e-4 &&
        Math.abs(cam.x - fitCam.x) < 0.5 && Math.abs(cam.y - fitCam.y) < 0.5;
      syncSize();
      if ((!hasFit || atFit) && world) fit();
      draw();
    });
    ro.observe(stage);

    // initial fit after layout settles
    requestAnimationFrame(() => {
      if (!canvas) return;
      fit();
      updateMeta();
      draw();
    });
  }

  /* ---------------- debug / test hook ---------------- */
  function info() {
    if (!canvas || !world) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      nodes: world.nodes.map(n => {
        const sp = screenPos(n.key);
        return { key: n.key, id: n.id, label: n.label, session: n.session, screenX: sp ? sp.x : null, screenY: sp ? sp.y : null };
      }),
      edges: world.edges.map(e => ({ from: e.from, to: e.to })),
      clusters: view.clusters.map(c => ({ id: c.id, label: c.label, hue: c.hue })),
      camera: { k: cam.k, x: cam.x, y: cam.y },
      kFit,
      cssW, cssH,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      selected: selectedKey,
      cardOpen: !!(cardEl && !cardEl.classList.contains("hidden")),
      panelOpen,
      overlayOpen,
      overlayRows: $$(".g2-chain-row").length,
      visibleCount: view.visible ? world.nodes.filter(n => view.visible.has(n.key)).length : world.nodes.length,
      noMatch: !!(noMatchEl && !noMatchEl.classList.contains("hidden"))
    };
  }

  function back() {
    if (overlayOpen) { closeChains(); return true; }
    if (panelOpen) { closePanel(); return true; }
    if (selectedKey) { dismissCard(); return true; }
    return false;
  }

  const api = { render, cleanup, back, info, fit: () => { fit(); dismissCard(); draw(); updateMeta(); } };
  window.__lhGraph = api;
  return api;
};
