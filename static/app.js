import { SEED_INGREDIENTS, SEED_PROTEIN, EMOJI_LIBRARY, MEAL_TYPES, EXERCISES } from "./data.js";

/* ═══════════════════════════ utilities ═══════════════════════════ */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const nf = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const fmt = (n) => nf.format(Math.round(n || 0));
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

const dateKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parseKey = (k) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (k, n) => {
  const d = parseKey(k);
  d.setDate(d.getDate() + n);
  return dateKey(d);
};
const todayKey = () => dateKey(new Date());

const UNIT = {
  g: { short: "g", per: "100 g", div: 100, step: 1 },
  ml: { short: "ml", per: "100 ml", div: 100, step: 1 },
  pc: { short: "pc", per: "piece", div: 1, step: 0.5 },
};
/* How an ingredient (or a logged item, which snapshots it) can be measured.
   "base" is its own unit (g / ml / piece); "alt" is the optional portion
   (pieces, slices, tbsp… for weighed foods; grams for piece foods). */
function measuresOf(x) {
  const k = Number(x.kcal ?? x.kcalPer) || 0;
  const pr = proteinOf(x), pq = pr ?? 0; // protein, same basis as kcal (null = unknown)
  const p = x.portion, size = Number(p?.size) || 0;
  if (x.unit === "pc") {
    const base = { id: "base", label: p?.name || "piece", k, pr: pq, step: 0.5, portion: true };
    return size > 0 ? [base, { id: "alt", label: "g", k: k / size, pr: pq / size, step: 1 }] : [base];
  }
  const base = { id: "base", label: x.unit, k: k / 100, pr: pq / 100, step: 1 };
  return size > 0
    ? [base, { id: "alt", label: p.name || "piece", k: (k * size) / 100, pr: (pq * size) / 100, step: 0.5, portion: true }]
    : [base];
}
/* Protein in g per 100 g/ml (or per piece) for an ingredient (.protein) or a logged item (.proteinPer). */
function proteinOf(x) {
  const v = "protein" in x ? x.protein : x.proteinPer;
  return v === null || v === undefined || v === "" || !(Number(v) >= 0) ? null : Number(v);
}
const measureOf = (it) => {
  const ms = measuresOf(it);
  return ms.find((m) => m.id === (it.as || "base")) || ms[0];
};
const itemKcal = (it) => (Number(it.qty) || 0) * measureOf(it).k;
const itemProtein = (it) => (Number(it.qty) || 0) * measureOf(it).pr;
/* "6.3 g" · "24 g": a decimal only for small amounts */
const fmtP = (g) => `${(g || 0) < 9.95 ? nf1.format(Math.round((g || 0) * 10) / 10) : fmt(g)} g`;
const UNCOUNTABLE = new Set(["g", "ml", "pc", "tbsp", "tsp", "kg", "oz"]);
function plural(word, n) {
  if (n === 1 || UNCOUNTABLE.has(word) || !/^[a-z]+$/i.test(word)) return word;
  if (/(s|x|ch|sh)$/i.test(word)) return word + "es";
  if (/[^aeiou]y$/i.test(word)) return word.slice(0, -1) + "ies";
  return word + "s";
}
const qtyLabel = (it) => {
  const m = measureOf(it);
  return `${nf1.format(it.qty)} ${m.portion ? plural(m.label, Number(it.qty)) : m.label}`;
};
/* "579 kcal / 100 g · 1 almond = 1.2 g" */
function perText(x, html = false) {
  const k = Number(x.kcal ?? x.kcalPer) || 0;
  const b = (v) => (html ? `<b>${v}</b>` : v);
  const p = x.portion, size = Number(p?.size) || 0;
  if (x.unit === "pc") {
    const name = esc(p?.name || "piece");
    return `${b(nf1.format(k))} kcal / ${name}${size ? ` · ${nf1.format(size)} g each` : ""}`;
  }
  return `${b(nf1.format(k))} kcal / 100 ${x.unit}${size ? ` · 1 ${esc(p.name || "piece")} = ${nf1.format(size)} ${x.unit}` : ""}`;
}
const roundTo = (v, step) => Math.round(v / step) * step;
const mealKcal = (m) => (m.mode === "quick" ? Number(m.kcal) || 0 : (m.items || []).reduce((s, it) => s + itemKcal(it), 0));
const mealProtein = (m) => (m.mode === "quick" ? Number(m.protein) || 0 : (m.items || []).reduce((s, it) => s + itemProtein(it), 0));
/* true when part of the protein is unknown (an ingredient without a value, or a quick meal without one) */
const proteinMissing = (m) => (m.mode === "quick" ? proteinOf({ protein: m.protein }) === null : (m.items || []).some((it) => proteinOf(it) === null));
const typeOf = (id) => MEAL_TYPES.find((t) => t.id === id) || MEAL_TYPES[0];
const firstGrapheme = (s) => {
  s = (s || "").trim();
  if (!s) return "";
  if (window.Intl?.Segmenter) {
    const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(s)[Symbol.iterator]().next();
    return seg.value?.segment || "";
  }
  return [...s][0];
};

/* Tile tint: sample the emoji's own colours so every icon sits on a matching pastel. */
const hueCache = new Map();
function hueOf(emoji) {
  if (hueCache.has(emoji)) return hueCache.get(emoji);
  let hue = 30;
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 24;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.font = "20px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(emoji, 12, 13);
    const d = ctx.getImageData(0, 0, 24, 24).data;
    let x = 0, y = 0, w = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
      const max = Math.max(r, g, b), min = Math.min(r, g, b), sat = max - min;
      if (sat < 0.18) continue;
      let h;
      if (max === r) h = ((g - b) / sat) % 6;
      else if (max === g) h = (b - r) / sat + 2;
      else h = (r - g) / sat + 4;
      h *= 60;
      const rad = (h * Math.PI) / 180;
      x += Math.cos(rad) * sat;
      y += Math.sin(rad) * sat;
      w += sat;
    }
    if (w > 0) hue = Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
    else {
      let h = 0;
      for (const ch of emoji) h = (h * 31 + ch.codePointAt(0)) % 360;
      hue = h;
    }
  } catch {
    /* canvas unavailable – keep default */
  }
  hueCache.set(emoji, hue);
  return hue;
}
const tint = (emoji) => `--h:${hueOf(emoji)}`;

/* ═══════════════════════════ state & persistence ═══════════════════════════ */

const LS_KEY = "kcal.state.v1";
const LS_THEME = "kcal.theme";
let state = null;
let backend = "server"; // "server" | "local"
let saveTimer = null;
// Set when running inside kcal.app (the native macOS window).
// Set inside kcal.exe (Windows), which provides window.kcalHost.
const host = window.kcalHost || null;
const mac = window.webkit?.messageHandlers?.kcal || null;
const native = mac || (host ? { postMessage: (m) => host.post(m) } : null);
const nativeStore = window.webkit?.messageHandlers?.store || (host ? { postMessage: (data) => host.save(data) } : null);
if (native) {
  // send page errors to ~/Library/Logs/kcal.log
  const report = (msg) => native.postMessage({ type: "log", msg: String(msg).slice(0, 2000) });
  window.addEventListener("error", (e) => report(`error: ${e.message} (${e.filename}:${e.lineno})`));
  window.addEventListener("unhandledrejection", (e) => report(`unhandled: ${e.reason?.stack || e.reason}`));
}

function freshState() {
  return {
    version: 3,
    settings: { goal: 2000, weight: null },
    body: {},
    weights: {},
    savedMeals: [],
    ingredients: SEED_INGREDIENTS.map(([name, icon, unit, kcal, portion]) => ({
      id: uid(), name, icon, unit, kcal, protein: SEED_PROTEIN[name] ?? null,
      portion: portion ? { name: portion[0], size: portion[1] } : null, custom: false,
    })),
    days: {},
  };
}

function normalize(s) {
  if (!s || typeof s !== "object") return freshState();
  s.version ??= 1;
  s.settings ??= {};
  s.settings.goal = Number(s.settings.goal) || 2000;
  s.settings.weight = Number(s.settings.weight) || null;
  // body profile & weigh-ins (added with the Body view)
  const b = (s.body = s.body && typeof s.body === "object" ? s.body : {});
  b.sex = b.sex === "f" || b.sex === "m" ? b.sex : null;
  b.age = Number(b.age) || null;
  b.height = Number(b.height) || null;
  b.activity = [1.2, 1.375, 1.55, 1.725].includes(Number(b.activity)) ? Number(b.activity) : 1.2;
  b.paceDays = clamp(Math.round(Number(b.paceDays) || 30), 7, 365);
  b.target = Number(b.target) || null;
  s.weights = s.weights && typeof s.weights === "object" ? s.weights : {};
  s.savedMeals = Array.isArray(s.savedMeals) ? s.savedMeals : [];
  s.ingredients = Array.isArray(s.ingredients) ? s.ingredients : [];
  s.days = s.days && typeof s.days === "object" ? s.days : {};
  // v1 → v2: give the starter pantry its portions (pieces, slices, tbsp…)
  if (s.version < 2) {
    const seed = new Map(SEED_INGREDIENTS.map((r) => [r[0].toLowerCase(), r[4]]));
    for (const i of s.ingredients) {
      if ("portion" in i) continue;
      const p = i.custom ? null : seed.get(i.name.toLowerCase());
      i.portion = p ? { name: p[0], size: p[1] } : null;
    }
    s.version = 2;
  }
  // v2 → v3: protein for the starter pantry
  if (s.version < 3) {
    const seed = new Map(Object.entries(SEED_PROTEIN).map(([n, v]) => [n.toLowerCase(), v]));
    for (const i of s.ingredients) if (!i.custom && i.protein === undefined) i.protein = seed.get(i.name.toLowerCase()) ?? null;
    s.version = 3;
  }
  // Meals logged before an ingredient had a protein value pick it up from the pantry
  // (once set, a meal keeps its own copy, like calories).
  const byId = new Map(s.ingredients.map((i) => [i.id, i]));
  const backfill = (it) => {
    if (proteinOf(it) !== null) return;
    const ing = byId.get(it.ingredientId);
    if (ing && ing.unit === it.unit && proteinOf(ing) !== null) it.proteinPer = ing.protein;
  };
  for (const d of Object.values(s.days)) for (const m of d.meals || []) (m.items || []).forEach(backfill);
  for (const t of s.savedMeals) (t.items || []).forEach(backfill);
  return s;
}

async function load() {
  let local = null;
  try {
    local = JSON.parse(localStorage.getItem(LS_KEY) || "null");
  } catch {}
  try {
    const res = await fetch("/api/state", { cache: "no-store" });
    if (!res.ok) throw new Error(res.statusText);
    const { state: remote } = await res.json();
    backend = "server";
    if (remote) return normalize(remote);
    // First run on the server: migrate anything from the browser, else seed.
    const s = normalize(local || freshState());
    queueSave(0);
    return s;
  } catch {
    backend = "local";
    return normalize(local || freshState());
  }
}

function queueSave(delay = 250) {
  setSaveState("saving");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, delay);
}

async function save() {
  saveTimer = null;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(state));
  } catch {}
  if (backend === "local") return setSaveState("local");
  try {
    if (nativeStore) {
      // kcal.app writes data/kcal.json itself: no server, no network port
      await nativeStore.postMessage(JSON.stringify(state, null, 1));
      return setSaveState("saved");
    }
    const res = await fetch("/api/state", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(state),
    });
    if (!res.ok) throw new Error(res.statusText);
    setSaveState("saved");
  } catch {
    setSaveState("error");
  }
}

// Save immediately (used when the app quits or the page is hidden).
async function flushSave() {
  if (backend !== "server" || !saveTimer) return;
  clearTimeout(saveTimer);
  await save();
}
window.kcalFlush = flushSave;

function setSaveState(s) {
  const el = $("#saveState");
  el.classList.toggle("warn", s === "error" || s === "local");
  el.textContent = {
    saving: "saving…",
    saved: "✓ saved locally",
    local: "browser storage only",
    error: mac
      ? "⚠ couldn't save — see File → Show Log"
      : host ? "⚠ couldn't save — see kcal.log in %APPDATA%\\kcal" : "⚠ couldn't save — is the server running?",
  }[s];
  el.title =
    s === "local"
      ? "Open the app with `python3 server.py` to save to data/kcal.json. Use Export to back up."
      : "Your journal is saved to data/kcal.json on this computer";
}

function commit() {
  queueSave();
  render();
}

const day = (k) => (state.days[k] ??= { meals: [] });
const dayMeals = (k) => state.days[k]?.meals || [];
const dayTotal = (k) => dayMeals(k).reduce((s, m) => s + mealKcal(m), 0);
const dayProtein = (k) => dayMeals(k).reduce((s, m) => s + mealProtein(m), 0);
const dayExercises = (k) => state.days[k]?.exercises || [];
const dayBurned = (k) => dayExercises(k).reduce((s, x) => s + (Number(x.kcal) || 0), 0);
const dayBudget = (k) => state.settings.goal + dayBurned(k);

/* history-derived helpers */
function usageStats() {
  const count = new Map(), lastQty = new Map();
  const keys = Object.keys(state.days).sort();
  for (const k of keys)
    for (const m of state.days[k].meals)
      for (const it of m.items || []) {
        count.set(it.ingredientId, (count.get(it.ingredientId) || 0) + 1);
        lastQty.set(it.ingredientId, { qty: it.qty, as: it.as || "base" });
      }
  return { count, lastQty };
}
function recentMeals(mode, limit = 8) {
  const out = [], seen = new Set();
  const keys = Object.keys(state.days).sort().reverse();
  for (const k of keys) {
    const meals = [...state.days[k].meals].reverse();
    for (const m of meals) {
      if (m.mode !== mode || !m.name) continue;
      const key = m.name.trim().toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(m);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/* Saved meals: reusable copies of a meal. A meal logged from one points at it
   with savedId, but each copy lives its own life: changing what you ate on a
   day never changes the saved meal (edit that in the Pantry). */
const savedOf = (m) => (m?.savedId ? state.savedMeals.find((s) => s.id === m.savedId) : null);

function templateContent(meal) {
  const quick = meal.mode === "quick";
  return {
    name: meal.name, type: meal.type, mode: meal.mode, note: meal.note || "",
    items: quick ? [] : structuredClone(meal.items || []),
    kcal: quick ? meal.kcal : undefined, protein: quick ? (meal.protein ?? null) : undefined,
    updatedAt: new Date().toISOString(),
  };
}

/** Save a meal as a new saved meal (or return the one it already came from). */
function saveTemplate(meal) {
  const existing = savedOf(meal);
  if (existing) return existing;
  const t = { id: uid(), ...templateContent(meal) };
  state.savedMeals.push(t);
  meal.savedId = t.id;
  return t;
}

function unsaveTemplate(t) {
  const idx = state.savedMeals.indexOf(t);
  if (idx >= 0) state.savedMeals.splice(idx, 1);
  return () => state.savedMeals.splice(idx, 0, t); // undo
}

function mealIcons(m) {
  const items = m.items || [];
  return m.mode === "quick"
    ? `<span style="${tint("🛍️")}">🛍️</span>`
    : items.slice(0, 4).map((it) => `<span style="${tint(it.icon)}">${esc(it.icon)}</span>`).join("") +
        (items.length > 4 ? `<span class="more">+${items.length - 4}</span>` : "");
}
/* "24 g protein" · "16 g+ protein" (part unknown) · "protein ?" (all unknown) */
function protText(g, miss) {
  if (miss && !g) return "protein ?";
  return `${fmtP(g)}${miss ? "+" : ""} protein`;
}
const mealProtText = (m) => protText(mealProtein(m), proteinMissing(m));
const proteinBadge = (m) => {
  const miss = proteinMissing(m);
  if (m.mode === "quick" && miss) return "";
  return `<small class="prot${miss ? " partial" : ""}"${miss ? ` title="Some ingredients have no protein value yet"` : ""}>${mealProtText(m)}</small>`;
};
const mealSub = (m) =>
  m.mode === "quick" ? `<span class="tag">eaten out</span>${m.note ? " " + esc(m.note) : ""}` : esc((m.items || []).map((i) => i.name).join(" · "));

/* ═══════════════════════════ view state ═══════════════════════════ */

let current = todayKey();
let view = "journal";
const expanded = new Set();
let shownTotal = 0;
let lastWeekKey = "";

/* ═══════════════════════════ render: journal ═══════════════════════════ */

function render() {
  if (view === "journal") renderJournal();
  else if (view === "body") renderBody();
  else renderPantry();
}

function renderJournal() {
  const d = parseKey(current);
  const isToday = current === todayKey();
  $("#dayName").textContent = isToday
    ? "Today"
    : current === addDays(todayKey(), -1)
      ? "Yesterday"
      : d.toLocaleDateString(undefined, { weekday: "long" });
  $("#dayDate").textContent = d.toLocaleDateString(undefined, {
    weekday: isToday || current === addDays(todayKey(), -1) ? "long" : undefined,
    day: "numeric",
    month: "long",
    year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  });
  $("#datePicker").value = current;
  $("#todayBtn").hidden = isToday;

  const goal = state.settings.goal;
  const totals = Object.fromEntries(MEAL_TYPES.map((t) => [t.id, 0]));
  for (const m of dayMeals(current)) totals[m.type] = (totals[m.type] || 0) + mealKcal(m);
  const total = Object.values(totals).reduce((a, b) => a + b, 0);

  const burned = dayBurned(current);
  const budget = goal + burned;
  renderPlate(totals, total, budget, burned);
  renderLegend(totals, total);
  renderMood(total, budget, burned);
  renderProtein();
  renderWeek();
  renderMeals(totals);
}

const R = 85, C = 2 * Math.PI * R;
function buildPlate() {
  const segs = MEAL_TYPES.map(
    (t) => `<circle class="seg" data-type="${t.id}" cx="100" cy="100" r="${R}" stroke-width="15"
      style="stroke:var(${t.color});stroke-dasharray:0 ${C};stroke-dashoffset:0;transition:stroke-dasharray .7s cubic-bezier(.3,.9,.3,1),stroke-dashoffset .7s cubic-bezier(.3,.9,.3,1)"
      transform="rotate(-90 100 100)"/>`,
  ).join("");
  const hits = MEAL_TYPES.map(
    (t) => `<circle class="seg-hit" data-type="${t.id}" cx="100" cy="100" r="${R}" stroke-width="28"
      style="stroke-dasharray:0 ${C}" transform="rotate(-90 100 100)"/>`,
  ).join("");
  $("#plate").innerHTML = `
    <svg viewBox="0 0 200 200" role="img" aria-label="Calories eaten today, by meal">
      <circle class="rim" cx="100" cy="100" r="98"/>
      <circle class="track" cx="100" cy="100" r="${R}" stroke-width="15"/>
      ${segs}
      <circle class="well" cx="100" cy="100" r="71"/>
      <circle class="well-edge" cx="100" cy="100" r="71"/>
      <path class="over-arc" d="" stroke-width="2.5" style="stroke:var(--danger)"/>
      ${hits}
    </svg>
    <div class="plate-center">
      <div class="plate-num" id="plateNum">0</div>
      <div class="plate-of">of <button id="goalBtn" title="Change daily goal">${fmt(state.settings.goal)}</button> kcal</div>
      <div class="plate-burn" id="plateBurn" hidden></div>
    </div>`;
  const plate = $("#plate");
  for (const h of $$(".seg-hit", plate)) {
    h.addEventListener("mouseenter", () => highlightType(h.dataset.type));
    h.addEventListener("mousemove", (e) => showSegTip(h.dataset.type, e));
    h.addEventListener("mouseleave", () => {
      highlightType(null);
      hideTip();
    });
  }
  $("#goalBtn").addEventListener("click", openGoal);
}

function renderPlate(totals, total, goal, burned = 0) {
  let start = 0;
  const gap = 2.2;
  for (const t of MEAL_TYPES) {
    const v = totals[t.id] || 0;
    const len = Math.min((v / goal) * C, Math.max(0, C - start));
    const draw = len > 0 ? Math.max(len - gap, 0.8) : 0;
    const seg = $(`.seg[data-type="${t.id}"]`);
    const hit = $(`.seg-hit[data-type="${t.id}"]`);
    seg.style.strokeDasharray = `${draw} ${C}`;
    seg.style.strokeDashoffset = `${-start}`;
    hit.style.strokeDasharray = `${len} ${C}`;
    hit.style.strokeDashoffset = `${-start}`;
    start += len;
  }
  // over-goal: dotted outer arc
  const over = total - goal;
  const arc = $(".over-arc");
  if (over > 0) {
    const frac = Math.min(over / goal, 0.9999);
    const a = frac * 2 * Math.PI - Math.PI / 2, r = 106;
    const x = 100 + r * Math.cos(a), y = 100 + r * Math.sin(a);
    arc.setAttribute("d", `M100 ${100 - r} A${r} ${r} 0 ${frac > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}`);
  } else arc.setAttribute("d", "");
  $("#goalBtn").textContent = fmt(state.settings.goal);
  const pb = $("#plateBurn");
  pb.hidden = !burned;
  pb.textContent = burned ? `+ ${fmt(burned)} burned 🔥` : "";
  countUp($("#plateNum"), shownTotal, total);
  shownTotal = total;
}

function countUp(el, from, to) {
  cancelAnimationFrame(el._raf);
  const t0 = performance.now(), dur = 650;
  const step = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = fmt(from + (to - from) * e);
    if (p < 1) el._raf = requestAnimationFrame(step);
  };
  el._raf = requestAnimationFrame(step);
}

function renderLegend(totals, total) {
  $("#legend").innerHTML = MEAL_TYPES.map((t) => {
    const v = totals[t.id] || 0;
    return `<li data-type="${t.id}" class="${v ? "" : "empty"}">
      <span class="sw" style="background:var(${t.color})"></span>
      <span>${t.emoji}</span>
      <span class="lg-name">${t.label}</span>
      <span class="lg-kcal">${v ? fmt(v) : "—"}</span>
      <span class="lg-pct">${v && total ? Math.round((v / total) * 100) + "%" : ""}</span>
    </li>`;
  }).join("");
  for (const li of $$("#legend li")) {
    li.addEventListener("mouseenter", () => highlightType(li.dataset.type));
    li.addEventListener("mouseleave", () => highlightType(null));
  }
}

function highlightType(type) {
  $("#plate").classList.toggle("dim", !!type);
  for (const s of $$("#plate .seg")) s.classList.toggle("hot", s.dataset.type === type);
  for (const li of $$("#legend li")) li.classList.toggle("hot", li.dataset.type === type);
}

function renderMood(total, goal, burned = 0) {
  const r = total / goal;
  const left = goal - total;
  const n = dayMeals(current).length;
  const past = current < todayKey();
  let msg;
  if (!n) msg = past ? "Nothing was logged on this day." : "A blank plate. <em>What's cooking?</em>";
  else if (r < 0.35) msg = "A light start — <em>plenty of room</em> left.";
  else if (r < 0.7) msg = "Nicely paced. <em>Keep it going.</em>";
  else if (r < 0.9) msg = "On track — <em>save a little</em> for later.";
  else if (r <= 1.02) msg = "Right on the money. <em>Chef's kiss.</em>";
  else if (r < 1.15) msg = "A touch over — <em>no big deal.</em>";
  else msg = "A generous day. <em>Tomorrow's a fresh plate.</em>";
  $("#mood").innerHTML = msg;
  const rem = $("#remaining");
  rem.classList.toggle("over", left < 0);
  const eq = `<span class="eq">${fmt(state.settings.goal)} goal − ${fmt(total)} eaten${burned ? ` + ${fmt(burned)} burned` : ""}</span>`;
  rem.innerHTML =
    (left >= 0
      ? `<strong>${fmt(left)}</strong><span class="muted">kcal left today</span>`
      : `<strong>+${fmt(-left)}</strong><span class="muted">kcal over ${burned ? "budget" : "your goal"}</span>`) + eq;
}

/* Protein eaten today, against a common aim of 1.6 g per kg of body weight. */
const PROTEIN_PER_KG = 1.6;
function renderProtein() {
  const g = dayProtein(current);
  const meals = dayMeals(current);
  const missing = meals.filter(proteinMissing).length;
  const kg = weightOn(current);
  const aim = kg ? Math.round((PROTEIN_PER_KG * kg) / 5) * 5 : 0;
  const pct = aim ? clamp((g / aim) * 100, 0, 100) : 0;
  const el = $("#proteinRow");
  el.innerHTML = `
    <div class="pr-top">
      <span class="pr-label">Protein</span>
      <span class="pr-num"><strong>${fmtP(g).replace(" g", "")}</strong> g${aim ? ` <span class="muted">of ~${aim} g</span>` : ""}</span>
    </div>
    ${aim ? `<div class="pr-bar" role="meter" aria-label="Protein eaten" aria-valuemin="0" aria-valuemax="${aim}" aria-valuenow="${Math.round(g)}"><i style="width:${pct}%"></i></div>` : ""}
    <div class="pr-note muted">${
      missing
        ? `${missing} meal${missing === 1 ? " has" : "s have"} an ingredient without a protein value · edit it in the Pantry`
        : aim
          ? g >= aim ? "Protein aim reached 💪" : `${fmt(aim - g)} g to go · ${PROTEIN_PER_KG} g per kg helps keep muscle while you lose fat`
          : `<a href="#body">Add your weight</a> to see a daily protein aim`
    }</div>`;
  el.title = aim ? `Aim: ${PROTEIN_PER_KG} g × ${nf1.format(kg)} kg. A common target to keep muscle while in a calorie deficit.` : "";
}

/* week chart: Monday → Sunday of the selected day */
function renderWeek() {
  const wrap = $("#weekChart");
  const sel = parseKey(current);
  const monday = addDays(current, -((sel.getDay() + 6) % 7));
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const today = todayKey();
  const vals = days.map((k) => dayTotal(k));
  const goal = state.settings.goal;

  const logged = days.filter((k, i) => vals[i] > 0);
  const avg = logged.length ? logged.reduce((s, k) => s + dayTotal(k), 0) / logged.length : 0;
  const onTarget = logged.filter((k) => dayTotal(k) <= dayBudget(k) * 1.02).length;
  const burnedWeek = days.reduce((s, k) => s + dayBurned(k), 0);
  const avgP = logged.length ? logged.reduce((s, k) => s + dayProtein(k), 0) / logged.length : 0;
  $("#weekStats").textContent = logged.length
    ? `avg ${fmt(avg)} kcal · ${fmt(avgP)} g protein · ${logged.length}/7 days logged · ${onTarget} within budget${burnedWeek ? ` · 🔥 ${fmt(burnedWeek)} burned` : ""}`
    : burnedWeek ? `🔥 ${fmt(burnedWeek)} kcal burned · no meals logged yet` : "no meals logged this week yet";

  const W = Math.max(280, wrap.clientWidth || 600), H = 170;
  const top = 24, bottom = 30, left = 4, right = 44;
  const plotH = H - top - bottom, plotW = W - left - right;
  const max = Math.max(goal * 1.15, ...vals.map((v) => v * 1.08), ...days.map((k) => dayBudget(k) * 1.06));
  const y = (v) => top + plotH - (v / max) * plotH;
  const colW = plotW / 7;
  const bw = Math.min(46, colW * 0.52);
  const animate = monday !== lastWeekKey;
  lastWeekKey = monday;

  const cols = days.map((k, i) => {
    const v = vals[i];
    const cx = left + colW * i + colW / 2;
    const h = Math.max(0, top + plotH - y(v));
    const r = Math.min(5, h, bw / 2);
    const x0 = cx - bw / 2, x1 = cx + bw / 2, yb = top + plotH, yt = yb - h;
    const bar = h > 0
      ? `<path class="bar" d="M${x0} ${yb} V${yt + r} Q${x0} ${yt} ${x0 + r} ${yt} H${x1 - r} Q${x1} ${yt} ${x1} ${yt + r} V${yb} Z"
           ${animate ? `style="transform-box:fill-box;transform-origin:bottom;animation:grow .6s ${i * 40}ms cubic-bezier(.2,.9,.3,1.1) both"` : ""}/>`
      : "";
    const dname = parseKey(k).toLocaleDateString(undefined, { weekday: "short" });
    const isSel = k === current, future = k > today;
    return `<g class="col${isSel ? " sel" : ""}" data-key="${k}" style="${future ? "opacity:.45" : ""}">
      <rect class="hit" x="${left + colW * i + 2}" y="${top - 18}" width="${colW - 4}" height="${plotH + bottom + 16}" rx="10"/>
      ${bar}
      ${dayBurned(k) ? `<line class="budget-tick" x1="${x0 - 5}" x2="${x1 + 5}" y1="${y(dayBudget(k))}" y2="${y(dayBudget(k))}"/>` : ""}
      ${isSel && v > 0 ? `<text class="vlabel" x="${cx}" y="${(dayBurned(k) && Math.abs(yt - y(dayBudget(k))) < 16 ? Math.min(yt, y(dayBudget(k))) : yt) - 7}">${fmt(v)}</text>` : ""}
      <text class="dlabel" x="${cx}" y="${H - 10}">${esc(dname)}</text>
      ${k === today ? `<circle class="today-dot" cx="${cx}" cy="${H - 1}" r="2.5"/>` : ""}
    </g>`;
  });

  wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Calories per day this week">
    <line class="base" x1="${left}" x2="${W - right + 8}" y1="${top + plotH}" y2="${top + plotH}"/>
    ${cols.join("")}
    <line class="goal" x1="${left}" x2="${W - right + 8}" y1="${y(goal)}" y2="${y(goal)}"/>
    <text class="goal-label" x="${W - right + 12}" y="${y(goal) + 4}">goal</text>
    ${days.some((k) => dayBurned(k)) ? `<text class="goal-label" x="${left}" y="10">▬ marks goal + exercise</text>` : ""}
  </svg>`;

  for (const g of $$(".col", wrap)) {
    const k = g.dataset.key;
    g.addEventListener("click", () => goTo(k));
    g.addEventListener("mousemove", (e) => {
      const v = dayTotal(k), b = dayBurned(k);
      const label = parseKey(k).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
      const diff = v - dayBudget(k);
      showTip(
        e,
        `${esc(label)}<br><b>${fmt(v)}</b> kcal eaten${v ? ` · ${diff > 0 ? "+" + fmt(diff) + " over" : fmt(-diff) + " under"}<br><b>${fmtP(dayProtein(k))}</b> protein` : ""}${b ? `<br>🔥 <b>${fmt(b)}</b> burned · budget ${fmt(dayBudget(k))}` : ""}`,
      );
    });
    g.addEventListener("mouseleave", hideTip);
  }
}

function renderMeals(totals) {
  const meals = dayMeals(current);
  $("#meals").innerHTML = MEAL_TYPES.map((t) => {
    const list = meals.filter((m) => m.type === t.id);
    const prot = list.reduce((s, m) => s + mealProtein(m), 0);
    return `<section class="meal-group card" style="--mc:var(${t.color})">
      <div class="mg-head">
        <span class="mg-emoji">${t.emoji}</span>
        <span class="mg-title">${t.label}</span>
        <span class="mg-kcal">${totals[t.id] ? `${fmt(totals[t.id])} <small>kcal${prot ? ` · ${fmtP(prot)} protein` : ""}</small>` : ""}</span>
      </div>
      ${list.map(mealCard).join("")}
      <button class="mg-add" data-add="${t.id}">＋ Add ${t.label.toLowerCase().replace(/s$/, "")}</button>
    </section>`;
  }).join("") + exerciseCard();
}

function exerciseCard() {
  const list = dayExercises(current);
  const burned = dayBurned(current);
  return `<section class="meal-group exercise card" style="--mc:var(--ink)">
    <div class="mg-head">
      <span class="mg-emoji">🔥</span>
      <span class="mg-title">Exercise</span>
      <span class="mg-kcal">${burned ? `−${fmt(burned)} <small>kcal burned</small>` : ""}</span>
    </div>
    ${
      list.length
        ? `<div class="ex-list">${list
            .map(
              (x) => `<button class="ex-item" data-ex="${x.id}">
                <span class="ex-ico">${esc(x.icon || "✨")}</span>
                <span class="meal-main"><div class="meal-name">${esc(x.name)}</div><div class="meal-sub">${x.minutes ? `${fmt(x.minutes)} min` : "&nbsp;"}</div></span>
                <span class="meal-kcal">−${fmt(x.kcal)} <small>kcal</small></span>
              </button>`,
            )
            .join("")}</div>`
        : `<p class="muted ex-empty">Calories you burn are added to today's budget.</p>`
    }
    <button class="mg-add" data-addex>＋ Add exercise</button>
  </section>`;
}

function mealCard(m) {
  const k = mealKcal(m);
  const isQuick = m.mode === "quick";
  const items = m.items || [];
  const icons = mealIcons(m);
  const sub = mealSub(m);
  const saved = !!savedOf(m);
  const open = expanded.has(m.id);
  const detail = !open
    ? ""
    : `<div class="meal-detail">
        ${
          isQuick
            ? `<div class="li"><span>🛍️</span><span>Total entered directly</span><span class="q"></span><span class="k">${fmt(k)} kcal${proteinOf({ protein: m.protein }) === null ? "" : `<small>${fmtP(m.protein)} protein</small>`}</span></div>`
            : items
                .map(
                  (it) => `<div class="li"><span>${esc(it.icon)}</span><span>${esc(it.name)}</span>
                  <span class="q">${esc(qtyLabel(it))}</span><span class="k">${itemKcalHtml(it)}</span></div>`,
                )
                .join("")
        }
        <div class="actions">
          <button class="btn sm ghost" data-act="again" data-id="${m.id}">↻ ${current === todayKey() ? "Log again" : "Log again today"}</button>
          <button class="btn sm ghost${saved ? " starred" : ""}" data-act="save" data-id="${m.id}" aria-pressed="${saved}">${saved ? "★ Saved" : "☆ Save"}</button>
          <button class="btn sm ghost" data-act="edit" data-id="${m.id}">✎ Edit</button>
          <button class="btn sm ghost danger" data-act="delete" data-id="${m.id}">Delete</button>
        </div>
      </div>`;
  return `<article class="meal" data-id="${m.id}">
    <button class="meal-row" data-act="toggle" data-id="${m.id}" aria-expanded="${open}">
      <span class="meal-icons">${icons}</span>
      <span class="meal-main"><div class="meal-name">${saved ? `<span class="saved-star" title="Saved meal">★</span>` : ""}${esc(m.name || typeOf(m.type).label)}</div><div class="meal-sub">${sub}</div></span>
      <span class="meal-kcal"><span>${fmt(k)} <small>kcal</small></span>${proteinBadge(m)}</span>
    </button>${detail}
  </article>`;
}

/* ═══════════════════════════ render: pantry ═══════════════════════════ */

let pantryFilter = "all";
function renderSavedSection() {
  const sec = $("#savedSection");
  const list = [...state.savedMeals].sort((a, b) => a.name.localeCompare(b.name));
  sec.hidden = false;
  sec.innerHTML = `<div class="card-head"><h2>★ Saved meals</h2>
      <span class="muted">${list.length ? `${list.length} · ` : ""}star any meal in the journal to add it here</span>
      <button type="button" class="btn sm ghost" data-new-saved>＋ New saved meal</button></div>
    ${
      list.length
        ? `<div class="saved-grid">${list
            .map((t) => `<article class="saved-card">
        <button type="button" class="sc-open" data-edit-saved="${t.id}" aria-label="Edit ${esc(t.name)}">
          <span class="meal-icons">${mealIcons(t)}</span>
          <span class="meal-main"><div class="meal-name">${esc(t.name)}</div><div class="meal-sub">${mealSub(t)}</div></span>
          <span class="meal-kcal"><span>${fmt(mealKcal(t))} <small>kcal</small></span>${proteinBadge(t)}</span>
        </button>
        <span class="sc-actions">
          <span class="sc-type">${typeOf(t.type).emoji} ${typeOf(t.type).label.replace(/s$/, "")}</span>
          <button type="button" class="btn sm ghost" data-edit-saved="${t.id}">✎ Edit</button>
          <button type="button" class="btn sm primary" data-log-saved="${t.id}">＋ Log today</button>
          <button type="button" class="icon-btn sm" data-unsave="${t.id}" aria-label="Remove ${esc(t.name)} from saved meals" title="Remove from saved meals">✕</button>
        </span>
      </article>`)
            .join("")}</div>`
        : `<p class="muted saved-empty">Meals you eat often, ready to log in one click.</p>`
    }`;
}

function renderPantry() {
  renderSavedSection();
  const q = $("#pantrySearch").value.trim().toLowerCase();
  const list = state.ingredients
    .filter((i) => (pantryFilter === "mine" ? i.custom : true))
    .filter((i) => !q || i.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
  const cards = list.map(
    (i) => `<button class="ing-card" data-id="${i.id}" aria-label="Edit ${esc(i.name)}">
      <span class="edit-hint" aria-hidden="true">✎ Edit</span>
      <span class="bub" style="${tint(i.icon)}">${esc(i.icon)}</span>
      <span class="nm">${esc(i.name)}</span>
      <span class="kc">${perText(i, true)}</span>
      <span class="pr${proteinOf(i) === null ? " none" : ""}">${proteinOf(i) === null ? "protein: not set" : `${nf1.format(i.protein)} g protein / ${i.unit === "pc" ? esc(i.portion?.name || "piece") : "100 " + i.unit}`}</span>
    </button>`,
  );
  const add = `<button class="ing-card add" data-new><span class="bub">＋</span>${q ? `Add “${esc(q)}”` : "New ingredient"}</button>`;
  $("#pantryGrid").innerHTML =
    (cards.length ? cards.join("") : `<div class="empty-state"><span class="big">🧺</span>${pantryFilter === "mine" && !q ? "You haven't added any ingredients yet." : "Nothing matches."}</div>`) + add;
}

/* ═══════════════════════════ body: energy & fat ═══════════════════════════ */

const KCAL_PER_KG_FAT = 7700;
const MIN_INTAKE = { f: 1200, m: 1500 }; // common lower limits without medical supervision
let bodyRange = "30";
let lastBalanceKey = "";

const profileReady = () => {
  const b = state.body;
  return !!(b.sex && b.age && b.height && currentWeight());
};
const currentWeight = () => state.settings.weight;

function setWeight(kg) {
  state.settings.weight = kg;
  if (kg) state.weights[todayKey()] = kg;
  else delete state.weights[todayKey()];
}

/** Weight on a given day: the last weigh-in on or before it, else the first one. */
function weightOn(k) {
  const keys = Object.keys(state.weights).sort();
  if (!keys.length) return currentWeight();
  let w = state.weights[keys[0]];
  for (const d of keys) if (d <= k) w = state.weights[d];
  return w;
}

/** Resting energy (Mifflin–St Jeor). */
function bmr(kg = currentWeight()) {
  const b = state.body;
  return 10 * kg + 6.25 * b.height - 5 * b.age + (b.sex === "m" ? 5 : -161);
}
const maintenance = (kg = currentWeight()) => bmr(kg) * state.body.activity;

/** One completed day: what was eaten vs. what the body used. */
function balanceOf(k) {
  const logged = dayMeals(k).length > 0;
  const eaten = dayTotal(k), burned = dayBurned(k), maint = maintenance(weightOn(k));
  return { k, logged, eaten, burned, maint, bal: logged ? maint + burned - eaten : 0 };
}

function rangeDays() {
  const yesterday = addDays(todayKey(), -1);
  let start;
  if (bodyRange === "all") {
    const first = Object.keys(state.days).filter((k) => dayMeals(k).length && k <= yesterday).sort()[0];
    start = first || yesterday;
  } else start = addDays(todayKey(), -Number(bodyRange));
  const out = [];
  for (let k = start; k <= yesterday; k = addDays(k, 1)) out.push(k);
  return out;
}

const kgText = (kg) => (Math.abs(kg) < 1 ? Math.abs(kg).toFixed(2) : nf1.format(Math.abs(kg)));
const fatText = (kcal) => {
  const g = Math.abs(kcal) / KCAL_PER_KG_FAT * 1000;
  return g < 1000 ? `${fmt(g)} g` : `${nf1.format(g / 1000)} kg`;
};
const dayLabel = (k, opts = { weekday: "short", day: "numeric", month: "short" }) =>
  parseKey(k).toLocaleDateString(undefined, opts);

function renderBody() {
  const b = state.body;
  const ready = profileReady();
  $("#bodyGrid").classList.toggle("setup", !ready);

  // profile inputs (never overwrite the field being typed in)
  const fill = (id, v) => { const el = $(id); if (document.activeElement !== el) el.value = v ?? ""; };
  for (const btn of $$("#bSex button")) btn.classList.toggle("on", btn.dataset.sex === b.sex);
  fill("#bAge", b.age);
  fill("#bHeight", b.height);
  fill("#bWeight", currentWeight());
  fill("#bActivity", String(b.activity));
  fill("#bPaceDays", b.paceDays);
  fill("#bPace", Math.min(b.paceDays, 120));
  fill("#bTarget", b.target);
  for (const btn of $$("#bRange button")) btn.classList.toggle("on", btn.dataset.range === bodyRange);

  $("#bProfileState").textContent = ready ? "" : "fill this in to start";
  renderEnergy(ready);
  renderWeighIns();
  renderFat(ready);
  renderPlan(ready);
}

function renderEnergy(ready) {
  if (!ready) return ($("#bEnergy").innerHTML = "");
  const kg = currentWeight();
  const bmi = kg / (state.body.height / 100) ** 2;
  const cat = bmi < 18.5 ? "below the healthy range" : bmi < 25 ? "healthy range" : bmi < 30 ? "above the healthy range" : "well above the healthy range";
  $("#bEnergy").innerHTML = `
    <div class="stat"><span>At rest</span><b>${fmt(bmr())}</b><em>kcal / day</em></div>
    <div class="stat main"><span>Maintenance</span><b>${fmt(maintenance())}</b><em>kcal / day</em></div>
    <div class="stat"><span>BMI</span><b>${nf1.format(bmi)}</b><em>${cat}</em></div>`;
}

function renderWeighIns() {
  const keys = Object.keys(state.weights).sort().reverse();
  if (keys.length < 2) {
    $("#bWeighIns").textContent = currentWeight() ? "Update your weight here whenever you weigh yourself; kcal keeps a history." : "";
    return;
  }
  const [last, ...rest] = keys;
  const first = keys[keys.length - 1];
  const diff = state.weights[last] - state.weights[first];
  const list = [last, ...rest.slice(0, 3)].map((k) => `${nf1.format(state.weights[k])} kg <span class="muted">${k === todayKey() ? "today" : dayLabel(k, { day: "numeric", month: "short" })}</span>`);
  $("#bWeighIns").innerHTML = `Weigh-ins: ${list.join(" · ")}<br>${diff <= 0 ? "−" : "+"}${nf1.format(Math.abs(diff))} kg since ${dayLabel(first, { day: "numeric", month: "long" })}`;
}

function renderFat(ready) {
  const box = $("#bFat");
  $("#bLegend").hidden = $("#bChart").hidden = !ready;
  if (!ready) {
    box.innerHTML = `<p class="fat-empty">Fill in “About you” and kcal will estimate how much fat your logged days add up to.</p>`;
    $("#bToday").textContent = "";
    return;
  }
  const rows = rangeDays().map(balanceOf);
  const logged = rows.filter((r) => r.logged);
  const sum = (f) => logged.reduce((s, r) => s + r[f], 0);
  const bal = sum("bal");
  const kg = bal / KCAL_PER_KG_FAT;
  const period = bodyRange === "all" ? "since you started" : `in the last ${bodyRange} days`;

  if (!logged.length) {
    box.innerHTML = `<p class="fat-empty">No full days logged ${period} yet. Each day counts once it's over, so your first one shows up tomorrow.</p>`;
  } else {
    const gained = bal < 0;
    box.innerHTML = `
      <div class="fat-big ${gained ? "gain" : ""}">
        <strong>${gained ? "+" : ""}${kgText(kg)}<small> kg</small></strong>
        <span>of fat ${gained ? "gained" : "burned"} ${period}</span>
      </div>
      <div class="fat-math">
        <span><b>${fmt(sum("maint"))}</b> maintenance</span>
        ${sum("burned") ? `<span>+ <b>${fmt(sum("burned"))}</b> exercise</span>` : ""}
        <span>− <b>${fmt(sum("eaten"))}</b> eaten</span>
        <span>= <b>${fmt(Math.abs(bal))}</b> kcal ${gained ? "surplus" : "deficit"}</span>
        <span class="muted">over ${logged.length} logged day${logged.length === 1 ? "" : "s"} · avg ${fmt(Math.abs(bal) / logged.length)} kcal/day ${gained ? "over" : "under"}</span>
      </div>`;
  }
  renderBalanceChart(rows);

  // today, which isn't counted yet
  const t = balanceOf(todayKey());
  $("#bToday").innerHTML = t.logged
    ? `Today so far: ${fmt(t.eaten)} eaten against ${fmt(t.maint + t.burned)} used${t.burned ? " (with exercise)" : ""}. ${
        t.bal >= 0 ? `If you stopped eating now, that's about <b>${fatText(t.bal)}</b> of fat.` : `That's ${fmt(-t.bal)} kcal over maintenance so far.`
      } Days without any meal logged are skipped.`
    : "Today is added once it's over. Days without any meal logged are skipped.";
}

function renderBalanceChart(rows) {
  const wrap = $("#bChart");
  const n = rows.length;
  if (!n) return (wrap.innerHTML = "");
  const W = Math.max(280, wrap.clientWidth || 600), H = 190;
  const top = 12, bottom = 26, left = 4, right = 48;
  const plotH = H - top - bottom, plotW = W - left - right;
  const pos = Math.max(0, ...rows.map((r) => r.bal)), neg = Math.max(0, ...rows.map((r) => -r.bal));
  let hi = Math.max(pos * 1.1, 200), lo = Math.max(neg * 1.1, 200);
  const y = (v) => top + ((hi - v) / (hi + lo)) * plotH;
  const y0 = y(0);
  const colW = plotW / n;
  const bw = Math.max(1, Math.min(26, colW * 0.62));
  const key = bodyRange + rows[0].k;
  const animate = key !== lastBalanceKey;
  lastBalanceKey = key;
  const step = [100, 200, 250, 500, 1000, 2000].find((s) => Math.max(hi, lo) / s <= 3) || 2000;

  const grid = [];
  for (let v = step; v < hi; v += step) grid.push(v);
  for (let v = -step; v > -lo; v -= step) grid.push(v);

  const cols = rows.map((r, i) => {
    const cx = left + colW * i + colW / 2;
    const x0 = cx - bw / 2, x1 = cx + bw / 2;
    let mark = "";
    if (r.logged && Math.abs(r.bal) >= 1) {
      const up = r.bal > 0;
      const yv = y(r.bal), h = Math.abs(yv - y0), rr = Math.min(4, h, bw / 2);
      const d = up
        ? `M${x0} ${y0} V${yv + rr} Q${x0} ${yv} ${x0 + rr} ${yv} H${x1 - rr} Q${x1} ${yv} ${x1} ${yv + rr} V${y0} Z`
        : `M${x0} ${y0} V${yv - rr} Q${x0} ${yv} ${x0 + rr} ${yv} H${x1 - rr} Q${x1} ${yv} ${x1} ${yv - rr} V${y0} Z`;
      mark = `<path class="${up ? "def" : "sur"}" d="${d}" ${animate ? `style="transform-box:fill-box;transform-origin:${up ? "bottom" : "top"};animation:grow .6s ${Math.min(i * 18, 500)}ms cubic-bezier(.2,.9,.3,1.1) both"` : ""}/>`;
    } else if (!r.logged && colW >= 5) mark = `<circle class="none" cx="${cx}" cy="${y0}" r="2"/>`;
    return `<g class="bcol" data-i="${i}"><rect class="hit" x="${left + colW * i}" y="${top}" width="${colW}" height="${plotH}"/>${mark}</g>`;
  });

  // x labels: every day for a week, otherwise first / middle / last
  const lab = n <= 7 ? rows.map((_, i) => i) : [0, Math.floor((n - 1) / 2), n - 1];
  const xl = lab.map((i) => {
    const cx = left + colW * i + colW / 2;
    const anchor = n <= 7 ? "middle" : i === 0 ? "start" : i === n - 1 ? "end" : "middle";
    const x = n <= 7 ? cx : i === 0 ? left : i === n - 1 ? left + plotW : cx;
    const text = n <= 7 ? dayLabel(rows[i].k, { weekday: "short" }) : dayLabel(rows[i].k, { day: "numeric", month: "short" });
    return `<text class="dlabel" x="${x}" y="${H - 8}" text-anchor="${anchor}">${esc(text)}</text>`;
  });

  wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily calorie balance: bars up are deficits, bars down are surpluses">
    ${grid.map((v) => `<line class="grid" x1="${left}" x2="${W - right + 6}" y1="${y(v)}" y2="${y(v)}"/><text class="glabel" x="${W - right + 10}" y="${y(v) + 4}">${fmt(Math.abs(v))}</text>`).join("")}
    ${cols.join("")}
    <line class="zero" x1="${left}" x2="${W - right + 6}" y1="${y0}" y2="${y0}"/>
    <text class="glabel" x="${W - right + 10}" y="${y0 + 4}">0 kcal</text>
    ${xl.join("")}
  </svg>`;

  for (const g of $$(".bcol", wrap)) {
    const r = rows[g.dataset.i];
    g.addEventListener("click", () => { goTo(r.k); setView("journal"); });
    g.addEventListener("mousemove", (e) => {
      const head = esc(dayLabel(r.k, { weekday: "long", day: "numeric", month: "short" }));
      showTip(e, r.logged
        ? `${head}<br><b>${fmt(r.eaten)}</b> eaten · ${fmt(r.maint)} maintenance${r.burned ? ` + ${fmt(r.burned)} 🔥` : ""}<br>${r.bal >= 0 ? `<b>${fmt(r.bal)}</b> kcal under ≈ ${fatText(r.bal)} fat` : `<b>${fmt(-r.bal)}</b> kcal over ≈ ${fatText(r.bal)} gained`}`
        : `${head}<br>no meals logged`);
    });
    g.addEventListener("mouseleave", hideTip);
  }
}

function renderPlan(ready) {
  const out = $("#bPlan"), use = $("#bUseGoal");
  if (!ready) {
    out.innerHTML = `<p class="fat-empty">Fill in “About you” to see how much to eat for the pace you choose.</p>`;
    $("#bEta").textContent = "";
    use.hidden = true;
    return;
  }
  const b = state.body, kg = currentWeight();
  const days = b.paceDays;
  const maint = maintenance();
  const deficit = KCAL_PER_KG_FAT / days;
  const eat = Math.round(maint - deficit);
  const perWeek = 7 / days;
  const floor = MIN_INTAKE[b.sex];
  // fastest sensible pace: stay above the intake floor and under ~1% of body weight a week
  const fastest = Math.max(maint > floor ? Math.ceil(KCAL_PER_KG_FAT / (maint - floor)) : Infinity, Math.ceil(700 / kg));

  let warn = "";
  if (eat < floor)
    warn = `<p class="plan-warn">⚠️ That means eating less than about ${fmt(floor)} kcal a day, which isn't advised without a doctor. ${
      isFinite(fastest) ? `The fastest sensible pace for you is about 1 kg every <button type="button" class="linkish" data-pace="${fastest}">${fastest} days</button>, or add exercise for more room.` : "Add exercise to create the deficit instead."}</p>`;
  else if (perWeek > kg * 0.01)
    warn = `<p class="plan-warn">⚠️ Losing more than ~1% of your weight a week (${nf1.format(kg * 0.01)} kg) is hard to keep up and can cost muscle. Try <button type="button" class="linkish" data-pace="${fastest}">${fastest} days</button> or more.</p>`;

  const goal = state.settings.goal;
  const goalDef = maint - goal;
  const goalNow = Math.abs(goalDef) < 50
    ? `Your current goal (${fmt(goal)} kcal) keeps your weight about level.`
    : goalDef > 0
      ? `Your current goal (${fmt(goal)} kcal) means about 1 kg every <b>${Math.round(KCAL_PER_KG_FAT / goalDef)} days</b>.`
      : `Your current goal (${fmt(goal)} kcal) is above maintenance: about 1 kg gained every ${Math.round(KCAL_PER_KG_FAT / -goalDef)} days.`;

  out.innerHTML = `
    <div class="energy">
      <div class="stat"><span>Daily deficit</span><b>${fmt(deficit)}</b><em>kcal / day</em></div>
      <div class="stat main"><span>Eat about</span><b>${fmt(eat)}</b><em>kcal / day</em></div>
      <div class="stat"><span>Pace</span><b>${perWeek < 1 ? fmt(perWeek * 1000) : nf1.format(perWeek)}</b><em>${perWeek < 1 ? "g" : "kg"} / week</em></div>
    </div>
    <p class="body-note">${fmt(maint)} maintenance − ${fmt(deficit)} deficit. On days you exercise, the journal adds what you burn on top, so the deficit stays the same.</p>
    ${warn}
    <p class="body-note">${goalNow}</p>`;

  // goal weight → arrival date
  const target = b.target;
  if (target && target < kg) {
    const toLose = kg - target;
    const nDays = Math.round(toLose * days);
    const when = parseKey(addDays(todayKey(), nDays)).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
    $("#bEta").innerHTML = `${nf1.format(toLose)} kg to go → around <b>${when}</b> (${nDays < 70 ? `${nDays} days` : `${Math.round(nDays / 7)} weeks`}) at this pace.`;
  } else if (target) {
    $("#bEta").innerHTML = `You're at or below your goal weight. Maintenance is about <b>${fmt(maint)} kcal</b> a day.`;
  } else $("#bEta").textContent = "";

  use.hidden = eat === goal || eat < floor;
  use.textContent = `Use ${fmt(eat)} kcal as my daily goal`;
  use.dataset.goal = eat;
}

/* ═══════════════════════════ meal dialog ═══════════════════════════ */

let draft = null;
let draftStats = null;
let draftStar = false;

function defaultType() {
  const h = new Date().getHours();
  return h < 11 ? "breakfast" : h < 15 ? "lunch" : h < 18 ? "snack" : "dinner";
}

/* The meal form logs a meal on a day, or (template set) edits a saved meal.
   template: a saved meal to edit, or "new" to create one. */
let editingTemplate = null;
function openMeal(meal, type, { template = null } = {}) {
  draftStats = usageStats();
  editingTemplate = template;
  const t = template && template !== "new" ? template : null;
  draft = t
    ? structuredClone(t)
    : meal
      ? structuredClone(meal)
      : { id: null, type: type || defaultType(), name: "", mode: "ingredients", items: [], kcal: 0, protein: null, note: "" };
  draft.items ??= [];
  $("#mealName").value = draft.name || "";
  $("#quickKcal").value = draft.mode === "quick" && draft.kcal ? draft.kcal : "";
  $("#quickProtein").value = draft.mode === "quick" && proteinOf({ protein: draft.protein }) !== null ? draft.protein : "";
  $("#pickerSearch").value = "";
  $("#deleteMealBtn").hidden = !(meal || t);
  $("#deleteMealBtn").textContent = template ? "Remove" : "Delete";
  $("#saveMealBtn").textContent = template ? (t ? "Save changes" : "Add to saved meals") : meal ? "Save changes" : "Save meal";
  $("#mealStar").hidden = !!template;
  $("#mealDialog").classList.toggle("template", !!template);
  draftStar = !template && !!savedOf(draft);
  renderMealContext();
  renderTypePick();
  setMode(draft.mode);
  renderPlateList();
  renderPicker();
  renderRecent();
  renderStar();
  renderSavedRow();
  updateTotal();
  $("#mealDialog").showModal();
  if (!meal) (draft.mode === "quick" ? $("#quickKcal") : $("#pickerSearch")).focus();
}

function renderTypePick() {
  $("#mealType").innerHTML = MEAL_TYPES.map(
    (t) => `<button type="button" role="radio" aria-checked="${draft.type === t.id}" data-type="${t.id}" style="--mc:var(${t.color})">
      <span class="e">${t.emoji}</span>${t.label}</button>`,
  ).join("");
}

function setMode(mode) {
  draft.mode = mode;
  for (const b of $$("#mealMode button")) b.classList.toggle("on", b.dataset.mode === mode);
  for (const p of $$("#mealDialog .mode-pane")) p.hidden = p.dataset.pane !== mode;
  updateTotal();
}

function renderPlateList() {
  const el = $("#plateList");
  if (!draft.items.length) {
    const recents = recentMeals("ingredients", 6);
    el.innerHTML = `<div class="empty">Your plate is empty — tap ingredients below to add them.
      ${
        recents.length
          ? `<div class="recent" style="margin-top:12px"><h4>or reuse a recent meal</h4><div class="chips center">${recents
              .map((m) => `<button type="button" class="chip" data-reuse="${m.id}">${esc(m.name)} · <b>${fmt(mealKcal(m))}</b></button>`)
              .join("")}</div></div>`
          : ""
      }</div>`;
    return;
  }
  el.innerHTML = draft.items
    .map(
      (it, idx) => `<div class="item" data-idx="${idx}">
      <span class="bub" style="${tint(it.icon)}">${esc(it.icon)}</span>
      <span><div class="nm">${esc(it.name)}</div>${
        state.ingredients.some((i) => i.id === it.ingredientId)
          ? `<button type="button" class="per edit" data-edit="${idx}" title="Edit ${esc(it.name)}">${perText(it)} <span class="pen">✎ edit</span></button>`
          : `<div class="per">${perText(it)}</div>`
      }</span>
      ${qtyControl(it, idx)}
      <span class="k" data-k="${idx}">${itemKcalHtml(it)}</span>
      <button type="button" class="rm" data-rm="${idx}" aria-label="Remove ${esc(it.name)}">✕</button>
    </div>`,
    )
    .join("");
}

const itemKcalHtml = (it) =>
  `${fmt(itemKcal(it))} kcal<small>${proteinOf(it) === null ? `<span title="No protein value yet: click ✎ edit">? g protein</span>` : `${fmtP(itemProtein(it))} protein`}</small>`;

function qtyControl(it, idx) {
  const ms = measuresOf(it), cur = measureOf(it);
  const units =
    ms.length > 1
      ? `<span class="unit-seg" role="group" aria-label="Unit">${ms
          .map((m) => `<button type="button" data-unit="${idx}" data-as="${m.id}" class="${m.id === cur.id ? "on" : ""}">${esc(m.portion ? plural(m.label, 2) : m.label)}</button>`)
          .join("")}</span>`
      : `<span class="unit-one">${esc(cur.portion ? plural(cur.label, Number(it.qty)) : cur.label)}</span>`;
  return `<div class="qty"><input type="number" min="0" step="${cur.step}" inputmode="decimal" value="${it.qty}" data-qty="${idx}" aria-label="Quantity of ${esc(it.name)}"/>${units}</div>`;
}

function switchUnit(idx, as) {
  const it = draft.items[idx];
  const from = measureOf(it);
  const to = measuresOf(it).find((m) => m.id === as);
  if (!to || to.id === from.id) return;
  // keep roughly the same amount of food: 100 g of almonds → 83 almonds
  let q = to.k > 0 ? roundTo(((Number(it.qty) || 0) * from.k) / to.k, to.step) : 0;
  if (q === 0 && Number(it.qty) > 0) q = to.step;
  it.as = as;
  it.qty = Number(q.toFixed(2));
  renderPlateList();
  updateTotal();
  const input = $(`[data-qty="${idx}"]`);
  input?.focus();
  input?.select();
}

function renderPicker() {
  const q = $("#pickerSearch").value.trim().toLowerCase();
  const inPlate = new Set(draft.items.map((i) => i.ingredientId));
  const list = state.ingredients
    .filter((i) => !q || i.name.toLowerCase().includes(q))
    .sort((a, b) => (draftStats.count.get(b.id) || 0) - (draftStats.count.get(a.id) || 0) || a.name.localeCompare(b.name));
  $("#pickerGrid").innerHTML =
    list
      .map(
        (i) => `<button type="button" class="pick${inPlate.has(i.id) ? " in" : ""}" data-pick="${i.id}" title="${esc(i.name)} — ${perText(i)}">
        <span class="e" style="${tint(i.icon)}">${esc(i.icon)}</span><span class="nm">${esc(i.name)}</span></button>`,
      )
      .join("") +
    `<button type="button" class="pick new" data-newing><span class="e">＋</span><span class="nm">${q ? `New “${esc(q)}”` : "New ingredient"}</span></button>`;
}

function renderMealContext() {
  const el = $("#mealContext");
  const t = !editingTemplate ? savedOf(draft) : null;
  let html = "";
  if (editingTemplate === "new") html = "★ New saved meal · it won't be logged on any day until you use it.";
  else if (editingTemplate) html = "★ Editing a saved meal · meals you've already logged stay as they are.";
  else if (t && draftStar) html = `From your saved meal <b>${esc(t.name)}</b> · changes here only apply to this day.`;
  el.innerHTML = html;
  el.hidden = !html;
}

function renderStar() {
  const b = $("#mealStar");
  b.classList.toggle("on", draftStar);
  b.setAttribute("aria-pressed", draftStar);
  b.innerHTML = draftStar ? `<span class="s">★</span> Saved` : `<span class="s">☆</span> Save`;
  b.title = draftStar
    ? "In your saved meals. Click to remove it from them (edit saved meals in the Pantry)."
    : "Save this meal to log it again in one click";
}

/** One-click refill from a saved meal (only when logging a new meal). */
function renderSavedRow() {
  const row = $("#savedRow");
  const list = [...state.savedMeals].sort((a, b) => a.name.localeCompare(b.name));
  row.hidden = !!draft.id || !!editingTemplate || !list.length;
  if (row.hidden) return;
  row.innerHTML = `<h4>★ your saved meals</h4><div class="chips">${list
    .map((t) => `<button type="button" class="chip${draft.savedId === t.id ? " on" : ""}" data-saved="${t.id}">${t.mode === "quick" ? "🛍️" : esc(t.items[0]?.icon || "🍽️")} ${esc(t.name)} · <b>${fmt(mealKcal(t))}</b> kcal${proteinMissing(t) && !mealProtein(t) ? "" : ` · ${fmtP(mealProtein(t))}`}</button>`)
    .join("")}</div>`;
}

function fillFromSaved(t) {
  Object.assign(draft, {
    name: t.name, mode: t.mode, note: t.note || "", savedId: t.id,
    items: structuredClone(t.items || []), kcal: t.mode === "quick" ? t.kcal : 0,
    protein: t.mode === "quick" ? (t.protein ?? null) : null,
  });
  draftStar = true;
  $("#mealName").value = t.name;
  $("#quickKcal").value = t.mode === "quick" ? t.kcal : "";
  $("#quickProtein").value = t.mode === "quick" && proteinOf({ protein: t.protein }) !== null ? t.protein : "";
  setMode(t.mode);
  renderMealContext();
  renderPlateList();
  renderPicker();
  renderStar();
  renderSavedRow();
  updateTotal();
}

function renderRecent() {
  const recents = recentMeals("quick", 8);
  $("#recentQuick").innerHTML = recents.length
    ? `<h4>recently eaten out</h4><div class="chips">${recents
        .map((m) => `<button type="button" class="chip" data-quick="${m.id}">${esc(m.name)} · <b>${fmt(m.kcal)}</b>${proteinOf({ protein: m.protein }) !== null ? ` · ${fmtP(m.protein)}` : ""}</button>`)
        .join("")}</div>`
    : "";
}

function addToPlate(ing) {
  const existing = draft.items.findIndex((i) => i.ingredientId === ing.id);
  if (existing < 0) {
    const portion = ing.portion ? { ...ing.portion } : null;
    const item = { ingredientId: ing.id, name: ing.name, icon: ing.icon, unit: ing.unit, kcalPer: ing.kcal, proteinPer: proteinOf(ing), portion, qty: 1, as: "base" };
    const last = draftStats.lastQty.get(ing.id);
    const ms = measuresOf(item);
    if (last && ms.some((m) => m.id === last.as)) Object.assign(item, last);
    else if (ing.unit !== "pc") {
      // default to one portion when there is one (1 slice of bread, 1 tbsp of oil), else 100 g
      if (ms.length > 1) item.as = "alt";
      else item.qty = 100;
    }
    draft.items.push(item);
    renderPlateList();
    renderPicker();
    updateTotal();
  }
  const idx = existing < 0 ? draft.items.length - 1 : existing;
  const input = $(`[data-qty="${idx}"]`);
  input?.focus();
  input?.select();
}

function updateTotal() {
  const quick = draft.mode === "quick";
  const k = quick ? Number($("#quickKcal").value) || 0 : draft.items.reduce((s, it) => s + itemKcal(it), 0);
  $("#mealTotal").textContent = fmt(k);
  const pv = $("#quickProtein").value;
  const g = quick ? Number(pv) || 0 : draft.items.reduce((s, it) => s + itemProtein(it), 0);
  const miss = quick ? pv === "" : draft.items.some((it) => proteinOf(it) === null);
  const el = $("#mealProt");
  el.hidden = quick ? pv === "" : !draft.items.length;
  el.innerHTML = miss && !quick && !g ? "protein ?" : `<b>${fmtP(g)}${miss && !quick ? "+" : ""}</b> protein`;
  el.title = miss && !quick ? "Some ingredients have no protein value yet: click ✎ edit on them to add it" : "";
}

function autoName(d) {
  if (d.mode === "quick") return `${typeOf(d.type).label.replace(/s$/, "")} out`;
  const names = d.items.map((i) => i.name.replace(/\s*\(.*?\)\s*/g, "").trim());
  if (names.length <= 1) return names[0] || typeOf(d.type).label;
  if (names.length <= 3) return names.slice(0, -1).join(", ") + " & " + names.at(-1);
  return `${names.slice(0, 2).join(", ")} & ${names.length - 2} more`;
}

/* Same food? (ignores name and type) */
const sameFood = (a, b) =>
  a.mode === b.mode &&
  (a.mode === "quick"
    ? Number(a.kcal) === Number(b.kcal) && (a.protein ?? null) === (b.protein ?? null)
    : JSON.stringify((a.items || []).map((i) => [i.ingredientId, Number(i.qty), i.as || "base", i.kcalPer, i.proteinPer ?? null])) ===
      JSON.stringify((b.items || []).map((i) => [i.ingredientId, Number(i.qty), i.as || "base", i.kcalPer, i.proteinPer ?? null])));

function saveMeal() {
  draft.name = $("#mealName").value.trim();
  if (draft.mode === "quick") {
    const k = Number($("#quickKcal").value);
    if (!(k > 0)) return nudge($("#quickKcal"), "Enter the meal's total calories");
    const pv = $("#quickProtein").value;
    const g = pv === "" ? null : Number(pv);
    if (g !== null && !(g >= 0)) return nudge($("#quickProtein"), "Protein must be 0 g or more");
    if (g !== null && g * 4 > k * 1.05) return nudge($("#quickProtein"), `${fmt(g)} g of protein alone is ${fmt(g * 4)} kcal, more than the meal`);
    draft.kcal = Math.round(k);
    draft.protein = g === null ? null : Math.round(g * 10) / 10;
    draft.items = [];
  } else {
    draft.items = draft.items.filter((i) => Number(i.qty) > 0);
    if (!draft.items.length) return nudge($("#pickerSearch"), "Add at least one ingredient");
    delete draft.kcal;
    delete draft.protein;
  }
  if (!draft.name) draft.name = autoName(draft);

  if (editingTemplate) return saveTemplateEdit();

  // saved meals: create one, or drop it. An existing saved meal is never changed from here.
  const wasSaved = savedOf(draft);
  let restoreSaved = null;
  if (draftStar) saveTemplate(draft);
  else if (wasSaved) restoreSaved = unsaveTemplate(wasSaved);
  if (!draftStar) delete draft.savedId;
  const newlySaved = draftStar && !wasSaved;
  const tpl = savedOf(draft);
  const differs = tpl && !newlySaved && !sameFood(tpl, draft);

  const meals = day(current).meals;
  if (draft.id) {
    const i = meals.findIndex((m) => m.id === draft.id);
    if (i >= 0) meals[i] = draft;
  } else {
    draft.id = uid();
    draft.createdAt = new Date().toISOString();
    meals.push(draft);
  }
  closeDialog($("#mealDialog"));
  commit();
  const logged = draft;
  const head = `${typeOf(logged.type).emoji} ${esc(logged.name)} · ${fmt(mealKcal(logged))} kcal${logged.mode === "quick" && proteinMissing(logged) ? "" : " · " + mealProtText(logged)}`;
  if (restoreSaved)
    toast(`${head} · ☆ removed from saved meals`, () => {
      restoreSaved();
      logged.savedId = wasSaved.id;
      commit();
    });
  else if (differs)
    // the day's version changed but the saved meal didn't: offer to update it too
    toast(`${head} · ★ “${esc(tpl.name)}” unchanged`, () => {
      const before = structuredClone(tpl);
      Object.assign(tpl, templateContent(logged), { name: tpl.name, type: tpl.type });
      commit();
      toast(`★ “${esc(tpl.name)}” updated`, () => { Object.assign(tpl, before); commit(); });
    }, "Update saved meal too");
  else toast(`${head}${newlySaved ? " · ★ saved for next time" : ""}`);
}

/* Save the form into a saved meal (Pantry → ✎ Edit / New saved meal). Logged meals are untouched. */
function saveTemplateEdit() {
  const content = templateContent(draft);
  let undo, msg;
  if (editingTemplate === "new") {
    const t = { id: uid(), ...content };
    state.savedMeals.push(t);
    undo = () => unsaveTemplate(t);
    msg = `★ ${esc(t.name)} added to saved meals`;
  } else {
    const t = editingTemplate, before = structuredClone(t);
    Object.assign(t, content);
    if (content.mode !== "quick") {
      delete t.kcal;
      delete t.protein;
    }
    undo = () => {
      for (const k of Object.keys(t)) delete t[k];
      Object.assign(t, before);
    };
    msg = `★ ${esc(t.name)} saved · ${fmt(mealKcal(t))} kcal · ${mealProtText(t)}`;
  }
  editingTemplate = null;
  closeDialog($("#mealDialog"));
  commit();
  toast(msg, () => { undo(); commit(); });
}

function nudge(el, msg) {
  el.focus();
  el.animate(
    [{ transform: "translateX(0)" }, { transform: "translateX(-6px)" }, { transform: "translateX(6px)" }, { transform: "translateX(0)" }],
    { duration: 260 },
  );
  toast(msg);
}

/* ═══════════════════════════ ingredient dialog ═══════════════════════════ */

let ingDraft = null;
let ingOnSave = null;

function openIngredient(ing, { name = "", onSave = null } = {}) {
  ingDraft = ing ? { ...ing } : { id: null, name, icon: "🥕", unit: "g", kcal: "", protein: null, custom: true };
  ingOnSave = onSave;
  $("#ingTitle").textContent = ing ? "Edit ingredient" : "New ingredient";
  $("#ingName").value = ingDraft.name;
  $("#ingKcal").value = ingDraft.kcal;
  $("#ingProtein").value = proteinOf(ingDraft) ?? "";
  $("#ingUnit").value = ingDraft.unit;
  $("#ingPortionName").value = ingDraft.portion?.name || "";
  $("#ingPortionSize").value = ingDraft.portion?.size || "";
  updatePortionUI();
  $("#ingEmojiCustom").value = "";
  $("#emojiSearch").value = "";
  $("#ingError").textContent = "";
  $("#deleteIngBtn").hidden = !ing;
  const used = ing ? mealsUsing(ing.id).length : 0;
  $("#ingSync").hidden = !used;
  $("#ingSyncBox").checked = false;
  $("#ingSyncTitle").textContent = `Also update the ${used === 1 ? "meal" : `${used} meals`} already logged with it`;
  if (!ing && name) suggestEmoji(name);
  setIngIcon(ingDraft.icon, false);
  renderEmojiGrid();
  $("#ingDialog").showModal();
  (ing ? $("#ingKcal") : $("#ingName")).focus();
}

function updatePortionUI() {
  const unit = $("#ingUnit").value;
  const name = $("#ingPortionName").value.trim() || "piece";
  const size = Number($("#ingPortionSize").value) || 0;
  const kcal = Number($("#ingKcal").value) || 0;
  $("#portionUnit").textContent = unit === "pc" ? "g" : unit;
  $("#portionTitle").innerHTML =
    unit === "pc"
      ? `Piece name &amp; weight <em class="muted">— optional; the weight lets you log grams too</em>`
      : `Count it in pieces too <em class="muted">— optional</em>`;
  let hint = "";
  if (unit === "pc") {
    if (size > 0 && kcal) hint = `You can log “${plural(name, 2)}” or grams · 100 g ≈ ${fmt((kcal / size) * 100)} kcal`;
    else hint = `e.g. 1 bar = 45 g. Without a weight you log ${plural(name, 2)} only.`;
  } else if (size > 0) {
    hint = `You can log ${unit} or ${plural(name, 2)}${kcal ? ` · 1 ${name} ≈ ${nf1.format((kcal * size) / 100)} kcal` : ""}`;
  } else hint = unit === "g" ? "e.g. 1 almond = 1.2 g · 1 slice = 30 g · 1 tbsp = 15 g" : "e.g. 1 glass = 250 ml · 1 tbsp = 15 ml";
  $("#portionHint").textContent = hint;
  $("#ingProteinPer").textContent = unit === "pc" ? `g / ${$("#ingPortionName").value.trim() || "piece"}` : `g / 100 ${unit}`;
}

function setIngIcon(icon, pop = true) {
  ingDraft.icon = icon;
  const p = $("#ingPreview");
  p.textContent = icon;
  p.setAttribute("style", tint(icon));
  if (pop) {
    p.classList.remove("pop");
    void p.offsetWidth;
    p.classList.add("pop");
  }
  for (const b of $$("#emojiGrid button")) b.classList.toggle("on", b.dataset.emoji === icon);
}

function renderEmojiGrid() {
  const q = $("#emojiSearch").value.trim().toLowerCase();
  const list = EMOJI_LIBRARY.filter(([, kw]) => !q || kw.includes(q));
  $("#emojiGrid").innerHTML = list.length
    ? list
        .map(([e, kw]) => `<button type="button" data-emoji="${e}" title="${esc(kw.split(" ")[0])}" class="${e === ingDraft.icon ? "on" : ""}">${e}</button>`)
        .join("")
    : `<span class="muted" style="grid-column:1/-1;padding:8px">No match — type or paste any emoji in the box on the left.</span>`;
}

/* While naming a new ingredient, guess a fitting icon (until the user picks one). */
let iconTouched = false;
function suggestEmoji(name) {
  if (iconTouched) return;
  const STOP = new Set(["raw", "cooked", "dry", "dried", "fresh", "whole", "canned", "water", "smoked", "plain", "light", "the", "and", "with", "homemade", "frozen"]);
  const words = name.toLowerCase().split(/[^a-zà-ÿ]+/).filter((w) => w.length > 2 && !STOP.has(w));
  for (const w of words) {
    const stem = w.replace(/(es|s)$/, "");
    // 1) an ingredient already in the pantry with that word ("Smoked salmon" → Salmon's 🐟)
    const twin = state.ingredients.find((i) =>
      i.name.toLowerCase().split(/[^a-zà-ÿ]+/).some((k) => k === w || k === stem || k.replace(/(es|s)$/, "") === stem),
    );
    if (twin) {
      if (twin.icon !== ingDraft.icon) setIngIcon(twin.icon);
      return;
    }
    // 2) the icon library's keywords
    const hit = EMOJI_LIBRARY.find(([, kw]) => kw.split(" ").some((k) => k === w || k === stem || (stem.length > 3 && k.startsWith(stem))));
    if (hit) {
      if (hit[0] !== ingDraft.icon) setIngIcon(hit[0]);
      return;
    }
  }
}

function saveIngredient() {
  const name = $("#ingName").value.trim();
  const kcal = Number($("#ingKcal").value);
  const unit = $("#ingUnit").value;
  const err = $("#ingError");
  if (!name) return ((err.textContent = "Give it a name."), $("#ingName").focus());
  if ($("#ingKcal").value === "" || !(kcal >= 0)) return ((err.textContent = "How many calories?"), $("#ingKcal").focus());
  const pv = $("#ingProtein").value;
  const protein = pv === "" ? null : Math.round(Number(pv) * 10) / 10;
  if (protein !== null && !(protein >= 0)) return ((err.textContent = "Protein must be 0 g or more."), $("#ingProtein").focus());
  if (protein !== null && protein * 4 > kcal * 1.05)
    return ((err.textContent = `${nf1.format(protein)} g of protein is ${fmt(protein * 4)} kcal on its own: check the calories or the protein.`), $("#ingProtein").focus());
  const dupe = state.ingredients.find((i) => i.name.toLowerCase() === name.toLowerCase() && i.id !== ingDraft.id);
  if (dupe) return ((err.textContent = `“${dupe.name}” is already in your pantry.`), $("#ingName").focus());

  const pName = $("#ingPortionName").value.trim().toLowerCase();
  const pSize = Number($("#ingPortionSize").value) || 0;
  if ($("#ingPortionSize").value !== "" && !(pSize > 0))
    return ((err.textContent = "The portion size must be more than 0."), $("#ingPortionSize").focus());
  const portion =
    pSize > 0 ? { name: pName || "piece", size: pSize } : unit === "pc" && pName ? { name: pName, size: null } : null;
  if (unit !== "pc" && pName && !pSize)
    return ((err.textContent = `How many ${unit} is 1 ${pName}? (or clear the portion name)`), $("#ingPortionSize").focus());

  let saved, msg, undo;
  if (ingDraft.id) {
    saved = state.ingredients.find((i) => i.id === ingDraft.id);
    const before = structuredClone(saved);
    Object.assign(saved, { name, kcal, protein, unit, icon: ingDraft.icon, portion });
    const touched = !$("#ingSync").hidden && $("#ingSyncBox").checked ? mealsUsing(saved.id) : [];
    // saved meals are for the future, so they always follow the pantry
    const templates = state.savedMeals.filter((t) => (t.items || []).some((it) => it.ingredientId === saved.id));
    const backups = [...touched, ...templates].map((m) => [m, structuredClone(m.items)]);
    let kept = 0;
    for (const m of touched) for (const it of m.items) if (it.ingredientId === saved.id && !resnapshot(it, saved)) kept++;
    for (const t of templates) for (const it of t.items) if (it.ingredientId === saved.id) resnapshot(it, saved);
    msg = `${esc(saved.icon)} ${esc(saved.name)} updated${touched.length ? ` in the pantry and ${touched.length} logged meal${touched.length === 1 ? "" : "s"}` : ""}`;
    if (kept) msg += ` (${kept} kept ${kept === 1 ? "its" : "their"} calories: the unit changed)`;
    undo = () => {
      Object.assign(saved, before);
      for (const [m, items] of backups) m.items = items;
      commit();
    };
  } else {
    saved = { id: uid(), name, kcal, protein, unit, icon: ingDraft.icon, portion, custom: true };
    state.ingredients.push(saved);
    msg = `${esc(saved.icon)} ${esc(saved.name)} added to your pantry`;
  }
  closeDialog($("#ingDialog"));
  commit();
  if (ingOnSave) ingOnSave(saved);
  else toast(msg, undo);
}

/** Logged meals (built from ingredients) that use this ingredient. */
function mealsUsing(id) {
  const out = [];
  for (const d of Object.values(state.days))
    for (const m of d.meals || []) if (m.mode !== "quick" && (m.items || []).some((it) => it.ingredientId === id)) out.push(m);
  return out;
}

/* Refresh a logged item from its (edited) ingredient, keeping what was entered:
   "15 almonds" stays 15 almonds, "120 g" stays 120 g. Returns false when the
   unit changed, since the old amount can't be carried over. */
function resnapshot(it, ing) {
  it.name = ing.name;
  it.icon = ing.icon;
  if (it.unit !== ing.unit) return false;
  const oldSize = Number(it.portion?.size) || 0;
  it.kcalPer = ing.kcal;
  it.proteinPer = proteinOf(ing);
  it.portion = ing.portion ? { ...ing.portion } : null;
  if ((it.as || "base") === "alt" && measuresOf(it).length < 2) {
    // the portion was removed: express the amount in the base unit instead
    it.qty = roundTo(it.unit === "pc" ? it.qty / oldSize : it.qty * oldSize, 0.1);
    it.as = "base";
  }
  return true;
}

function deleteIngredient() {
  const idx = state.ingredients.findIndex((i) => i.id === ingDraft.id);
  if (idx < 0) return;
  const [removed] = state.ingredients.splice(idx, 1);
  closeDialog($("#ingDialog"));
  commit();
  toast(`${esc(removed.icon)} ${esc(removed.name)} removed (past meals keep it)`, () => {
    state.ingredients.splice(idx, 0, removed);
    commit();
  });
}

/* ═══════════════════════════ exercise dialog ═══════════════════════════ */

let exDraft = null;
let exKcalTouched = false;
const exPreset = (name) => EXERCISES.find(([n]) => n === name);

function openExercise(ex) {
  exDraft = ex ? { ...ex } : { id: null, name: "", icon: "", kcal: "", minutes: "" };
  exKcalTouched = !!ex;
  $("#exName").value = exDraft.name;
  $("#exKcal").value = exDraft.kcal || "";
  $("#exMinutes").value = exDraft.minutes || "";
  $("#exWeight").value = state.settings.weight || "";
  $("#deleteExBtn").hidden = !ex;
  $("#saveExBtn").textContent = ex ? "Save changes" : "Save";
  renderExGrid();
  renderExRecent();
  updateExHint();
  $("#exDialog").showModal();
  (ex ? $("#exKcal") : $("#exName")).focus();
}

function renderExGrid() {
  $("#exGrid").innerHTML = EXERCISES.map(
    ([n, e]) => `<button type="button" role="radio" aria-checked="${exDraft.name === n}" data-exp="${esc(n)}">
      <span class="e">${e}</span><span>${esc(n)}</span></button>`,
  ).join("");
}

function renderExRecent() {
  const out = [], seen = new Set();
  for (const k of Object.keys(state.days).sort().reverse())
    for (const x of [...(state.days[k].exercises || [])].reverse()) {
      const key = `${x.name}|${x.minutes}|${x.kcal}`.toLowerCase();
      if (seen.has(key) || out.length >= 6) continue;
      seen.add(key);
      out.push(x);
    }
  $("#recentEx").innerHTML = out.length
    ? `<h4>recent</h4><div class="chips">${out
        .map(
          (x, i) => `<button type="button" class="chip" data-exr="${i}">${esc(x.icon || "")} ${esc(x.name)}${x.minutes ? ` · ${fmt(x.minutes)} min` : ""} · <b>${fmt(x.kcal)}</b></button>`,
        )
        .join("")}</div>`
    : "";
  $("#recentEx")._items = out;
}

/* kcal ≈ MET × kg × hours, filled in until the user types their own number */
function updateExHint() {
  const preset = exPreset($("#exName").value.trim());
  const met = preset?.[2] || 0;
  const min = Number($("#exMinutes").value) || 0;
  const kg = Number($("#exWeight").value) || 0;
  const hint = $("#exHint");
  if (!met) {
    hint.textContent = "Enter what your watch or the machine says.";
    return;
  }
  const est = Math.round(met * kg * (min / 60));
  if (min && kg) {
    hint.innerHTML = `≈ <b>${fmt(est)}</b> kcal estimated`;
    if (!exKcalTouched) $("#exKcal").value = est;
  } else hint.textContent = !kg ? "Add your weight to get an estimate" : "Add a duration to get an estimate";
}

function saveExercise() {
  const name = $("#exName").value.trim() || "Exercise";
  const kcal = Math.round(Number($("#exKcal").value));
  if (!(kcal > 0)) return nudge($("#exKcal"), "How many calories did you burn?");
  const minutes = Math.round(Number($("#exMinutes").value)) || null;
  const kg = Number($("#exWeight").value) || null;
  if (kg && kg !== state.settings.weight) setWeight(kg);
  const icon = exPreset(name)?.[1] || exDraft.icon || "✨";
  const list = (day(current).exercises ??= []);
  if (exDraft.id) {
    const i = list.findIndex((x) => x.id === exDraft.id);
    if (i >= 0) list[i] = { ...list[i], name, icon, kcal, minutes };
  } else list.push({ id: uid(), name, icon, kcal, minutes, createdAt: new Date().toISOString() });
  closeDialog($("#exDialog"));
  commit();
  toast(`${esc(icon)} ${esc(name)} · ${fmt(kcal)} kcal burned`);
}

function deleteExercise() {
  const list = day(current).exercises || [];
  const idx = list.findIndex((x) => x.id === exDraft.id);
  if (idx < 0) return;
  const [removed] = list.splice(idx, 1);
  const k = current;
  closeDialog($("#exDialog"));
  commit();
  toast(`🗑 ${esc(removed.name)} deleted`, () => {
    (day(k).exercises ??= []).splice(idx, 0, removed);
    commit();
  });
}

/* ═══════════════════════════ goal dialog ═══════════════════════════ */

function openGoal() {
  $("#goalInput").value = state.settings.goal;
  $("#goalChips").innerHTML = [1500, 1800, 2000, 2200, 2500, 2800]
    .map((g) => `<button type="button" class="chip" data-goal="${g}">${fmt(g)}</button>`)
    .join("");
  $("#goalHint").innerHTML = profileReady()
    ? `Your maintenance is about <b>${fmt(maintenance())} kcal</b>. <a href="#body">Plan your pace →</a>`
    : `<a href="#body">Work out a goal from your body →</a>`;
  $("#goalDialog").showModal();
  $("#goalInput").select();
}

/* ═══════════════════════════ tooltip & toast ═══════════════════════════ */

const tip = $("#tooltip");
function showTip(e, html) {
  tip.innerHTML = html;
  tip.hidden = false;
  const x = clamp(e.clientX, 80, window.innerWidth - 80);
  tip.style.left = x + "px";
  tip.style.top = e.clientY + "px";
}
function hideTip() {
  tip.hidden = true;
}
function showSegTip(type, e) {
  const t = typeOf(type);
  const meals = dayMeals(current).filter((m) => m.type === type);
  const v = meals.reduce((s, m) => s + mealKcal(m), 0);
  showTip(
    e,
    `<span class="tt-sw" style="background:var(${t.color})"></span>${t.label} · <b>${fmt(v)}</b> kcal<br>${Math.round((v / dayBudget(current)) * 100)}% of today's budget · ${meals.length} meal${meals.length === 1 ? "" : "s"}`,
  );
}

let toastTimer;
function toast(html, undo, label = "Undo") {
  const el = $("#toast");
  el.innerHTML = `<span>${html}</span>${undo ? `<button type="button">${esc(label)}</button>` : ""}`;
  el.hidden = false;
  el.style.animation = "none";
  void el.offsetWidth;
  el.style.animation = "";
  if (undo)
    el.querySelector("button").onclick = () => {
      undo();
      el.hidden = true;
    };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), undo ? (label === "Undo" ? 6000 : 9000) : 2600);
}

/* ═══════════════════════════ navigation & actions ═══════════════════════════ */

function goTo(k) {
  current = k;
  expanded.clear();
  render();
}

const viewFromHash = () => (["pantry", "body"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "journal");

function setView(v) {
  view = v;
  for (const t of $$(".tab")) t.setAttribute("aria-selected", t.dataset.view === v);
  for (const m of $$(".view")) m.hidden = m.dataset.view !== v;
  $("#fabDock").hidden = v !== "journal";
  if (location.hash.slice(1) !== v) history.replaceState(null, "", "#" + v);
  render();
}

function closeDialog(d) {
  d.close();
}

function applyTheme(t) {
  if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
  $("#themeBtn").textContent = { light: "☀️", dark: "🌙" }[t] || "🌗";
  $("#themeBtn").title = `Theme: ${t || "auto"} (click to switch)`;
  native?.postMessage({ type: "theme", theme: t || "auto" });
}

function exportData() {
  const name = `kcal-backup-${todayKey()}.json`;
  if (mac) return native.postMessage({ type: "export", name, data: JSON.stringify(state, null, 1) });
  const blob = new Blob([JSON.stringify(state, null, 1)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importData(file) {
  try {
    const data = JSON.parse(await file.text());
    if (!data || !Array.isArray(data.ingredients) || typeof data.days !== "object") throw new Error("shape");
    const n = Object.values(data.days).reduce((s, d) => s + (d.meals?.length || 0), 0);
    if (!confirm(`Replace your current journal with this file?\n\n${data.ingredients.length} ingredients · ${n} meals`)) return;
    state = normalize(data);
    commit();
    toast("📦 Journal imported");
  } catch {
    toast("⚠ That file doesn't look like a kcal backup");
  }
}

async function stopServer() {
  if (!confirm("Stop the kcal server?\n\nYour journal is saved. Open kcal again whenever you want to log more.")) return;
  clearTimeout(saveTimer);
  await save();
  try {
    await fetch("/api/shutdown", { method: "POST" });
  } catch {}
  backend = "local";
  document.body.innerHTML = `<div style="min-height:100vh;display:grid;place-content:center;text-align:center;gap:10px;padding:24px">
    <div style="font-size:64px">🍽️</div>
    <h1 class="display" style="font-style:italic;font-size:44px">See you at the next meal.</h1>
    <p class="muted">The kcal server is stopped and your journal is saved. You can close this tab.</p></div>`;
}

/* ═══════════════════════════ events ═══════════════════════════ */

function bind() {
  // tabs & routing
  for (const t of $$(".tab")) t.addEventListener("click", () => setView(t.dataset.view));
  window.addEventListener("hashchange", () => setView(viewFromHash()));

  // day navigation
  $("#prevDay").addEventListener("click", () => goTo(addDays(current, -1)));
  $("#nextDay").addEventListener("click", () => goTo(addDays(current, 1)));
  $("#todayBtn").addEventListener("click", () => goTo(todayKey()));
  $("#datePicker").addEventListener("change", (e) => e.target.value && goTo(e.target.value));

  // meals list
  $("#meals").addEventListener("click", (e) => {
    const add = e.target.closest("[data-add]");
    if (add) return openMeal(null, add.dataset.add);
    if (e.target.closest("[data-addex]")) return openExercise(null);
    const exb = e.target.closest("[data-ex]");
    if (exb) return openExercise(dayExercises(current).find((x) => x.id === exb.dataset.ex));
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const id = btn.dataset.id;
    const meals = day(current).meals;
    const meal = meals.find((m) => m.id === id);
    if (!meal) return;
    switch (btn.dataset.act) {
      case "toggle":
        expanded.has(id) ? expanded.delete(id) : expanded.add(id);
        renderMeals(Object.fromEntries(MEAL_TYPES.map((t) => [t.id, meals.filter((m) => m.type === t.id).reduce((s, m) => s + mealKcal(m), 0)])));
        break;
      case "edit":
        openMeal(meal);
        break;
      case "save": {
        const t = savedOf(meal);
        if (t) {
          const restore = unsaveTemplate(t);
          commit();
          toast(`☆ ${esc(meal.name)} removed from saved meals`, () => { restore(); commit(); });
        } else {
          saveTemplate(meal);
          commit();
          toast(`★ ${esc(meal.name)} saved. It's one click away next time you log a meal`, () => {
            unsaveTemplate(savedOf(meal));
            commit();
          });
        }
        break;
      }
      case "again": {
        const copy = { ...structuredClone(meal), id: uid(), createdAt: new Date().toISOString() };
        const target = todayKey();
        day(target).meals.push(copy);
        commit();
        toast(`↻ ${esc(meal.name)} logged ${target === current ? "again" : "for today"}`, () => {
          day(target).meals = day(target).meals.filter((m) => m.id !== copy.id);
          commit();
        });
        break;
      }
      case "delete": {
        const idx = meals.indexOf(meal);
        meals.splice(idx, 1);
        const k = current;
        commit();
        toast(`🗑 ${esc(meal.name)} deleted`, () => {
          day(k).meals.splice(idx, 0, meal);
          commit();
        });
        break;
      }
    }
  });

  $("#fab").addEventListener("click", () => openMeal(null));
  $("#fabEx").addEventListener("click", () => openExercise(null));

  // exercise dialog
  $("#exGrid").addEventListener("click", (e) => {
    const b = e.target.closest("[data-exp]");
    if (!b) return;
    $("#exName").value = b.dataset.exp === "Other" ? "" : b.dataset.exp;
    exDraft.name = $("#exName").value;
    exDraft.icon = exPreset(b.dataset.exp)?.[1] || "✨";
    renderExGrid();
    updateExHint();
    if (b.dataset.exp === "Other") $("#exName").focus();
    else if (!$("#exMinutes").value) $("#exMinutes").focus();
  });
  $("#exName").addEventListener("input", () => {
    exDraft.name = $("#exName").value.trim();
    renderExGrid();
    updateExHint();
  });
  $("#exMinutes").addEventListener("input", updateExHint);
  $("#exWeight").addEventListener("input", updateExHint);
  $("#exKcal").addEventListener("input", () => (exKcalTouched = $("#exKcal").value !== ""));
  $("#recentEx").addEventListener("click", (e) => {
    const c = e.target.closest("[data-exr]");
    if (!c) return;
    const x = $("#recentEx")._items[Number(c.dataset.exr)];
    $("#exName").value = exDraft.name = x.name;
    exDraft.icon = x.icon;
    $("#exMinutes").value = x.minutes || "";
    $("#exKcal").value = x.kcal;
    exKcalTouched = true;
    renderExGrid();
    updateExHint();
  });
  $("#exForm").addEventListener("submit", (e) => {
    e.preventDefault();
    saveExercise();
  });
  $("#deleteExBtn").addEventListener("click", deleteExercise);

  // meal dialog
  const md = $("#mealDialog");
  $("#mealType").addEventListener("click", (e) => {
    const b = e.target.closest("[data-type]");
    if (!b) return;
    draft.type = b.dataset.type;
    renderTypePick();
  });
  $("#mealMode").addEventListener("click", (e) => {
    const b = e.target.closest("[data-mode]");
    if (!b) return;
    setMode(b.dataset.mode);
    (b.dataset.mode === "quick" ? $("#quickKcal") : $("#pickerSearch")).focus();
  });
  $("#pickerSearch").addEventListener("input", renderPicker);
  $("#pickerSearch").addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const first = $("#pickerGrid [data-pick]");
    if (first) {
      addToPlate(state.ingredients.find((i) => i.id === first.dataset.pick));
      $("#pickerSearch").value = "";
      renderPicker();
    } else if ($("#pickerSearch").value.trim()) $("#pickerGrid [data-newing]").click();
  });
  $("#pickerGrid").addEventListener("click", (e) => {
    const p = e.target.closest("[data-pick]");
    if (p) return addToPlate(state.ingredients.find((i) => i.id === p.dataset.pick));
    if (e.target.closest("[data-newing]")) {
      const q = $("#pickerSearch").value.trim();
      openIngredient(null, {
        name: q ? q[0].toUpperCase() + q.slice(1) : "",
        onSave: (ing) => {
          draftStats = usageStats();
          $("#pickerSearch").value = "";
          renderPicker();
          addToPlate(ing);
        },
      });
    }
  });
  $("#plateList").addEventListener("input", (e) => {
    const idx = e.target.dataset.qty;
    if (idx == null) return;
    draft.items[idx].qty = Math.max(0, Number(e.target.value) || 0);
    const one = e.target.parentElement.querySelector(".unit-one");
    const m = measureOf(draft.items[idx]);
    if (one && m.portion) one.textContent = plural(m.label, draft.items[idx].qty);
    $(`[data-k="${idx}"]`).innerHTML = itemKcalHtml(draft.items[idx]);
    updateTotal();
  });
  $("#plateList").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.dataset.qty != null) {
      e.preventDefault();
      $("#pickerSearch").focus();
    }
  });
  $("#plateList").addEventListener("click", (e) => {
    const ed = e.target.closest("[data-edit]");
    if (ed) {
      const it = draft.items[Number(ed.dataset.edit)];
      const ing = state.ingredients.find((i) => i.id === it?.ingredientId);
      if (ing)
        openIngredient(ing, {
          onSave: (saved) => {
            for (const x of draft.items) {
              if (x.ingredientId !== saved.id || resnapshot(x, saved)) continue;
              // unit changed (e.g. per 100 g → per piece): start this item over in the new unit
              Object.assign(x, { unit: saved.unit, kcalPer: saved.kcal, proteinPer: proteinOf(saved), portion: saved.portion ? { ...saved.portion } : null, as: "base", qty: saved.unit === "pc" ? 1 : 100 });
            }
            renderPlateList();
            renderPicker();
            updateTotal();
          },
        });
      return;
    }
    const u = e.target.closest("[data-unit]");
    if (u) return switchUnit(Number(u.dataset.unit), u.dataset.as);
    const rm = e.target.closest("[data-rm]");
    if (rm) {
      draft.items.splice(Number(rm.dataset.rm), 1);
      renderPlateList();
      renderPicker();
      updateTotal();
      return;
    }
    const reuse = e.target.closest("[data-reuse]");
    if (reuse) {
      const src = recentMeals("ingredients", 50).find((m) => m.id === reuse.dataset.reuse);
      if (!src) return;
      draft.items = structuredClone(src.items);
      if (!$("#mealName").value.trim()) $("#mealName").value = src.name;
      renderPlateList();
      renderPicker();
      updateTotal();
    }
  });
  $("#quickKcal").addEventListener("input", updateTotal);
  $("#quickProtein").addEventListener("input", updateTotal);
  $("#mealStar").addEventListener("click", () => {
    draftStar = !draftStar;
    renderStar();
    renderMealContext();
  });
  $("#savedRow").addEventListener("click", (e) => {
    const c = e.target.closest("[data-saved]");
    const t = c && state.savedMeals.find((x) => x.id === c.dataset.saved);
    if (t) fillFromSaved(t);
  });
  $("#recentQuick").addEventListener("click", (e) => {
    const c = e.target.closest("[data-quick]");
    if (!c) return;
    const src = recentMeals("quick", 50).find((m) => m.id === c.dataset.quick);
    if (!src) return;
    $("#mealName").value = src.name;
    $("#quickKcal").value = src.kcal;
    $("#quickProtein").value = proteinOf({ protein: src.protein }) !== null ? src.protein : "";
    updateTotal();
  });
  $("#mealForm").addEventListener("submit", (e) => {
    e.preventDefault();
    saveMeal();
  });
  $("#deleteMealBtn").addEventListener("click", () => {
    if (editingTemplate && editingTemplate !== "new") {
      const t = editingTemplate;
      editingTemplate = null;
      const restore = unsaveTemplate(t);
      closeDialog(md);
      commit();
      return toast(`☆ ${esc(t.name)} removed from saved meals (logged meals stay)`, () => { restore(); commit(); });
    }
    const meals = day(current).meals;
    const idx = meals.findIndex((m) => m.id === draft.id);
    if (idx < 0) return;
    const [removed] = meals.splice(idx, 1);
    closeDialog(md);
    const k = current;
    commit();
    toast(`🗑 ${esc(removed.name)} deleted`, () => {
      day(k).meals.splice(idx, 0, removed);
      commit();
    });
  });

  // ingredient dialog
  $("#ingForm").addEventListener("submit", (e) => {
    e.preventDefault();
    saveIngredient();
  });
  for (const id of ["#ingUnit", "#ingPortionName", "#ingPortionSize", "#ingKcal", "#ingProtein"])
    $(id).addEventListener("input", updatePortionUI);
  $("#ingName").addEventListener("input", (e) => {
    if (!ingDraft.id) suggestEmoji(e.target.value);
  });
  $("#emojiGrid").addEventListener("click", (e) => {
    const b = e.target.closest("[data-emoji]");
    if (!b) return;
    iconTouched = true;
    setIngIcon(b.dataset.emoji);
  });
  $("#emojiSearch").addEventListener("input", renderEmojiGrid);
  $("#ingEmojiCustom").addEventListener("input", (e) => {
    const g = firstGrapheme(e.target.value);
    if (g) {
      iconTouched = true;
      e.target.value = g;
      setIngIcon(g);
    }
  });
  $("#deleteIngBtn").addEventListener("click", deleteIngredient);
  $("#ingDialog").addEventListener("close", () => (iconTouched = false));

  // body view
  const bodyInput = (id, fn) => $(id).addEventListener("input", (e) => { fn(e.target.value); commit(); });
  const num = (v, lo, hi) => { const n = Number(v); return n >= lo && n <= hi ? n : null; };
  $("#bSex").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-sex]");
    if (!btn) return;
    state.body.sex = btn.dataset.sex;
    commit();
  });
  bodyInput("#bAge", (v) => (state.body.age = num(v, 14, 100)));
  bodyInput("#bHeight", (v) => (state.body.height = num(v, 120, 230)));
  bodyInput("#bWeight", (v) => setWeight(num(v, 30, 300)));
  bodyInput("#bActivity", (v) => (state.body.activity = Number(v)));
  bodyInput("#bTarget", (v) => (state.body.target = num(v, 30, 300)));
  bodyInput("#bPaceDays", (v) => { const d = num(Math.round(v), 7, 365); if (d) state.body.paceDays = d; });
  bodyInput("#bPace", (v) => (state.body.paceDays = Number(v)));
  $("#bPaceDays").addEventListener("change", () => renderBody()); // snap an out-of-range entry back
  $("#bRange").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-range]");
    if (!btn) return;
    bodyRange = btn.dataset.range;
    renderBody();
  });
  $("#bPlan").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-pace]");
    if (!btn) return;
    state.body.paceDays = Number(btn.dataset.pace);
    commit();
  });
  $("#bUseGoal").addEventListener("click", (e) => {
    const g = Number(e.currentTarget.dataset.goal);
    const prev = state.settings.goal;
    state.settings.goal = g;
    commit();
    toast(`🎯 Daily goal set to ${fmt(g)} kcal`, () => { state.settings.goal = prev; commit(); });
  });
  $("#goalHint").addEventListener("click", (e) => { if (e.target.closest("a")) closeDialog($("#goalDialog")); });

  // goal dialog
  $("#goalChips").addEventListener("click", (e) => {
    const c = e.target.closest("[data-goal]");
    if (c) $("#goalInput").value = c.dataset.goal;
  });
  $("#goalForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const g = Math.round(Number($("#goalInput").value));
    if (!(g >= 500 && g <= 10000)) return nudge($("#goalInput"), "Pick a goal between 500 and 10,000 kcal");
    state.settings.goal = g;
    closeDialog($("#goalDialog"));
    commit();
    toast(`🎯 Daily goal set to ${fmt(g)} kcal`);
  });

  // generic close buttons + backdrop click
  for (const d of $$("dialog")) {
    for (const b of $$("[data-close]", d)) b.addEventListener("click", () => closeDialog(d));
    d.addEventListener("mousedown", (e) => {
      if (e.target === d) closeDialog(d);
    });
  }

  // pantry
  $("#pantrySearch").addEventListener("input", renderPantry);
  $("#pantryFilter").addEventListener("click", (e) => {
    const b = e.target.closest("[data-filter]");
    if (!b) return;
    pantryFilter = b.dataset.filter;
    for (const x of $$("#pantryFilter button")) x.classList.toggle("on", x === b);
    renderPantry();
  });
  $("#savedSection").addEventListener("click", (e) => {
    if (e.target.closest("[data-new-saved]")) return openMeal(null, null, { template: "new" });
    const ed = e.target.closest("[data-edit-saved]");
    if (ed) {
      const t = state.savedMeals.find((x) => x.id === ed.dataset.editSaved);
      return t && openMeal(null, null, { template: t });
    }
    const log = e.target.closest("[data-log-saved]");
    const rm = e.target.closest("[data-unsave]");
    const t = state.savedMeals.find((x) => x.id === (log || rm)?.dataset[log ? "logSaved" : "unsave"]);
    if (!t) return;
    if (log) {
      current = todayKey();
      openMeal(null, t.type);
      fillFromSaved(t);
    } else {
      const restore = unsaveTemplate(t);
      commit();
      toast(`☆ ${esc(t.name)} removed from saved meals`, () => { restore(); commit(); });
    }
  });
  $("#pantryGrid").addEventListener("click", (e) => {
    const c = e.target.closest(".ing-card");
    if (!c) return;
    if (c.dataset.new != null) {
      const q = $("#pantrySearch").value.trim();
      return openIngredient(null, { name: q ? q[0].toUpperCase() + q.slice(1) : "" });
    }
    openIngredient(state.ingredients.find((i) => i.id === c.dataset.id));
  });
  $("#newIngredientBtn").addEventListener("click", () => openIngredient(null));

  // menu
  const menu = $("#menu");
  $("#menuBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
    $("#menuBtn").setAttribute("aria-expanded", !menu.hidden);
  });
  document.addEventListener("click", (e) => {
    if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true;
  });
  menu.addEventListener("click", (e) => {
    const a = e.target.closest("[data-action]")?.dataset.action;
    if (!a) return;
    menu.hidden = true;
    if (a === "goal") openGoal();
    if (a === "export") exportData();
    if (a === "import") $("#importFile").click();
    if (a === "stop") stopServer();
  });
  $("#importFile").addEventListener("change", (e) => {
    const f = e.target.files[0];
    if (f) importData(f);
    e.target.value = "";
  });

  // theme
  $("#themeBtn").addEventListener("click", () => {
    let t = null;
    try { t = localStorage.getItem(LS_THEME); } catch {}
    const next = t === null ? "light" : t === "light" ? "dark" : null;
    try { next ? localStorage.setItem(LS_THEME, next) : localStorage.removeItem(LS_THEME); } catch {}
    applyTheme(next);
    render();
  });

  // keyboard
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.querySelector("dialog[open]")) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
    if (view !== "journal") return;
    if (e.key === "ArrowLeft") goTo(addDays(current, -1));
    else if (e.key === "ArrowRight") goTo(addDays(current, 1));
    else if (e.key.toLowerCase() === "t") goTo(todayKey());
    else if (e.key.toLowerCase() === "e") {
      e.preventDefault();
      openExercise(null);
    } else if (e.key.toLowerCase() === "n") {
      e.preventDefault();
      openMeal(null);
    }
  });

  // keep the charts crisp on resize
  let rz;
  window.addEventListener("resize", () => {
    clearTimeout(rz);
    rz = setTimeout(() => (view === "journal" ? renderWeek() : view === "body" && renderBody()), 120);
  });

  // roll over to the new day if the app stays open past midnight
  let lastToday = todayKey();
  setInterval(() => {
    const t = todayKey();
    if (t !== lastToday) {
      if (current === lastToday) current = t;
      lastToday = t;
      render();
    }
  }, 60_000);
}

/* ═══════════════════════════ boot ═══════════════════════════ */

(async function init() {
  let theme = null;
  try { theme = localStorage.getItem(LS_THEME); } catch {}
  applyTheme(theme);
  state = await load();
  $("#stopServerBtn").hidden = backend !== "server" || !!native;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushSave();
  });
  if (backend === "local") setSaveState("local");
  else if (!saveTimer) setSaveState("saved");
  buildPlate();
  bind();
  setView(viewFromHash());
  native?.postMessage({ type: "log", msg: `journal loaded (${backend}): ${state.ingredients.length} ingredients, ${Object.keys(state.days).length} days` });
})();
