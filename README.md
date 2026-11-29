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
completion rows; silver 457,640 wells and 60,649 completions (99.8% of
silver completions carry an OTC production unit number); the notebook
05 self-check passed 12 of 12 questions. The live Continental cut:
1,752 wells in the well master, 1,033 completions since 2010, peak
year 2019 (119 wells, 136 completions), top county Grady, top
formation Woodford.

Two honest reconciliations against the local mirror table above.
First, live silver holds more wells (457,640 vs. 442,524): Spark's
three-valued logic passes rows whose coordinates are NULL through the
bounds check, while the pandas mirror quarantined them; the live
quarantine (23 rows) covers only rows with present-but-out-of-bounds
coordinates plus one duplicate API. Second, the frac share can exceed
100% in the gold layer (117% for Continental in 2025): frac counts are
tallied per formation row while completions are counted at the
completion grain, so multi-formation completions inflate the ratio.
Both are documented here rather than smoothed over; the fixes
(explicit NULL handling in the bounds check, a single counting grain
for the frac ratio) are small and known.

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
in the workspace UI; serializing them into the bundle is punch list item 1.8.
