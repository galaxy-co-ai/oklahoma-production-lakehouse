# Oklahoma Production Lakehouse

A working medallion lakehouse on **Databricks** over real public Oklahoma oil
and gas data: every well in the state, every reported completion since 2010,
and the initial production (IP) test rates that come with them, cleaned,
governed in Unity Catalog, refreshed by a scheduled job, and topped with a
plain-English question layer that is **evaluated, not demoed**.

It includes a dedicated cut for one operator, **Continental Resources**:
their Oklahoma well footprint, completion trend, counties, formations, and
median IP rates, computed from the same public records anyone can download.

Built by Dalton Cox as a proof project. It demonstrates Databricks platform
fluency end to end: Delta Lake, Unity Catalog, PySpark notebooks, scheduled
jobs, and an AI layer with a scored evaluation set.

## Architecture

```
OCC public files (nightly CSV + completions XLSX)
        |
        v
BRONZE  (Delta, raw as published + ingestion timestamp + source file)
  bronze.rbdms_wells        ~458k wells, all strings, untouched
  bronze.completions        ~204k completion/formation/test rows
        |
        v
SILVER  (typed, cleaned, deduplicated, quarantined with reasons)
  silver.wells              one row per well, keyed by 10-digit API
  silver.wells_quarantine   rejected rows + reason
  silver.completions        one row per completion per formation test
  silver.completions_quarantine
        |
        v
GOLD    (answers layer, plain SQL, readable top to bottom)
  gold.completions_by_operator_county_year
  gold.top_operators_by_completions
  gold.ip_rates_by_formation          (median/quartile IP rates)
  gold.continental_wells              (Continental Resources footprint)
  gold.continental_completions_by_year
  gold.continental_by_county / gold.continental_by_formation
  gold.continental_ip_summary
  gold.qa_evaluation                  (Q&A scoring table)
        |
        v
AI LAYER  Genie space over gold (where available) graded against a
          curated SQL question set; evaluation rows land in
          gold.qa_evaluation with pass/fail per question.
```

Unity Catalog: one catalog, `oklahoma_lakehouse`, with `bronze`, `silver`,
and `gold` schemas. Source files land in a UC Volume
(`bronze.landing`) before ingest.

## Data sources

Both files are published free by the Oklahoma Corporation Commission
(Oil & Gas Data Files):
https://oklahoma.gov/occ/divisions/oil-gas/oil-gas-data.html

- **RBDMS Well Data (CSV, nightly)**: the state well master. API number,
  operator, status, type, surface location, county, PLSS.
- **Well Completions / Formations file (XLSX, 2010 to present)**:
  Form 1002A completion reports. Depths, spud/completion/first-production
  dates, formations, frac and acid details, IP test results (oil BBL/day,
  gas MCF/day, water BBL/day, GOR, pressures, choke), and the
  `OTC_Prod_Unit_No` that links a completion to Oklahoma Tax Commission
  monthly production records (the OTC is the state's official production
  recordkeeper; its Public PUN Search is the monthly production source a
  production layer would join on that key).

Data quirks the silver layer handles explicitly, because they are the
difference between a toy and a pipeline: 1900-01-01 sentinel dates meaning
"unknown", counties shipped as `001-ADAIR`, spreadsheet float artifacts on
API numbers, negative test rates, and a completions grain (one well, many
completion/formation/test rows) that punishes careless counting.

## How to run it (Databricks Free Edition)

1. Create a free Databricks workspace: https://www.databricks.com/product/free-edition
2. Import this repo into the workspace (Workspace > Repos / Git folders),
   or upload the `notebooks/` files directly.
3. Download the two OCC files from the data files page above and upload
   them into the volume created by notebook 01 (see SETUP.md for the
   click-by-click checklist).
4. Run the notebooks in order: `01` ingest, `02` silver wells,
   `03` silver completions, `04` gold, `05` AI layer + evaluation.
   Or attach the scheduled job in `jobs/job_definition.md` and run it:
   it chains 01 to 04 with the same parameters.
5. Every notebook takes a `catalog` widget parameter
   (default `oklahoma_lakehouse`) and prints a run report, including
   quarantine rates, so a reviewer can see data quality, not just results.

## What each notebook does

- **01_ingest_bronze**: creates the catalog, schemas, and landing volume;
  lands both files in Delta exactly as published, plus ingestion timestamp
  and source filename. The XLSX is read with pandas on the driver (Free
  Edition has no bundled Spark Excel connector); the bronze contract is
  unchanged by that choice.
- **02_silver_wells**: types and validates the well master. API format and
  Oklahoma bounding-box checks; duplicates and defects go to a quarantine
  table with reasons and counts, never silently dropped.
- **03_silver_completions**: normalizes APIs, splits county code from
  county name, converts sentinel dates to null, types the IP test fields,
  preserves the completion/formation grain, and reports the OTC link fill
  rate on every run.
- **04_gold_analytics**: builds the gold tables with plain SQL, including
  the full Continental Resources cut. Medians and quartiles for IP rates,
  never bare averages, because IP distributions are heavily skewed.
- **05_ai_retrieval_qa**: documents and implements the Q&A layer in two
  tiers: a Genie space over gold where available, and a curated SQL
  question set that always works and doubles as ground truth. Twelve
  evaluation questions, a comparison rule, and a Delta evaluation table
  that stores expected vs. actual with pass/fail per run.

## Results from the real data

The pipeline logic in notebooks 02 to 04 was run locally (pandas mirror,
same cleaning rules) against the current OCC files, so the numbers below
are computed results, not illustrations. Full outputs, charts, and the
method note live in [`results/`](results/METHOD.md). Statewide, the
silver layer holds 442,524 clean wells and 41,482 distinct completions
from 1,868 operators. The Continental Resources cut:

| Continental Resources, Oklahoma | Value |
| --- | --- |
| Wells in the state well master (silver) | 1,717 |
| Distinct completions | 1,068 |
| Completions since 2010 | 1,049 |
| Peak completion year | 2019 (137 completions) |
| Median IP oil rate | 168 bbl/day |
| Median IP gas rate | 1,576 MCF/day |
| Median IP water rate | 2,718 bbl/day |
| Share of completions with a frac treatment | 94.3% |
| Top county | Grady (463 completions) |
| Top formation | Woodford (622 completions) |

![Continental Resources completions by year](results/continental_completions_by_year.svg)

![Median IP oil rate by formation](results/ip_by_formation.svg)

The formation chart carries a visible data-quality finding: the
Mississippian interval is fragmented across at least nine publisher
spellings, so its variants top the chart separately instead of combined.
Formation-name canonicalization is the fix, and it is listed in the
method note with the other quirks (sentinel dates, grain duplication,
future-date typos) and their counts.

Result files: [summary_stats.json](results/summary_stats.json),
[continental_completions_by_year.csv](results/continental_completions_by_year.csv),
[continental_by_county.csv](results/continental_by_county.csv),
[continental_by_formation.csv](results/continental_by_formation.csv),
[top_operators_since_2010.csv](results/top_operators_since_2010.csv),
[ip_by_formation.csv](results/ip_by_formation.csv),
[METHOD.md](results/METHOD.md).

### Live Databricks run (2026-11-28)

The full pipeline also ran end to end in a Databricks Free Edition
workspace (Serverless compute, Unity Catalog `oklahoma_lakehouse`),
driven by the scheduled job `oklahoma_lakehouse_refresh` (daily 07:00
America/Chicago); its first manual run succeeded in 5m 52s with all
four tasks green. Live results: bronze 457,663 wells and 203,595
completion rows; silver 442,524 wells and 60,649 completions (99.8% of
silver completions carry an OTC production unit number); the notebook
05 self-check passed 12 of 12 questions. The live Continental cut:
1,717 wells in the well master, 1,033 completions since 2010, peak
year 2019 (119 wells, 136 completions), top county Grady, top
formation Woodford.

Two defects found in the first live run were fixed on 2026-11-29, and
the fix is recorded here rather than smoothed over. First, Spark's
three-valued logic passed rows whose coordinates are NULL through the
bounds check, so live silver held 15,116 wells the pandas mirror had
quarantined; notebook 02 now routes NULL coordinates to quarantine
with reason `coordinates_missing`, and live silver matches the mirror
exactly (442,524 wells; quarantine 15,139 rows: 15,116 missing
coordinates, 22 out of bounds, 1 duplicate API). Second, frac counts
were tallied per formation row while completions were counted at the
completion grain, which pushed the 2025 Continental frac share to
117%; notebook 04 now counts frac completions at the same distinct
completion grain, the 2025 share reads 100.0%, and a Delta CHECK
constraint (`frac_completions <= completions`) guards the table.

### Premium pass (2026-11-29)

- **Genie space** over the six gold tables, curated with table and
  column comments (47 of 47 columns) and the 12 reviewed queries as
  trusted examples. Benchmark score: 50% (6 of 12) before tuning,
  **100% (12 of 12)** after; every original failure was Genie returning
  top-10 lists where the question asked for a single answer.
- **AI/BI dashboard** published and certified: Continental Resources,
  Statewide context, and Data quality pages.
- **Lakeflow declarative pipeline** rebuilding bronze to gold into a
  separate `lakeflow` schema, with expectations on the silver tables
  (valid API, coordinates present and in Oklahoma bounds, completions
  not in the future); its silver well count matches the notebooks
  exactly (442,524).
- **Data quality as a product**: a saved "DQ scoreboard" query over
  the gold tables, a daily SQL alert that fires if the QA pass rate
  drops below 100%, and Delta constraints (one CHECK, seven NOT NULL)
  on the gold layer.
- **Not available on Free Edition** (documented, not worked around):
  Unity Catalog metric views (the SQL parser rejects CREATE METRIC
  VIEW), account-level governed tags and budget policies, billing
  system tables, Marketplace publishing, and service principals for
  CI deployment.

### Reporting closeout (2026-11-29)

A definition-of-done audit of the reporting surface found three more
defects, all fixed the same day and recorded here. First, notebook 05
had never been part of the daily job, so the evaluation table only
moved when someone ran the notebook by hand; it is now the job's
fifth task (`ai_retrieval_qa`, after gold analytics). Second, the
evaluation table accumulated every run, so the dashboard counter read
24 "of 12" with two runs' answers side by side, including superseded
figures; `gold.qa_evaluation` is now a latest-run snapshot (12 rows,
replaced each run) and every run is preserved in the append-only
`gold.qa_evaluation_history`. Third, the published dashboard's layout
was a default staggered grid with dead space; it was rebuilt in the
dashboard editor (aligned grids on all three pages, taller statewide
charts, a completions-by-year filter starting at 2010, and an "About
this data" text block covering sources, refresh cadence, and reading
notes) and verified in the rendered published view, not just through
the API. The dashboard and Genie space are serialized under
`reporting/` in this repo.

### Genie upgrade and the county grain (2026-11-29)

The Genie space was upgraded from examples-only to the vendor's full
knowledge-store pattern: 12 structured SQL expressions (measures for
completions, wells completed, frac completions and frac share; filters
for active wells, plugged and abandoned wells, completions since
2010, and reliable IP formations; dimensions for median oil and gas
IP, well status, and formation), synonyms on 15 columns, entity
matching on the low-cardinality columns users filter by, five sample
questions, and a summary-style instruction block (lead with the
answer, give units, round rates, never state a number that is not in
the result). Benchmarks grew from 12 to 35 questions, adding
paraphrases and deliberate traps; every expected answer was executed
against the warehouse before it was filed. First full run: 32 of 35.

The three failures were worth more than the passes. Two exposed a
real semantic trap in the gold layer: `continental_by_county` is
built from completion records, so its `wells` column counts distinct
wells with a completion recorded in that county (1,015 statewide),
while `continental_wells` holds every located well (1,717; Grady 513,
not 445). Both numbers are correct answers to different questions
that share one wording. Fixes: the table and column comments now
state the grain plainly, Genie carries a routing rule (county well
counts come from the well master; ranks are computed as count-greater
plus one, never ROW_NUMBER), the two benchmark answers were corrected
to the well-master counts, and the Explorer app's county figures were
switched to the well master so its bars, hubs, and shares reconcile
with the wells it actually draws. The third failure was the rank
question: Genie's value was right (7) but its ROW_NUMBER method does
not handle ties, which the new routing rule also covers. The Explorer
app source is mirrored under `explorer-v2/` in this repo. Re-run
after the fixes: **35 of 35 (100%)**.

## Honest limits

- **Public data is state-reported and periodic.** The well file is nightly;
  completions are filed reports; OTC production is monthly and lags. None
  of this is real-time. Production SCADA and daily gauge data are a
  different class of system, and wiring this lakehouse shape to them is
  the production-scale next step, not something this project pretends to do.
- **Free Edition constraints are real.** Serverless compute only, a
  driver-side pandas read for the XLSX, and Genie availability varies.
  Each constraint is named where it bites, with the production alternative
  stated.
- **IP tests are reported tests, not metered truth.** They are the best
  public signal of a well's early rate and are treated as such: medians,
  quartiles, and sample sizes shown.
- **This project demonstrates platform fluency, not years of experience.**
  It was built deliberately, in the open, to show working command of the
  Databricks stack: medallion design, Delta Lake, Unity Catalog,
  PySpark, scheduled jobs, and an evaluated AI layer. It does not claim
  extensive Databricks experience, and nothing in it is inflated.

## What I would do next at production scale

- Auto Loader ingestion on a landing bucket, with schema evolution and
  Delta Live Tables expectations replacing the manual quarantine splits.
- Join OTC monthly production on `OTC_Prod_Unit_No` for a silver
  production table and gold decline-curve views per well.
- Vector Search over the unstructured corpus (daily flowback reports,
  completion narratives) beside the structured Q&A, with the same
  evaluation discipline.
- CI on the notebooks (lint, unit tests on the cleaning functions,
  workspace bundle deployment) instead of manual import.

## Deployment as code (Asset Bundles)

The workspace is described as a Databricks Asset Bundle in `databricks.yml`
with the refresh job defined in `resources/refresh_job.yml` (same schedule,
task graph, timeout, and failure notification as the live job
`oklahoma_lakehouse_refresh`, Job ID 1117951411820409). The five notebooks in
`notebooks/` are the bundle's synced sources.

Honest limits on the Free Edition tier: there are no service principals, so
`databricks bundle deploy` is run manually from a signed-in CLI session rather
than from CI. The GitHub Actions workflow in `.github/workflows/validate.yml`
validates what CI honestly can: every notebook compiles, the bundle YAML
parses, and a wording guard keeps the project from ever claiming "extensive"
Databricks experience. The Genie space and the AI/BI dashboard were authored
in the workspace UI; both are now serialized under `reporting/` (dashboard
and Genie space as JSON, with redeploy notes), so the reporting surface is
reproducible from this repo.
