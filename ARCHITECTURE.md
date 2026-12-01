# Architecture

How the Oklahoma Production Lakehouse is put together: the components,
the data flow, the grains that matter, and the quality gates. Read the
[README](README.md) first for what the project is; this file is the
engineering view.

## Shape

A medallion lakehouse on Databricks Free Edition. Public Oklahoma
Corporation Commission (OCC) files land raw in Delta (bronze), are typed
and validated into one-row-per-entity tables (silver), and are answered
from plain-SQL aggregate tables (gold). A Genie space and an Explorer app
sit on gold. A scheduled job refreshes the whole chain daily.

```
OCC files -> bronze.landing (UC Volume) -> bronze Delta tables
  -> silver tables (+ quarantine tables with reasons)
  -> gold tables (plain SQL)
  -> Genie space (benchmarked) / AI/BI dashboard / Explorer app
```

## Components

| Component | Location | Job |
| --- | --- | --- |
| Ingest notebook | `notebooks/01_ingest_bronze.py` | Creates catalog, schemas, and landing volume; lands both OCC files in Delta exactly as published, plus ingestion timestamp and source filename. The XLSX is read with pandas on the driver (Free Edition has no bundled Spark Excel connector); the bronze contract is unchanged by that choice. |
| Silver wells | `notebooks/02_silver_wells.py` | Types and validates the well master: 10-digit API format, Oklahoma bounding box, NULL coordinates routed to quarantine. |
| Silver completions | `notebooks/03_silver_completions.py` | Normalizes APIs, splits county code from name, converts sentinel dates to null, types IP test fields, preserves the completion/formation grain, reports the OTC link fill rate every run. |
| Gold analytics | `notebooks/04_gold_analytics.py` | Builds the gold tables in plain SQL, including the full Continental Resources cut. Medians and quartiles for IP rates, never bare averages. |
| AI layer | `notebooks/05_ai_retrieval_qa.py` | Documents and implements the Q&A layer: the Genie space plus a curated SQL question set that doubles as ground truth; writes pass/fail per question to `gold.qa_evaluation`. |
| Refresh job | `resources/refresh_job.yml`, `jobs/job_definition.md` | Daily 07:00 America/Chicago; chains notebooks 01 to 05 in dependency order; 2-hour timeout; failure email notification. Live job: `oklahoma_lakehouse_refresh`, ID 1117951411820409. |
| Asset Bundle | `databricks.yml` | The workspace as code: bundle name, variables (`catalog`, `notebook_base_path`), the prod target. Deployed manually from a signed-in CLI session (no service principals on Free Edition). |
| Reporting | `reporting/` | Serialized AI/BI dashboard and Genie space (JSON) with redeploy notes, so the reporting surface is reproducible from the repo. |
| Explorer app | `explorer-v2/` | Databricks App over the gold tables: 3D well field, lease views, reports, and Vector Search over the well corpus. Spec in `explorer-v2/SPEC.md`. |
| Local mirror | `results/run_local_mirror.py` | The notebooks 02 to 04 logic in pandas, same cleaning rules, producing the published result tables and charts in `results/` with `results/METHOD.md` as the method note. |

## Data grains and keys

- **Well**: one row per 10-digit API number in `silver.wells`.
- **Completion**: one row per completion per formation test in
  `silver.completions`. One well has many completions; counting rows
  instead of distinct completions is the classic error in this data, and
  the gold layer counts at the distinct completion grain throughout.
- **County counts come in two grains, on purpose.**
  `gold.continental_wells` holds every located well (1,717; Grady 513).
  `gold.continental_by_county` is built from completion records, so its
  well counts are distinct wells with a completion in that county (1,015;
  Grady 445). Both are correct answers to different questions that share
  one wording; the table and column comments say so, and consumers
  (Genie, the Explorer app) are routed to the well master for county well
  counts.
- **OTC link**: `OTC_Prod_Unit_No` joins completions to Oklahoma Tax
  Commission monthly production. Fill rate in silver: 99.8%.

## Quality gates

- **Quarantine, never silent drops.** Silver rejects carry a reason and a
  count in every run report (current live quarantine: 15,139 well rows,
  of which 15,116 missing coordinates, 22 out of bounds, 1 duplicate API).
- **Delta constraints on gold.** One CHECK constraint
  (`frac_completions <= completions`) and seven NOT NULL constraints.
- **Evaluated AI layer.** The Genie benchmark is 35 questions with
  expected answers executed against the warehouse before filing;
  `gold.qa_evaluation` is a latest-run snapshot and
  `gold.qa_evaluation_history` is append-only. A daily SQL alert fires if
  the QA pass rate drops below 100%.
- **CI.** `.github/workflows/validate.yml` compiles every notebook,
  parses the bundle YAML, and runs a wording guard that fails the build
  if the README or notebooks overstate the experience the project shows.
- **Numbers provenance.** Every figure published in the README or
  `results/` is computed by the local mirror or a live workspace run.
  Defects found in the data or the logic are recorded in the
  [CHANGELOG](CHANGELOG.md) with their counts.

## Known constraints (Free Edition)

Serverless compute only; driver-side pandas read for the XLSX; no Unity
Catalog metric views (the SQL parser rejects CREATE METRIC VIEW); no
account-level governed tags, budget policies, or billing system tables;
no Marketplace publishing; no service principals, so bundle deploys and
app management run from a signed-in session. Each constraint is named
where it bites, with the production alternative stated in the README's
"What I would do next" section.
