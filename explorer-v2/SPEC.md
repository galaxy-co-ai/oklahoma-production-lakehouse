# Continental Explorer v2: Master Spec

Reference class: George Railean's mission-control dashboards (AI Agent Fleet Management, shot 27915114; 3D Network Monitoring for Telecom, shot 27711119) and Hex's data-app polish. Target: equivalent or better engineering and design quality, on live Databricks data.

## The two reference lessons

Shot 1 (fleet console, cold): near-black base, hairline borders, no shadows, color spent only on state, micro-labels uppercase and muted, big tabular numerals, ranked bars, thick-track donut, live feed. "The 3D is structural, not atmospheric."

Shot 2 (telecom diorama, warm): the infrastructure IS the interface. Spatial navigation from overview to component. Camera choreography: low hero angle, rise to top-down plan, zoom into the selected node. Clicking a node synchronizes everything: the pop-up over the model, the left gauge, the alerts, all show the same object in the same state. Right-edge control rail: 2D/3D toggle, layers, rotate/reset, fullscreen, zoom. Labels float beside nodes on dark pills. Legend encodes status and connection type.

Our fusion: shot 1's cold system as the base (it matches the house Blueprint dark twin), shot 2's interaction model wholesale, and the house signal orange (#FF7A29) as the 3D data-layer glow where shot 2 uses amber fibre light. Brown warmth is rejected (house rule: warmth that reads dingy is a defect).

## Design tokens

- Base background: #020305
- Panel: #0A0F14; raised panel: #10161D
- Border: 1px rgba(255,255,255,0.08); top-edge highlight on panels
- Radius: 12px cards, 8px inner controls (deliberate deviation from the 1line 6px brand rule; this surface follows the reference class, per Dalton's direction)
- Ink: #E8EAED; muted: #ABB2B8 at 60%
- State colors, used for state only: ok #3DDC97 (mint), bad #FF5147 (red), warn #FFB224 (amber), neutral system #526099 / #28324C
- Data glow (3D links, data layer, active selection): #FF7A29
- Type: Inter, tabular numerals via font-feature-settings "tnum"; micro-labels 10-11px uppercase, letter-spacing 0.1em, muted; stat numerals 24-28px semibold; headings 15-18px semibold sentence case; mono (IBM Plex Mono) reserved for API numbers and coordinates
- Grid: 12 columns, 12px gaps; top bar 48px; left rail 264px; right rail 264px; center flexible
- Motion: damped, short (200-400ms ease-out UI; camera flights 1.2-1.8s ease-in-out). No bouncy or decorative animation. LIVE dot pulses at 2s.

## Well status color semantics (honesty rules)

- AC (active, 1,033): mint. It is the producing fleet.
- PA (plugged and abandoned, 569): muted blue-grey neutral. A closed well is a final state, not an alarm; red is never spent on it.
- ND, SP, EX, TA, NE (transitional, 115 total): amber family.
- Red is reserved for data-quality signals in the Quality view (quarantine, failed checks). If DQ is clean, red appears nowhere, and that absence is itself the signal.

## Layout (Field view)

Top bar: wordmark "CONTINENTAL EXPLORER" with signal-orange period; view switcher Field | Counties | Formations | Quality; search field (vector search); right side: LIVE pill with last refresh job time, data-as-of label, primary action "Run refresh" (mint).

Left rail:
1. WELLS BY COUNTY: ranked horizontal bars, top 8 (Grady 513, Blaine 200, Stephens 174, Garvin 142, Major 120, Carter 101, Custer 87, Kingfisher ~80), count at bar end; clicking a county flies the camera and filters.
2. FLEET STATUS: thick-track donut, AC/PA/other shares, center numeral = active share 60.2%.
3. DATA QUALITY (mini): QA pass 12/12, quarantine 15,139 with top reason; click jumps to Quality view.

Center: the 3D field (below). Under it, stat strip: Wells 1,717 | Completions since 2010: 1,033 | Peak year 2019 (136) | Counties 16 | Formations 56 | Top median oil IP 569 bbl/d (Mississippian ex Chester).

Right rail:
1. COMPLETIONS BY YEAR: 2010-2025 line with frac completions overlay, peak annotated.
2. FORMATIONS BY MEDIAN OIL IP: ranked rows (tests >= 30), Woodford pinned with its 69 bbl/d for contrast.
3. ACTIVITY: live feed from the Jobs API (refresh runs), DQ alert state, Genie benchmark state 12/12.

## The 3D field (Three.js, structural)

- Ground: Oklahoma state outline as a dotted point grid on a dark slab (chamfered platform, faint signal-orange edge glow, per shot 2's data layer). Simplified boundary polygon embedded in the client (panhandle included).
- Wells: all 1,717 as instanced pillars at true lat/lon (bounds lat 33.969-36.967, lon -102.113 to -95.585; 100% have coordinates). Pillar height = log-scaled oil IP where a completion IP exists, else minimal. Color = status semantics above. Subtle vertical glow line under high-IP wells.
- County hubs: 16 translucent rings at county centroids, radius by well count, with floating dark-pill labels (county name + count), projected each frame.
- Camera: opens low and cinematic (shot 2), eases to a three-quarter plan view. OrbitControls: orbit, zoom, pan; right-edge control rail with reset view, 2D top-down toggle, layers (wells / hubs / labels), fullscreen.
- Selection: raycast pick a well (or click a county bar / search result): camera flies to it, a detail card opens over the canvas (well name, API in mono, county, status pill, oil/gas/water IP, formation, first production year), and both rails re-scope to that county. ESC or reset returns to fleet scope. This is shot 2's "same incident, every view" rule applied to a well.
- Counties view: wells fade to 15%, hubs and inter-county arcs (to Grady, the gravity center) come forward. Formations view: wells recolor by principal formation family (Woodford vs Mississippian vs other) with a legend swap. Quality view: canvas dims; center becomes the DQ scoreboard (pass rate big numeral, quarantine by reason bars, constraint list, QA table state).

## Server (zero-dependency Node)

- server.js on Node's built-in http; serves /public; JSON endpoints under /api/*.
- Auth: OAuth client-credentials with injected DATABRICKS_CLIENT_ID / DATABRICKS_CLIENT_SECRET against {DATABRICKS_HOST}/oidc/v1/token, scope all-apis; token cached to expiry. All Databricks calls use that bearer: SQL Statement Execution (warehouse a35255019e2a0a79), Jobs runs list, Vector Search query.
- Endpoints: /api/overview (totals + status mix + counties + years + formations in 5 statements), /api/wells (1,717 points with IP join from silver.completions), /api/activity (job runs + DQ), /api/search?q= (vector index proxy).
- Responses cached server-side 60s (data changes daily; the LIVE pill shows the job's last run, not a fake real-time claim).
- app.yaml: command ["node", "server.js"]; env WAREHOUSE_ID as a plain value (the Streamlit app's proven pattern in this workspace). package.json: no dependencies, start script only. Listens on DATABRICKS_APP_PORT.
- Grants for the new app's service principal (by application ID): USE CATALOG, USE SCHEMA gold + silver, SELECT on gold tables + silver.completions + silver.wells_quarantine. Warehouse already grants Can Use to all workspace users.

## Build slices

1. Scaffold + tokens + panels with live data (Field view minus 3D: canvas placeholder grid).
2. The 3D field: ground grid, instanced wells, hubs, labels, camera choreography, control rail.
3. Selection sync (pick, fly-to, detail card, rail re-scope), search, Counties/Formations/Quality view modes.
4. Deploy via Apps API, grants, end-to-end verification, screenshot QA against the reference (side-by-side checklist), polish pass.

## QA checklist (gate before "done")

- Every number on screen traces to a gold/silver query run the same day (no hand-typed stats in code; the stat strip renders from /api/overview).
- Color audit: red appears only in Quality signals; PA is never red; mint only for active/healthy/primary action.
- Density audit: 30+ labelled data points visible at 1440px without scroll, still calm (muted type, hairlines).
- Interaction audit: every control works (switcher, search, bars, donut legend, rail buttons, reset, ESC).
- Performance: 1,717 instanced pillars at 60fps on a mid laptop; data payload under 300KB.
- Failure honesty: if the warehouse is asleep, the UI shows a waking state, never a fake zero.

## Phase 2: the lease view (added 2026-11-29, Dalton's satellite vision + Fuselab drone shot 27760833)

The zoom ladder: state field -> county -> pad cluster -> single lease. Descending swaps the
rendering, never the data. The drone shot contributes the lease-level language:

- X-ray is transparency plus a glowing interior, not a labelled mode trick: translucent
  surface and formation layers, the wellbore and lateral luminous inside them.
- A segmented mode control sits above the model: SATELLITE | BLUEPRINT | X-RAY | FLOW |
  EXPLODED. (The reference offers 3D VIEW / SYSTEM / SCHEMATIC; ours names the actual modes.)
- Half-second hierarchy: what glows earns the eye, everything else stays quiet. Nominal is
  warm green, amber the instant something drifts, red almost never.
- Clicking a diagnostics row lights the exact component: selecting a completion or formation
  row lights that segment of the wellbore.
- Panels float translucent over full-bleed dimmed aerial imagery at lease zoom.

Lease modes, mapped to data we actually hold:
- SATELLITE: Esri/USGS aerial tiles under the pad at high zoom; pad, tank battery, roads are
  the real lease. Wells and PLSS section lines (from section/township/range) drawn over.
- BLUEPRINT: the World Forge spec treatment on the same footprint: dimension lines, numbered
  markers, mono annotations; wellbore schematic from real MD / TVD / lateral length.
- X-RAY: ground and formations go translucent; the wellbore glows; formation bands labelled
  with depths from the completion record.
- FLOW: animated flow along the lateral and up the wellbore, particle speed and density
  scaled by that well's test oil/gas/water rates.
- EXPLODED: the completion stack separates vertically by formation and depth, each layer
  carrying its record (dates, frac flag, test rates).

Honest gaps, labelled in the UI wherever they appear: public OCC data carries no directional
surveys and no casing programs, so bore path and casing are schematics built from real depths,
marked SCHEMATIC. Hi-res surface equipment (pumpjack, tank battery) comes from the World Forge
pipeline (Hyper3D/Rodin), loaded only at lease zoom for the selected pad; the state view never
pays for it (LOD discipline: instancing at state level, models at lease level).

Phase 2 slices:
5. Lease routing + satellite rung (tile layer, PLSS overlay, pad clustering).
6. Blueprint + X-ray modes (schematic wellbore from MD/TVD/lateral, formation bands).
7. Flow + exploded modes (rate-scaled particles, layer separation).
8. World Forge equipment models at lease zoom + final QA.

Phase 2 status (2026-11-29, COMPLETE as built; slice contents reconciled to what shipped):
5. SHIPPED: /api/lease endpoint + lease page with SATELLITE (Esri tiles, PLSS grid) and
   BLUEPRINT (spec callouts, bore profile from real MD/TVD/lateral) modes.
6. SHIPPED: X-RAY (translucent strata, glowing bore, target formation at real TVD) and
   FLOW (430 particles, toe to tank battery, mix from real water cut, speed from test oil IP).
7. SHIPPED: EXPLODED (completion stack separated along the bore axis, order and depths real,
   separation exaggerated and labelled; MD fallback when TVD absent; honest empty state when
   a record carries no depths at all).
8. SHIPPED as integration + QA: the field detail card now descends to the lease
   (OPEN LEASE VIEW), search selections reach the same card, and the lease links back to the
   field. Surface equipment at lease zoom is the code-built Forge parts library (pumpjack
   keystone + tank battery, parametric named parts at real proportions), the standard set by
   the keystone decision; no Rodin-generated meshes are used. QA: syntax checks, color and
   em-dash audits, endpoint data verified against the warehouse for FIECK (3505125081),
   SILVER STRATTON (3505124880), and JOE (3505123475, the no-depth record that exercises the
   exploded empty state). The signed-in visual pass remains Dalton's open, per standing caveat.
