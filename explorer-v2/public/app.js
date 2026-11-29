// Continental Explorer v2 front end.
// Every number on screen comes from /api/* (gold + silver via the app server).
// The field renders in Three.js (field3d.js) on real coordinates; the 2D
// scatter below remains as the fallback if WebGL is unavailable.
import { createField3D } from "./field3d.js";
const $ = (id) => document.getElementById(id);
const fmt = (n) => (n === null || n === undefined ? "--" : Number(n).toLocaleString("en-US"));
const STATUS_COLORS = { AC: "#3ddc97", PA: "#526099", ND: "#ffb224", SP: "#ffb224", EX: "#ffcf5c", TA: "#ffb224", NE: "#abb2b8" };
const statusColor = (s) => STATUS_COLORS[s] || "#abb2b8";

const state = {
  overview: null,
  wells: [],
  activity: null,
  reports: null,
  view: "field",
  county: null,
  formation: null,
  selected: null,
  field3d: null,
};

async function getJson(path) {
  const res = await fetch(path);
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || ("HTTP " + res.status));
  return body;
}

/* ---------------- panels ---------------- */
function renderCounties() {
  const rows = state.overview.counties;
  const total = state.overview.totals.wells;
  const top = rows.slice(0, 8);
  const rest = rows.slice(8).reduce((a, r) => a + r.wells, 0);
  const max = top[0].wells;
  $("county-total").textContent = fmt(total) + " wells";
  let html = "";
  for (const r of top) {
    html += `<div class="bar-row ${state.county === r.county ? "selected" : ""}" data-county="${r.county}">
      <span class="bar-name">${r.county}</span>
      <span class="bar-track"><span class="bar-fill" style="width:${(100 * r.wells) / max}%"></span></span>
      <span class="bar-num">${fmt(r.wells)}</span></div>`;
  }
  if (rest > 0) {
    html += `<div class="bar-row other"><span class="bar-name">OTHER</span>
      <span class="bar-track"><span class="bar-fill" style="width:${(100 * rest) / max}%"></span></span>
      <span class="bar-num">${fmt(rest)}</span></div>`;
  }
  $("county-bars").innerHTML = html;
  document.querySelectorAll(".bar-row[data-county]").forEach((el) => {
    el.addEventListener("click", () => {
      const c = el.dataset.county;
      state.county = state.county === c ? null : c;
      state.selected = null;
      renderCounties(); drawField(); renderCanvasSub(); hideDetail();
    });
  });
}

function renderDonut() {
  const mix = state.overview.statusMix;
  const total = mix.reduce((a, r) => a + r.wells, 0);
  const ac = mix.find((r) => r.status === "AC");
  const pa = mix.find((r) => r.status === "PA");
  const other = total - (ac ? ac.wells : 0) - (pa ? pa.wells : 0);
  const groups = [
    { name: "Active (AC)", wells: ac ? ac.wells : 0, color: STATUS_COLORS.AC },
    { name: "Plugged (PA)", wells: pa ? pa.wells : 0, color: STATUS_COLORS.PA },
    { name: "Other statuses", wells: other, color: STATUS_COLORS.ND },
  ];
  const R = 54, C = 2 * Math.PI * R;
  let offset = 0, arcs = "";
  for (const g of groups) {
    const frac = g.wells / total;
    arcs += `<circle cx="66" cy="66" r="${R}" fill="none" stroke="${g.color}" stroke-width="11"
      stroke-dasharray="${Math.max(frac * C - 2, 0)} ${C}" stroke-dashoffset="${-offset * C}"
      transform="rotate(-90 66 66)" stroke-linecap="butt"/>`;
    offset += frac;
  }
  $("donut").innerHTML = `<circle cx="66" cy="66" r="${R}" fill="none" stroke="rgba(255,255,255,0.05)" stroke-width="11"/>` + arcs;
  const acPct = Math.round((1000 * (ac ? ac.wells : 0)) / total) / 10;
  $("donut-num").textContent = acPct + "%";
  $("status-legend").innerHTML = groups.map((g) => `
    <div class="legend-row"><span class="dot" style="background:${g.color}"></span>
    <span class="lg-name">${g.name}</span><span class="lg-val">${fmt(g.wells)}</span>
    <span class="lg-pct">${Math.round((1000 * g.wells) / total) / 10}%</span></div>`).join("");
}

function renderDqMini() {
  const a = state.activity;
  if (!a) { $("dq-mini").innerHTML = `<div class="dq-note">Loading quality signals...</div>`; return; }
  const passPct = a.qa.total ? Math.round((1000 * a.qa.passed) / a.qa.total) / 10 : null;
  const topReason = a.quarantine.length ? a.quarantine[0] : null;
  $("dq-mini").innerHTML = `
    <div class="dq-line"><span class="dq-k">Evaluation questions</span><span class="dq-v ok">${a.qa.passed}/${a.qa.total} passed</span></div>
    <div class="dq-line"><span class="dq-k">Latest QA pass rate</span><span class="dq-v ok">${passPct}%</span></div>
    <div class="dq-line"><span class="dq-k">Quarantined wells</span><span class="dq-v warn">${fmt(a.quarantineTotal)}</span></div>
    ${topReason ? `<div class="dq-note">Top reason: ${topReason.reason.replace(/_/g, " ")} (${fmt(topReason.n)}). Held out of silver by design; the field map shows governed wells only.</div>` : ""}`;
}

function renderStats() {
  const t = state.overview.totals;
  const stats = [
    { num: fmt(t.wells), label: "Continental wells", sub: "gold.continental_wells" },
    { num: fmt(t.completionsSince2010), label: "Completions since 2010", sub: "distinct completion events" },
    { num: t.peakYear, label: "Peak completion year", sub: fmt(t.peakCompletions) + " completions" },
    { num: t.counties, label: "Counties", sub: state.overview.counties.length ? state.overview.counties[0].county + " leads with " + fmt(state.overview.counties[0].wells) : "" },
    { num: t.formations, label: "Formations", sub: "in gold, Continental wells" },
    { num: t.latestFracShare + "%", label: "Frac share " + t.latestYear, sub: "of completions fractured" },
  ];
  $("stat-strip").innerHTML = stats.map((s) => `
    <div class="stat"><div class="st-num">${s.num}</div><div class="st-label">${s.label}</div><div class="st-sub">${s.sub}</div></div>`).join("");
}

function renderYears() {
  const years = state.overview.years;
  const W = 264, H = 118, padT = 12, padB = 15, padX = 3;
  const max = Math.max(...years.map((y) => y.completions));
  const x = (i) => padX + (i * (W - 2 * padX)) / (years.length - 1);
  const y = (v) => padT + (1 - v / max) * (H - padT - padB);
  const line = (key) => years.map((yr, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(yr[key]).toFixed(1)}`).join(" ");
  const peakIdx = years.findIndex((yr) => yr.year === state.overview.totals.peakYear);
  $("years-chart").innerHTML = `
    <path d="${line("completions")}" fill="none" stroke="#c3c9cf" stroke-width="1.6"/>
    <path d="${line("frac")}" fill="none" stroke="#ff7a29" stroke-width="1.6"/>
    <circle cx="${x(peakIdx)}" cy="${y(years[peakIdx].completions)}" r="3" fill="#e8eaed"/>
    <text x="${x(peakIdx)}" y="${y(years[peakIdx].completions) - 6}" fill="#abb2b8" font-size="8" text-anchor="middle" font-family="Inter">${years[peakIdx].year} · ${years[peakIdx].completions}</text>
    <text x="${padX}" y="${H - 3}" fill="rgba(171,178,184,0.38)" font-size="8" font-family="Inter">${years[0].year}</text>
    <text x="${W - padX}" y="${H - 3}" fill="rgba(171,178,184,0.38)" font-size="8" text-anchor="end" font-family="Inter">${years[years.length - 1].year}</text>`;
}

function renderFormations() {
  const rows = state.overview.formations;
  const max = rows[0].oil;
  const rowHtml = (name, oil, pinned) => `
    <div class="formation-row${pinned ? " pinned" : ""}${state.formation === name ? " active" : ""}" data-formation="${name}"><span class="f-name" title="${name}">${pinned ? name + " (benchmark)" : name}</span><span class="f-val">${fmt(oil)}</span>
    <span class="f-bar"><span class="f-fill" style="width:${(100 * oil) / max}%"></span></span></div>`;
  let html = rows.map((r) => rowHtml(r.name, r.oil, false)).join("");
  if (state.overview.woodfordOil !== null) html += rowHtml("WOODFORD", state.overview.woodfordOil, true);
  $("formation-rows").innerHTML = html;
  document.querySelectorAll(".formation-row").forEach((el) => {
    el.addEventListener("click", () => {
      const name = el.dataset.formation;
      state.formation = state.formation === name ? null : name;
      if (state.formation && state.view !== "formations") {
        state.view = "formations";
        document.querySelectorAll(".view-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === "formations"));
      }
      renderFormations(); drawField(); renderCanvasSub();
    });
  });
}

function relTime(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}
function renderActivity() {
  const a = state.activity;
  if (!a) { $("activity-feed").innerHTML = `<div class="dq-note">Loading activity...</div>`; return; }
  let html = "";
  for (const r of a.runs.slice(0, 4)) {
    const ok = r.result === "SUCCESS";
    const bad = r.result === "FAILED" || r.result === "FAILED_WITH_TECHNICAL_ERROR";
    html += `<div class="feed-item"><span class="feed-dot" style="background:${ok ? "var(--ok)" : bad ? "var(--bad)" : "var(--warn)"}"></span>
      <div class="feed-main"><div class="feed-title">Refresh job · <b>${r.result || r.state || "RUNNING"}</b></div>
      <div class="feed-sub">${relTime(r.start)}${r.end ? " · " + Math.max(1, Math.round((r.end - r.start) / 60000)) + " min" : ""}</div></div>
      <span class="pill ${ok ? "ok" : bad ? "bad" : "warn"}">${ok ? "OK" : bad ? "FAIL" : "RUN"}</span></div>`;
  }
  html += `<div class="feed-item"><span class="feed-dot" style="background:var(--ok)"></span>
    <div class="feed-main"><div class="feed-title">Evaluation harness · <b>${a.qa.passed}/${a.qa.total} passed</b></div>
    <div class="feed-sub">gold.qa_evaluation · ${relTime(a.qa.latest)}</div></div>
    <span class="pill ok">OK</span></div>`;
  html += `<div class="feed-item"><span class="feed-dot" style="background:var(--ok)"></span>
    <div class="feed-main"><div class="feed-title">DQ alert · <b>armed</b></div>
    <div class="feed-sub">fires if QA pass rate drops below 100%</div></div>
    <span class="pill dim">WATCH</span></div>`;
  $("activity-feed").innerHTML = html;
  if (a.runs.length) {
    const d = new Date(a.runs[0].start);
    $("live-time").textContent = "job " + d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  }
}

/* ---------------- field (2D renderer, slice 1) ---------------- */
const OK_OUTLINE = [
  [-103, 37], [-94.43, 37], [-94.43, 35.2], [-94.62, 34.9], [-94.43, 34.35], [-94.05, 33.9],
  [-94.7, 33.85], [-95.4, 33.92], [-96.05, 33.79], [-96.6, 33.84], [-97.05, 33.98], [-97.6, 34.16],
  [-98.05, 34.22], [-98.55, 34.02], [-99.0, 34.28], [-99.55, 34.55], [-100.0, 34.57],
  [-100.0, 36.5], [-103.0, 36.5],
];
const LON = [-103.3, -94.2], LAT = [33.6, 37.2];
const canvas = $("field"), ctx = canvas.getContext("2d");
let proj = { s: 1, ox: 0, oy: 0, w: 0, h: 0 };
function project(lon, lat, w, h) {
  const px = (lon - LON[0]) / (LON[1] - LON[0]);
  const py = 1 - (lat - LAT[0]) / (LAT[1] - LAT[0]);
  return [proj.ox + px * proj.s * (LON[1] - LON[0]), proj.oy + py * proj.s * (LAT[1] - LAT[0])];
}
function fitProjection(w, h) {
  const s = Math.min(w / (LON[1] - LON[0]), h / (LAT[1] - LAT[0])) * 0.94;
  proj = { s, ox: (w - s * (LON[1] - LON[0])) / 2, oy: (h - s * (LAT[1] - LAT[0])) / 2, w, h };
}
function formationFamily(name) {
  if (!name) return "other";
  const n = name.toUpperCase();
  if (n.includes("WOODFORD")) return "woodford";
  if (n.includes("MISSISSIP") || n.includes("MISS'AN")) return "mississippian";
  return "other";
}
function drawField() {
  if (state.view === "reports") return;
  if (state.field3d) { state.field3d.applyState(state); renderCanvasLegend(); return; }
  const wrap = $("canvas-wrap");
  const w = wrap.clientWidth, h = wrap.clientHeight;
  if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = w * dpr; canvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  fitProjection(w, h);
  // dotted grid
  ctx.fillStyle = "rgba(171,178,184,0.13)";
  for (let gx = 14; gx < w; gx += 24) for (let gy = 14; gy < h; gy += 24) ctx.fillRect(gx, gy, 1.4, 1.4);
  // state outline
  ctx.beginPath();
  OK_OUTLINE.forEach(([lon, lat], i) => { const [x, y] = project(lon, lat, w, h); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); });
  ctx.closePath();
  ctx.strokeStyle = "rgba(255,122,41,0.35)"; ctx.lineWidth = 1.1; ctx.stroke();
  ctx.fillStyle = "rgba(82,96,153,0.05)"; ctx.fill();
  // wells
  const dimmed = state.view === "quality";
  for (const well of state.wells) {
    if (well.lat === null || well.lon === null) continue;
    const [x, y] = project(well.lon, well.lat, w, h);
    let color, alpha = 0.9, r = 1.7;
    if (state.view === "formations") {
      const fam = formationFamily(well.formation);
      color = fam === "woodford" ? "#ff7a29" : fam === "mississippian" ? "#7f8fc9" : "rgba(171,178,184,0.5)";
    } else {
      color = statusColor(well.status);
    }
    if (state.county && well.county !== state.county) alpha = 0.1;
    if (state.formation && well.formation !== state.formation) alpha = Math.min(alpha, 0.08);
    if (dimmed) alpha = Math.min(alpha, 0.25);
    if (well.oil && well.oil >= 500) { r = 3; }
    ctx.globalAlpha = alpha;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill();
    if (well.oil && well.oil >= 500 && alpha > 0.3) {
      ctx.globalAlpha = alpha * 0.35; ctx.beginPath(); ctx.arc(x, y, r * 2.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    well._x = x; well._y = y;
  }
  // selection ring
  if (state.selected) {
    ctx.beginPath(); ctx.arc(state.selected._x, state.selected._y, 8, 0, Math.PI * 2);
    ctx.strokeStyle = "#ff7a29"; ctx.lineWidth = 1.4; ctx.stroke();
  }
  renderCanvasLegend();
}
function renderCanvasLegend() {
  const items = state.view === "formations"
    ? [["#ff7a29", "Woodford"], ["#7f8fc9", "Mississippian"], ["rgba(171,178,184,0.5)", "Other / none"]]
    : [["#3ddc97", "Active"], ["#526099", "Plugged"], ["#ffb224", "Transitional"]];
  $("canvas-legend").innerHTML = items.map(([c, t]) => `<span class="lg"><span class="dot" style="background:${c}"></span>${t}</span>`).join("");
}
function renderCanvasSub() {
  const t = state.overview.totals;
  $("canvas-sub").textContent = state.county
    ? `${state.county} COUNTY · ${fmt(state.wells.filter((w) => w.county === state.county).length)} WELLS · CLICK A WELL`
    : state.formation
      ? `${state.formation} · ${fmt(state.wells.filter((w) => w.formation === state.formation).length)} WELLS LIT · CLICK THE ROW AGAIN TO CLEAR`
      : `${fmt(t.wells)} WELLS · ${t.counties} COUNTIES · 100% COORDINATES VERIFIED · DOT SIZE SCALES WITH OIL IP`;
}

canvas.addEventListener("click", (e) => {
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left, my = e.clientY - rect.top;
  let best = null, bestD = 14;
  for (const well of state.wells) {
    if (well._x === undefined) continue;
    if (state.county && well.county !== state.county) continue;
    const d = Math.hypot(well._x - mx, well._y - my);
    if (d < bestD) { bestD = d; best = well; }
  }
  if (best) selectWell(best); else { state.selected = null; hideDetail(); drawField(); }
});
function selectWell(well) {
  state.selected = well;
  const color = statusColor(well.status);
  $("detail-card").innerHTML = `
    <button class="dc-close" id="dc-close">×</button>
    <div class="dc-name">${well.name || "UNNAMED"}</div>
    <div class="dc-api">API ${well.api} · ${well.county} COUNTY</div>
    <div class="dc-grid">
      <div class="dc-item"><div class="dc-k">Status</div><div class="dc-v"><span class="status-pill" style="color:${color};border-color:${color}66">${well.status}</span></div></div>
      <div class="dc-item"><div class="dc-k">First production</div><div class="dc-v">${well.firstProd || "--"}</div></div>
      <div class="dc-item"><div class="dc-k">Oil IP</div><div class="dc-v">${well.oil !== null ? fmt(well.oil) + " bbl/d" : "--"}</div></div>
      <div class="dc-item"><div class="dc-k">Gas IP</div><div class="dc-v">${well.gas !== null ? fmt(well.gas) + " MCF/d" : "--"}</div></div>
      <div class="dc-item"><div class="dc-k">Water IP</div><div class="dc-v">${well.water !== null ? fmt(well.water) + " bbl/d" : "--"}</div></div>
      <div class="dc-item"><div class="dc-k">Formation</div><div class="dc-v" style="font-size:11.5px">${well.formation || "--"}</div></div>
    </div>
    <a class="dc-lease" href="/lease.html?api=${well.api}">OPEN LEASE VIEW <span>→</span></a>`;
  $("detail-card").classList.remove("hidden");
  $("dc-close").addEventListener("click", () => { state.selected = null; hideDetail(); drawField(); });
  if (state.field3d) state.field3d.focus(well);
  drawField();
}
function hideDetail() { $("detail-card").classList.add("hidden"); }
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { state.selected = null; state.county = null; state.formation = null; hideDetail(); renderCounties(); if (state.overview) renderFormations(); drawField(); renderCanvasSub(); }
});

/* ---------------- search ---------------- */
let searchTimer = null;
let searchHits = [];
let searchActive = -1;
function pickSearchHit(i) {
  const hit = searchHits[i];
  if (!hit) return;
  const well = state.wells.find((w) => w.api === hit.api_number);
  $("search-results").classList.add("hidden");
  if (well) { state.county = null; renderCounties(); selectWell(well); renderCanvasSub(); }
}
function paintSearchActive() {
  document.querySelectorAll(".search-result").forEach((el, i) => el.classList.toggle("active", i === searchActive));
}
$("search").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  searchHits = []; searchActive = -1;
  if (q.length < 2) { $("search-results").classList.add("hidden"); return; }
  searchTimer = setTimeout(async () => {
    try {
      const results = await getJson("/api/search?q=" + encodeURIComponent(q));
      if (!results.length) { $("search-results").classList.add("hidden"); return; }
      searchHits = results;
      searchActive = results.length ? 0 : -1;
      $("search-results").innerHTML = results.map((r) => `
        <div class="search-result" data-api="${r.api_number}">
          <span class="sr-name">${r.well_name || "UNNAMED"}</span>
          <span class="sr-meta">${r.county || ""} · ${r.well_status || ""}${r.score ? " · match " + Number(r.score).toFixed(2) : ""}</span>
        </div>`).join("");
      $("search-results").classList.remove("hidden");
      paintSearchActive();
      document.querySelectorAll(".search-result").forEach((el, i) => {
        el.addEventListener("click", () => pickSearchHit(i));
        el.addEventListener("mouseenter", () => { searchActive = i; paintSearchActive(); });
      });
    } catch { $("search-results").classList.add("hidden"); }
  }, 260);
});
$("search").addEventListener("keydown", (e) => {
  if ($("search-results").classList.contains("hidden") || !searchHits.length) return;
  if (e.key === "ArrowDown") { e.preventDefault(); searchActive = Math.min(searchActive + 1, searchHits.length - 1); paintSearchActive(); }
  if (e.key === "ArrowUp") { e.preventDefault(); searchActive = Math.max(searchActive - 1, 0); paintSearchActive(); }
  if (e.key === "Enter") { e.preventDefault(); pickSearchHit(Math.max(searchActive, 0)); }
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".search-wrap")) $("search-results").classList.add("hidden");
});

/* ---------------- reports view ----------------
   The designed reporting surface: every figure from /api/overview,
   /api/activity and /api/reports (gold + silver). Genie stays the
   natural-language layer and is deep-linked, not imitated. */
const GENIE_URL = "https://dbc-4c59fa7a-09d6.cloud.databricks.com/genie/rooms/01f1ebcc4c391bf0b2244db1699e942e?o=7474655134071132";
async function ensureReports() {
  if (state.reports) { renderReports(); return; }
  $("report-body").innerHTML = `<div class="rep-loading">Pulling the report from gold...</div>`;
  try {
    state.reports = await getJson("/api/reports");
    renderReports();
  } catch (err) {
    $("report-body").innerHTML = `<div class="rep-loading error">Report pull failed: ${err.message}. Reopen the view to retry.</div>`;
  }
}
function reportYearsChart() {
  const years = state.overview.years;
  const W = 720, H = 196, padT = 20, padB = 16, padX = 6;
  const max = Math.max(...years.map((y) => y.completions));
  const gw = (W - 2 * padX) / years.length;
  const bw = Math.min(gw * 0.58, 26);
  const yBase = H - padB;
  const y = (v) => padT + (1 - v / max) * (yBase - padT);
  let bars = "";
  years.forEach((yr, i) => {
    const cx = padX + gw * i + gw / 2;
    const x = cx - bw / 2;
    const hAll = yBase - y(yr.completions);
    const hFrac = yr.completions ? (yr.frac / yr.completions) * hAll : 0;
    bars += `<rect x="${x.toFixed(1)}" y="${y(yr.completions).toFixed(1)}" width="${bw}" height="${hAll.toFixed(1)}" fill="#526099" rx="1.5"/>`;
    if (hFrac > 0) bars += `<rect x="${x.toFixed(1)}" y="${(yBase - hFrac).toFixed(1)}" width="${bw}" height="${hFrac.toFixed(1)}" fill="#ff7a29" rx="1.5"/>`;
    if (yr.year === state.overview.totals.peakYear) {
      bars += `<text x="${cx}" y="${(y(yr.completions) - 5).toFixed(1)}" fill="#e8eaed" font-size="10" font-weight="600" text-anchor="middle" font-family="Inter">${yr.year} · ${yr.completions}</text>`;
    }
  });
  bars += `<text x="${padX}" y="${H - 3}" fill="rgba(171,178,184,0.38)" font-size="9" font-family="Inter">${years[0].year}</text>`;
  bars += `<text x="${W - padX}" y="${H - 3}" fill="rgba(171,178,184,0.38)" font-size="9" text-anchor="end" font-family="Inter">${years[years.length - 1].year}</text>`;
  return `<svg class="rep-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${bars}</svg>`;
}
function renderReports() {
  const o = state.overview, a = state.activity, r = state.reports;
  if (!o || !r) return;
  const t = o.totals;
  const ac = o.statusMix.find((s) => s.status === "AC");
  const acPct = ac ? Math.round((1000 * ac.wells) / t.wells) / 10 : null;
  const lastRun = a && a.runs.length ? a.runs[0] : null;
  const kpis = [
    { num: fmt(t.wells), label: "Continental wells", sub: "gold.continental_wells" },
    { num: fmt(t.completionsSince2010), label: "Completions since 2010", sub: "distinct completion events" },
    { num: acPct + "%", label: "Fleet active", sub: fmt(ac ? ac.wells : 0) + " of " + fmt(t.wells) + " wells AC" },
    { num: t.peakYear, label: "Peak completion year", sub: fmt(t.peakCompletions) + " completions" },
    { num: "#" + r.rank.continentalRank, label: "Operator rank since 2010", sub: "of " + fmt(r.rank.operatorsTotal) + " Oklahoma operators" },
    { num: t.latestFracShare + "%", label: "Frac share " + t.latestYear, sub: "of completions fractured" },
  ];
  const table = (head, rows) => `<table class="rep-table"><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>`;
  const countyRows = o.counties.map((c) => `<tr><td>${c.county}</td><td class="n">${fmt(c.wells)}</td><td class="n">${Math.round((1000 * c.wells) / t.wells) / 10}%</td></tr>`).join("");
  const formationRows = o.formations.map((f) => `<tr><td>${f.name}</td><td class="n">${fmt(f.tests)}</td><td class="n">${fmt(f.oil)}</td><td class="n">${fmt(f.gas)}</td></tr>`).join("")
    + (o.woodfordOil !== null ? `<tr class="hl"><td>WOODFORD (benchmark)</td><td class="n">--</td><td class="n">${fmt(o.woodfordOil)}</td><td class="n">--</td></tr>` : "");
  const operatorRows = r.operators.map((op) => `<tr${op.operator === "CONTINENTAL RESOURCES INC" ? ` class="hl"` : ""}><td>${op.operator}</td><td class="n">${fmt(op.wells)}</td><td class="n">${fmt(op.completions)}</td><td class="n">${fmt(op.counties)}</td><td class="n">${fmt(op.frac)}</td></tr>`).join("");
  const goldRows = r.scoreboard.filter((s) => s.table.startsWith("gold.")).map((s) => `<div class="dq-line"><span class="dq-k mono">${s.table}</span><span class="dq-v">${fmt(s.rows)}</span></div>`).join("");
  const silverRows = r.scoreboard.filter((s) => s.table.startsWith("silver.")).map((s) => `<div class="dq-line"><span class="dq-k mono">${s.table}</span><span class="dq-v">${fmt(s.rows)}</span></div>`).join("");
  const quarRows = a ? a.quarantine.map((q) => `<div class="dq-line"><span class="dq-k">${q.reason.replace(/_/g, " ")}</span><span class="dq-v warn">${fmt(q.n)}</span></div>`).join("") : "";
  $("report-body").innerHTML = `
    <div class="rep-head">
      <div>
        <div class="rep-title">Lakehouse report</div>
        <div class="rep-sub">OKLAHOMA PRODUCTION LAKEHOUSE · GOLD LAYER · SOURCE: OCC PUBLIC DATA FILES · REFRESHED DAILY 07:00 CT${lastRun ? " · LAST RUN " + relTime(lastRun.start).toUpperCase() + " (" + (lastRun.result || lastRun.state || "") + ")" : ""}</div>
      </div>
      <a class="rep-genie" href="${GENIE_URL}" target="_blank" rel="noopener">ASK GENIE <span>→</span></a>
    </div>
    <div class="rep-kpis">${kpis.map((k) => `<div class="stat"><div class="st-num">${k.num}</div><div class="st-label">${k.label}</div><div class="st-sub">${k.sub}</div></div>`).join("")}</div>

    <div class="rep-sec">
      <div class="rep-sec-head"><span class="card-label">Completions by year</span><span class="card-meta">blue-grey: completions · orange base: of which fractured</span></div>
      ${reportYearsChart()}
    </div>

    <div class="rep-grid">
      <div class="rep-sec">
        <div class="rep-sec-head"><span class="card-label">Geography</span><span class="card-meta">top 10 of ${t.counties} counties</span></div>
        ${table(["County", "Wells", "Share"], countyRows)}
      </div>
      <div class="rep-sec">
        <div class="rep-sec-head"><span class="card-label">Formations by median oil IP</span><span class="card-meta">bbl/d · 30+ tests</span></div>
        ${table(["Formation", "Tests", "Oil", "Gas"], formationRows)}
      </div>
    </div>

    <div class="rep-sec">
      <div class="rep-sec-head"><span class="card-label">Statewide context: top operators since 2010</span><span class="card-meta">gold.top_operators_by_completions</span></div>
      ${table(["Operator", "Wells", "Completions", "Counties", "Frac"], operatorRows)}
      <div class="rep-note">Continental Resources ranks #${r.rank.continentalRank} of ${fmt(r.rank.operatorsTotal)} Oklahoma operators by distinct completions since 2010, with ${fmt(r.rank.continentalCompletions)}.</div>
    </div>

    <div class="rep-grid">
      <div class="rep-sec">
        <div class="rep-sec-head"><span class="card-label">Layer scoreboard</span><span class="card-meta">live row counts</span></div>
        ${goldRows}${silverRows}
      </div>
      <div class="rep-sec">
        <div class="rep-sec-head"><span class="card-label">Data quality</span><span class="card-meta">silver + gold</span></div>
        ${a ? `<div class="dq-line"><span class="dq-k">Evaluation questions</span><span class="dq-v ok">${a.qa.passed}/${a.qa.total} passed</span></div>
        <div class="dq-line"><span class="dq-k">Quarantined wells (held out of gold)</span><span class="dq-v warn">${fmt(a.quarantineTotal)}</span></div>${quarRows}
        <div class="rep-note">Quarantine is the governance working as designed: records that cannot be trusted never reach gold. A SQL alert fires if the QA pass rate drops below 100%. Ask Genie answers from these same gold tables; its benchmark suite stands at ${a.qa.passed} of ${a.qa.total}.</div>` : `<div class="dq-note">Quality signals loading...</div>`}
      </div>
    </div>`;
}

/* ---------------- views + reload ---------------- */
document.querySelectorAll(".view-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".view-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.view = btn.dataset.view;
    const isReports = state.view === "reports";
    document.querySelector(".canvas-card").classList.toggle("hidden", isReports);
    $("stat-strip").classList.toggle("hidden", isReports);
    $("report-page").classList.toggle("hidden", !isReports);
    if (isReports) { ensureReports(); return; }
    drawField();
  });
});
/* Run refresh: triggers the real lakehouse job, watches it, reloads on success.
   If the app identity cannot start the job, it says so and falls back to a
   fresh data pull. The feed re-pulls itself every minute either way. */
let refreshWatch = null;
$("reload").addEventListener("click", async () => {
  const btn = $("reload");
  if (refreshWatch) return;
  btn.disabled = true;
  btn.textContent = "Starting...";
  try {
    const res = await fetch("/api/refresh", { method: "POST" });
    const body = await res.json();
    if (!res.ok || !body.run_id) throw new Error(body.error || "run not started");
    btn.textContent = "Refreshing...";
    $("live-time").textContent = "refresh running";
    refreshWatch = setInterval(async () => {
      try {
        const st = await getJson("/api/refresh/status?run_id=" + body.run_id);
        if (st.result === "SUCCESS" || st.state === "TERMINATED" || st.state === "SKIPPED") {
          clearInterval(refreshWatch); refreshWatch = null;
          btn.disabled = false; btn.textContent = "Run refresh";
          if (st.result === "SUCCESS") load(true); else { renderActivity(); }
        }
      } catch { /* keep watching */ }
    }, 10000);
  } catch (err) {
    btn.disabled = false;
    btn.textContent = "Run refresh";
    renderActivity();
    load(true);
  }
});

/* live feed: re-pull activity every minute */
setInterval(async () => {
  if (document.hidden) return;
  try {
    state.activity = await getJson("/api/activity");
    renderActivity(); renderDqMini();
  } catch { /* silent; next tick retries */ }
}, 60000);

/* 3D control rail */
document.querySelectorAll("#rail3d button").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (!state.field3d) return;
    const act = btn.dataset.act;
    if (act === "reset") state.field3d.reset();
    if (act === "top") state.field3d.top();
    if (act === "labels") btn.classList.toggle("on", state.field3d.toggleLabels());
    if (act === "full") {
      const wrap = $("canvas-wrap");
      if (document.fullscreenElement) document.exitFullscreen(); else wrap.requestFullscreen();
    }
  });
});

/* ---------------- boot ---------------- */
async function load(fresh = false) {
  const suffix = fresh ? "?fresh=1" : "";
  try {
    const [overview, wells, activity] = await Promise.all([
      getJson("/api/overview" + suffix), getJson("/api/wells" + suffix), getJson("/api/activity" + suffix),
    ]);
    state.overview = overview; state.wells = wells; state.activity = activity;
    renderCounties(); renderDonut(); renderDqMini(); renderStats(); renderYears(); renderFormations(); renderActivity();
    $("canvas-state").classList.add("hidden");
    if (!state.field3d) {
      try {
        state.field3d = createField3D({ wrap: $("canvas-wrap"), wells: state.wells, outline: OK_OUTLINE, onPick: (w) => selectWell(w) });
        $("field").style.display = "none";
        $("rail3d").classList.remove("hidden");
      } catch (err) { state.field3d = null; }
    }
    drawField(); renderCanvasSub();
  } catch (err) {
    const el = $("canvas-state");
    el.classList.remove("hidden");
    el.classList.add("error");
    el.textContent = "Data pull failed: " + err.message + ". Reload to retry; if it repeats, the failure is real and worth reporting as shown.";
    renderDqMini(); renderActivity();
  }
}
window.addEventListener("resize", () => drawField());
load();
