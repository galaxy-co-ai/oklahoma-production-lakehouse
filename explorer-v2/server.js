// Continental Explorer v2 server. Zero dependencies: Node built-ins only.
// Identity: the app's own service principal (OAuth client credentials injected
// by Databricks Apps as DATABRICKS_CLIENT_ID / DATABRICKS_CLIENT_SECRET).
// All data comes from the workspace REST APIs: SQL Statement Execution,
// Jobs runs list, Vector Search query. No number is ever hand-typed here.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.DATABRICKS_APP_PORT || 8000);
const RAW_HOST = process.env.DATABRICKS_HOST || "dbc-4c59fa7a-09d6.cloud.databricks.com";
// Databricks Apps injects DATABRICKS_HOST with no scheme; fetch needs one.
const HOST = (/^https?:\/\//i.test(RAW_HOST) ? RAW_HOST : "https://" + RAW_HOST).replace(/\/$/, "");
const WAREHOUSE_ID = process.env.WAREHOUSE_ID || "a35255019e2a0a79";
const JOB_ID = 1117951411820409;
const VS_INDEX = "oklahoma_lakehouse.gold.well_search_idx";
const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "public");

const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };

// ---------- auth ----------
let tokenCache = { token: null, exp: 0 };
async function getToken() {
  if (process.env.DATABRICKS_TOKEN) return process.env.DATABRICKS_TOKEN;
  const now = Date.now();
  if (tokenCache.token && tokenCache.exp > now + 30000) return tokenCache.token;
  const id = process.env.DATABRICKS_CLIENT_ID;
  const secret = process.env.DATABRICKS_CLIENT_SECRET;
  if (!id || !secret) throw new Error("no app credentials in environment");
  const basic = Buffer.from(id + ":" + secret).toString("base64");
  const res = await fetch(HOST + "/oidc/v1/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + basic },
    body: "grant_type=client_credentials&scope=all-apis",
  });
  if (!res.ok) throw new Error("token exchange failed: HTTP " + res.status);
  const body = await res.json();
  tokenCache = { token: body.access_token, exp: now + (body.expires_in || 3600) * 1000 };
  return tokenCache.token;
}

async function api(path, options = {}) {
  const token = await getToken();
  const res = await fetch(HOST + path, {
    ...options,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token, ...(options.headers || {}) },
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text }; }
  if (!res.ok) throw new Error("Databricks API " + res.status + " on " + path + ": " + (body && body.message ? body.message : text.slice(0, 200)));
  return body;
}

// ---------- SQL ----------
async function sql(statement) {
  const submitted = await api("/api/2.0/sql/statements", {
    method: "POST",
    body: JSON.stringify({ warehouse_id: WAREHOUSE_ID, statement, wait_timeout: "50s", disposition: "INLINE", format: "JSON_ARRAY" }),
  });
  let current = submitted;
  const deadline = Date.now() + 120000;
  while (current.status && (current.status.state === "PENDING" || current.status.state === "RUNNING")) {
    if (Date.now() > deadline) throw new Error("statement timed out");
    await new Promise((r) => setTimeout(r, 2000));
    current = await api("/api/2.0/sql/statements/" + current.statement_id);
  }
  if (!current.status || current.status.state !== "SUCCEEDED") {
    const msg = current.status && current.status.error ? current.status.error.message : "statement failed";
    throw new Error(msg);
  }
  const cols = (current.manifest.schema.columns || []).map((c) => c.name);
  const rows = (current.result && current.result.data_array) || [];
  return rows.map((row) => Object.fromEntries(cols.map((c, i) => [c, row[i]])));
}

const num = (v) => (v === null || v === undefined ? null : Number(v));

// ---------- endpoint data ----------
async function overview() {
  const [totals, statusMix, counties, years, formations, woodford] = await Promise.all([
    sql(`SELECT (SELECT COUNT(*) FROM oklahoma_lakehouse.gold.continental_wells) AS wells,
                (SELECT SUM(completions) FROM oklahoma_lakehouse.gold.continental_completions_by_year WHERE completion_year >= 2010) AS completions_since_2010,
                (SELECT COUNT(*) FROM oklahoma_lakehouse.gold.continental_by_county) AS counties,
                (SELECT COUNT(*) FROM oklahoma_lakehouse.gold.continental_by_formation) AS formations`),
    sql(`SELECT well_status AS status, COUNT(*) AS wells FROM oklahoma_lakehouse.gold.continental_wells GROUP BY well_status ORDER BY wells DESC`),
    sql(`SELECT county, COUNT(*) AS wells FROM oklahoma_lakehouse.gold.continental_wells GROUP BY county ORDER BY wells DESC LIMIT 10`),
    sql(`SELECT completion_year AS year, wells_completed AS wells, completions, frac_completions AS frac FROM oklahoma_lakehouse.gold.continental_completions_by_year WHERE completion_year >= 2010 ORDER BY completion_year`),
    sql(`SELECT formation_name AS name, tests, median_oil_bbl_day AS oil, median_gas_mcf_day AS gas FROM oklahoma_lakehouse.gold.ip_rates_by_formation WHERE tests >= 30 ORDER BY median_oil_bbl_day DESC LIMIT 8`),
    sql(`SELECT median_oil_bbl_day AS oil FROM oklahoma_lakehouse.gold.ip_rates_by_formation WHERE formation_name = 'WOODFORD'`),
  ]);
  const t = totals[0];
  const peak = years.reduce((a, b) => (num(b.completions) > num(a.completions) ? b : a), years[0]);
  const latest = years[years.length - 1];
  return {
    totals: {
      wells: num(t.wells),
      completionsSince2010: num(t.completions_since_2010),
      counties: num(t.counties),
      formations: num(t.formations),
      peakYear: num(peak.year),
      peakCompletions: num(peak.completions),
      latestYear: num(latest.year),
      latestFracShare: num(latest.completions) > 0 ? Math.round((1000 * num(latest.frac)) / num(latest.completions)) / 10 : null,
    },
    statusMix: statusMix.map((r) => ({ status: r.status, wells: num(r.wells) })),
    counties: counties.map((r) => ({ county: r.county, wells: num(r.wells) })),
    years: years.map((r) => ({ year: num(r.year), wells: num(r.wells), completions: num(r.completions), frac: num(r.frac) })),
    formations: formations.map((r) => ({ name: r.name, tests: num(r.tests), oil: num(r.oil), gas: num(r.gas) })),
    woodfordOil: woodford.length ? num(woodford[0].oil) : null,
  };
}

async function wells() {
  const rows = await sql(`
    SELECT w.api, w.well_name AS name, w.county, w.well_status AS status,
           w.surface_lat AS lat, w.surface_lon AS lon,
           c.oil_ip, c.gas_ip, c.water_ip, c.formation, c.first_prod_year
    FROM oklahoma_lakehouse.gold.continental_wells w
    LEFT JOIN (
      SELECT api,
             MAX(test_oil_bbl_day) AS oil_ip,
             MAX(test_gas_mcf_day) AS gas_ip,
             MAX(test_water_bbl_day) AS water_ip,
             MAX_BY(formation_name, test_oil_bbl_day) AS formation,
             MIN(YEAR(first_prod_date)) AS first_prod_year
      FROM oklahoma_lakehouse.silver.completions
      GROUP BY api
    ) c ON w.api = c.api`);
  return rows.map((r) => ({
    api: r.api, name: r.name, county: r.county, status: r.status,
    lat: num(r.lat), lon: num(r.lon),
    oil: num(r.oil_ip), gas: num(r.gas_ip), water: num(r.water_ip),
    formation: r.formation, firstProd: num(r.first_prod_year),
  }));
}

async function activity() {
  const [runsBody, qa, quarantine] = await Promise.all([
    api("/api/2.1/jobs/runs/list?job_id=" + JOB_ID + "&limit=6&expand_tasks=false"),
    sql(`SELECT COUNT(*) AS total, SUM(CASE WHEN \`pass\` THEN 1 ELSE 0 END) AS passed, MAX(run_at) AS latest
         FROM oklahoma_lakehouse.gold.qa_evaluation
         WHERE run_at = (SELECT MAX(run_at) FROM oklahoma_lakehouse.gold.qa_evaluation)`),
    sql(`SELECT _quarantine_reason AS reason, COUNT(*) AS n FROM oklahoma_lakehouse.silver.wells_quarantine GROUP BY _quarantine_reason ORDER BY n DESC`),
  ]);
  const runs = (runsBody.runs || []).map((r) => ({
    start: r.start_time, end: r.end_time || null,
    state: r.state ? r.state.life_cycle_state : null,
    result: r.state ? r.state.result_state || null : null,
  }));
  const q = qa[0] || {};
  return {
    runs,
    qa: { total: num(q.total), passed: num(q.passed), latest: q.latest || null },
    quarantine: quarantine.map((r) => ({ reason: r.reason, n: num(r.n) })),
    quarantineTotal: quarantine.reduce((a, r) => a + num(r.n), 0),
  };
}

async function reports() {
  const [operators, rankRows, scoreboard] = await Promise.all([
    sql(`SELECT operator_name AS operator, wells, completions, counties_active AS counties, frac_completions AS frac FROM oklahoma_lakehouse.gold.top_operators_by_completions ORDER BY completions DESC LIMIT 10`),
    sql(`SELECT (SELECT COUNT(*) FROM oklahoma_lakehouse.gold.top_operators_by_completions) AS operators_total, (SELECT completions FROM oklahoma_lakehouse.gold.top_operators_by_completions WHERE operator_name = 'CONTINENTAL RESOURCES INC') AS continental_completions, (SELECT COUNT(*) FROM oklahoma_lakehouse.gold.top_operators_by_completions WHERE completions > (SELECT completions FROM oklahoma_lakehouse.gold.top_operators_by_completions WHERE operator_name = 'CONTINENTAL RESOURCES INC')) + 1 AS continental_rank`),
    sql(`SELECT 'gold.continental_wells' AS tbl, COUNT(*) AS n FROM oklahoma_lakehouse.gold.continental_wells
UNION ALL SELECT 'gold.continental_completions_by_year', COUNT(*) FROM oklahoma_lakehouse.gold.continental_completions_by_year
UNION ALL SELECT 'gold.continental_by_county', COUNT(*) FROM oklahoma_lakehouse.gold.continental_by_county
UNION ALL SELECT 'gold.continental_by_formation', COUNT(*) FROM oklahoma_lakehouse.gold.continental_by_formation
UNION ALL SELECT 'gold.ip_rates_by_formation', COUNT(*) FROM oklahoma_lakehouse.gold.ip_rates_by_formation
UNION ALL SELECT 'gold.top_operators_by_completions', COUNT(*) FROM oklahoma_lakehouse.gold.top_operators_by_completions
UNION ALL SELECT 'gold.qa_evaluation', COUNT(*) FROM oklahoma_lakehouse.gold.qa_evaluation
UNION ALL SELECT 'gold.well_search_docs', COUNT(*) FROM oklahoma_lakehouse.gold.well_search_docs
UNION ALL SELECT 'silver.wells', COUNT(*) FROM oklahoma_lakehouse.silver.wells
UNION ALL SELECT 'silver.completions', COUNT(*) FROM oklahoma_lakehouse.silver.completions
UNION ALL SELECT 'silver.wells_quarantine', COUNT(*) FROM oklahoma_lakehouse.silver.wells_quarantine
ORDER BY tbl`),
  ]);
  const rk = rankRows[0] || {};
  return {
    operators: operators.map((r) => ({ operator: r.operator, wells: num(r.wells), completions: num(r.completions), counties: num(r.counties), frac: num(r.frac) })),
    rank: { operatorsTotal: num(rk.operators_total), continentalCompletions: num(rk.continental_completions), continentalRank: num(rk.continental_rank) },
    scoreboard: scoreboard.map((r) => ({ table: r.tbl, rows: num(r.n) })),
  };
}

async function lease(apiRaw) {
  const safe = String(apiRaw || "").replace(/[^0-9]/g, "");
  if (!safe) throw new Error("api required");
  const [wellRows, compRows] = await Promise.all([
    sql(`SELECT api, well_name AS name, well_num AS num, well_status AS status, well_type AS type,
                county, section, township, range, principal_meridian AS meridian,
                surface_lat AS lat, surface_lon AS lon, well_records_url AS records_url
         FROM oklahoma_lakehouse.gold.continental_wells WHERE api = '${safe}'`),
    sql(`SELECT completion_no AS no, formation_name AS formation, completion_date AS comp_date,
                first_prod_date AS first_prod, measured_total_depth_ft AS md_ft,
                true_vertical_depth_ft AS tvd_ft, lateral_length_ft AS lateral_ft,
                has_frac AS frac, has_acid AS acid, test_oil_bbl_day AS oil, test_gas_mcf_day AS gas,
                test_water_bbl_day AS water, test_gor AS gor, choke_size AS choke,
                flow_tubing_pressure_psi AS ftp, shut_in_pressure_psi AS sip, oil_gravity_api AS gravity
         FROM oklahoma_lakehouse.silver.completions WHERE api = '${safe}' ORDER BY completion_date`),
  ]);
  if (!wellRows.length) throw new Error("well not found in gold.continental_wells");
  const w = wellRows[0];
  return {
    well: {
      api: w.api, name: w.name, num: w.num, status: w.status, type: w.type, county: w.county,
      section: w.section, township: w.township, range: w.range, meridian: w.meridian,
      lat: num(w.lat), lon: num(w.lon), recordsUrl: w.records_url,
    },
    completions: compRows.map((r) => ({
      no: num(r.no), formation: r.formation, compDate: r.comp_date, firstProd: r.first_prod,
      mdFt: num(r.md_ft), tvdFt: num(r.tvd_ft), lateralFt: num(r.lateral_ft),
      frac: r.frac === true || r.frac === "true", acid: r.acid === true || r.acid === "true",
      oil: num(r.oil), gas: num(r.gas), water: num(r.water), gor: num(r.gor),
      choke: r.choke, ftp: num(r.ftp), sip: num(r.sip), gravity: num(r.gravity),
    })),
  };
}

async function search(q) {
  const body = await api("/api/2.1/vector-search/indexes/" + VS_INDEX + "/query", {
    method: "POST",
    body: JSON.stringify({ query_text: q, num_results: 8, columns: ["api_number", "well_name", "county", "well_status"] }),
  });
  const cols = ((body.manifest || {}).columns || []).map((c) => c.name);
  const rows = ((body.result || {}).data_array) || [];
  return rows.map((row) => Object.fromEntries(cols.map((c, i) => [c, row[i]])));
}

// ---------- cache ----------
const cache = new Map();
async function cached(key, ttlMs, fn, fresh = false) {
  const hit = cache.get(key);
  if (!fresh && hit && hit.exp > Date.now()) return hit.value;
  const value = await fn();
  cache.set(key, { value, exp: Date.now() + ttlMs });
  return value;
}

// ---------- http ----------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const path = url.pathname;
    if (path === "/api/overview") return sendJson(res, 200, await cached("overview", 60000, overview, url.searchParams.get("fresh") === "1"));
    if (path === "/api/wells") return sendJson(res, 200, await cached("wells", 300000, wells, url.searchParams.get("fresh") === "1"));
    if (path === "/api/activity") return sendJson(res, 200, await cached("activity", 60000, activity, url.searchParams.get("fresh") === "1"));
    if (path === "/api/reports") return sendJson(res, 200, await cached("reports", 60000, reports, url.searchParams.get("fresh") === "1"));
    if (path === "/api/lease") {
      const apiParam = url.searchParams.get("api") || "";
      return sendJson(res, 200, await cached("lease:" + apiParam, 300000, () => lease(apiParam)));
    }
    if (path === "/api/search") {
      const q = url.searchParams.get("q") || "";
      if (q.trim().length < 2) return sendJson(res, 200, []);
      return sendJson(res, 200, await search(q.trim()));
    }
    if (path === "/api/refresh" && req.method === "POST") {
      const run = await api("/api/2.1/jobs/run-now", { method: "POST", body: JSON.stringify({ job_id: JOB_ID }) });
      return sendJson(res, 200, { run_id: run.run_id });
    }
    if (path === "/api/refresh/status") {
      const runId = url.searchParams.get("run_id");
      if (!runId) return sendJson(res, 400, { error: "run_id required" });
      const run = await api("/api/2.1/jobs/runs/get?run_id=" + encodeURIComponent(runId));
      return sendJson(res, 200, {
        state: run.state ? run.state.life_cycle_state : null,
        result: run.state ? run.state.result_state || null : null,
      });
    }
    if (path === "/api/health") return sendJson(res, 200, { ok: true });
    // static
    let rel = path === "/" ? "/index.html" : path;
    const filePath = normalize(join(ROOT, rel));
    if (!filePath.startsWith(ROOT)) { res.writeHead(403); return res.end("forbidden"); }
    const data = await readFile(filePath);
    res.writeHead(200, { "Content-Type": MIME[extname(filePath)] || "application/octet-stream" });
    return res.end(data);
  } catch (err) {
    if (req.url && req.url.startsWith("/api/")) return sendJson(res, 502, { error: String(err.message || err) });
    res.writeHead(404); return res.end("not found");
  }
});

server.listen(PORT, () => console.log("continental-explorer-v2 listening on " + PORT));
