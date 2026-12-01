<p align="center">
  <img src=".github/assets/social-preview.png" alt="Oklahoma Production Lakehouse" width="100%">
</p>

<h1 align="center">Oklahoma Production Lakehouse</h1>

<p align="center">
  A medallion lakehouse on Databricks over real public Oklahoma oil and gas data,<br>
  with a Continental Resources cut and an AI question layer that is evaluated, not demoed.
</p>

<p align="center">
  <a href="https://continental-explorer-v2-7474655134071132.aws.databricksapps.com">Live Explorer app</a> ·
  <a href="#results">Results</a> ·
  <a href="SETUP.md">Setup</a> ·
  <a href="ARCHITECTURE.md">Architecture</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <a href="https://github.com/galaxy-co-ai/oklahoma-production-lakehouse/actions/workflows/validate.yml"><img src="https://github.com/galaxy-co-ai/oklahoma-production-lakehouse/actions/workflows/validate.yml/badge.svg" alt="Validate workflow status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/python-3.11-blue.svg" alt="Python 3.11">
</p>

Every well in Oklahoma, every reported completion since 2010, and the initial
production (IP) test rates that come with them: cleaned, governed in Unity
Catalog, refreshed by a scheduled job, and topped with a plain-English
question layer graded against a 35-question benchmark. It includes a
dedicated cut for one operator, **Continental Resources**: their Oklahoma
well footprint, completion trend, counties, formations, and median IP rates,
computed from the same public records anyone can download.

Built by Dalton Cox as a proof project. It demonstrates Databricks platform
fluency end to end: Delta Lake, Unity Catalog, PySpark notebooks, scheduled
jobs, Asset Bundles, and an AI layer with a scored evaluation set.

## The headline numbers

| | Value |
| --- | --- |
| Clean wells in silver (statewide) | 442,524 |
| Continental Resources wells (Oklahoma) | 1,717 |
| Continental completions since 2010 (live run) | 1,033 |
| Top county / top formation | Grady / Woodford |
| Genie benchmark score | 35 of 35 |
| Refresh | Scheduled job, daily 07:00 America/Chicago |

## Features

- **Medallion pipeline with honest quarantine.** Bronze lands the OCC files
  exactly as published; silver types, validates, and deduplicates, routing
  defects to quarantine tables with reasons and counts, never silently
  dropping rows.
- **Unity Catalog governance.** One catalog (`oklahoma_lakehouse`), three
  schemas, Delta constraints on the gold layer, and table and column
  comments that state each table's grain plainly.
- **A Continental Resources cut** built from the same public records:
  footprint, completions by year, county, and formation, and median IP
  rates (medians and quartiles, never bare averages, because IP
  distributions are heavily skewed).
- **An evaluated AI layer.** A Genie space over the gold tables, upgraded
  to the full knowledge-store pattern (SQL expressions, synonyms, entity
  matching), graded on 35 benchmark questions with expected answers
  executed against the warehouse first. Current score: 35 of 35.
- **Reporting as code.** The AI/BI dashboard (Continental, Statewide
  context, Data quality) and the Genie space are serialized under
  [`reporting/`](reporting/), so the reporting surface is reproducible
  from this repo.
- **An Explorer app.** A Databricks App over the gold tables with a 3D
  well field, lease-level views, and semantic search. Source mirrored
  under [`explorer-v2/`](explorer-v2/).
- **Deployment as code.** The workspace is described as a Databricks Asset
  Bundle ([`databricks.yml`](databricks.yml)) with the refresh job defined
  in [`resources/refresh_job.yml`](resources/refresh_job.yml).
- **Computed results, published.** A local pandas mirror of the pipeline
  logic produces the result tables and charts in [`results/`](results/)
  with a method note, so every number in this README can be checked
  without a Databricks workspace.

## Quickstart (Databricks Free Edition)

1. Create a free Databricks workspace:
   https://www.databricks.com/product/free-edition
2. Import this repo into the workspace (Workspace > Git folders), or upload
   the `notebooks/` files directly.
3. Download the two OCC files (see [Data sources](#data-sources)) and
   upload them into the volume created by notebook 01. The click-by-click
   checklist is in [SETUP.md](SETUP.md).
4. Run the notebooks in order: `01` ingest, `02` silver wells, `03` silver
   completions, `04` gold, `05` AI layer and evaluation. Or attach the
   scheduled job in [`jobs/job_definition.md`](jobs/job_definition.md): it
   chains all five with the same parameters.
5. Every notebook takes a `catalog` widget parameter (default
   `oklahoma_lakehouse`) and prints a run report, including quarantine
   rates, so a reviewer sees data quality, not just results.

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
AI LAYER  Genie space over gold, graded against a 35-question
          benchmark; evaluation rows land in gold.qa_evaluation
          with pass/fail per question.
```

Source files land in a UC Volume (`bronze.landing`) before ingest. The
component-by-component breakdown, data grains, and quality gates are in
[ARCHITECTURE.md](ARCHITECTURE.md).

## Repository layout

```
notebooks/     The five pipeline notebooks, 01 to 05, in run order
resources/     Asset Bundle resources (the refresh job)
reporting/     Serialized AI/BI dashboard and Genie space, with redeploy notes
explorer-v2/   Source of the Explorer Databricks App
results/       Computed result tables, charts, and the method note
data/          The two OCC source files (Git LFS)
jobs/          Human-readable definition of the scheduled refresh job
scripts/       CI helpers (notebook compilation check)
```

## Results

The pipeline logic in notebooks 02 to 04 was also run locally (pandas
mirror, same cleaning rules) against the current OCC files, so the numbers
below are computed results, not illustrations. Full outputs, charts, and
the method note live in [`results/`](results/METHOD.md). Statewide, the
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
Formation-name canonicalization is the fix, and it is listed in the method
note with the other quirks (sentinel dates, grain duplication, future-date
typos) and their counts.

**Live Databricks run.** The full pipeline also runs end to end in a
Databricks Free Edition workspace (Serverless compute, Unity Catalog
`oklahoma_lakehouse`), driven by the scheduled job
`oklahoma_lakehouse_refresh` (daily 07:00 America/Chicago); its first
manual run succeeded in 5m 52s with all tasks green. Live results: bronze
457,663 wells and 203,595 completion rows; silver 442,524 wells and 60,649
completions (99.8% of silver completions carry an OTC production unit
number). The live Continental cut: 1,717 wells in the well master, 1,033
completions since 2010, peak year 2019 (119 wells, 136 completions), top
county Grady, top formation Woodford. The build history, including the
defects found and fixed along the way, is recorded in
[CHANGELOG.md](CHANGELOG.md), not smoothed over.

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
  recordkeeper).

Data quirks the silver layer handles explicitly, because they are the
difference between a toy and a pipeline: 1900-01-01 sentinel dates meaning
"unknown", counties shipped as `001-ADAIR`, spreadsheet float artifacts on
API numbers, negative test rates, and a completions grain (one well, many
completion/formation/test rows) that punishes careless counting.

## Honest limits

- **Public data is state-reported and periodic.** The well file is nightly;
  completions are filed reports; OTC production is monthly and lags. None
  of this is real-time. Production SCADA and daily gauge data are a
  different class of system, and wiring this lakehouse shape to them is
  the production-scale next step, not something this project pretends to do.
- **Free Edition constraints are real.** Serverless compute only, a
  driver-side pandas read for the XLSX, and Genie availability varies.
  Each constraint is named where it bites, with the production alternative
  stated. Not available on this tier (documented, not worked around):
  Unity Catalog metric views, account-level governed tags and budget
  policies, billing system tables, Marketplace publishing, and service
  principals for CI deployment, so `databricks bundle deploy` runs
  manually from a signed-in CLI session.
- **IP tests are reported tests, not metered truth.** They are the best
  public signal of a well's early rate and are treated as such: medians,
  quartiles, and sample sizes shown.
- **This project demonstrates platform fluency, not years of experience.**
  It was built deliberately, in the open, to show working command of the
  Databricks stack: medallion design, Delta Lake, Unity Catalog, PySpark,
  scheduled jobs, and an evaluated AI layer. It does not claim years of
  Databricks experience, and nothing in it is inflated. CI even carries a
  wording guard that fails the build if the README or notebooks ever
  overstate that experience.

## What I would do next at production scale

- Auto Loader ingestion on a landing bucket, with schema evolution and
  Delta Live Tables expectations replacing the manual quarantine splits.
- Join OTC monthly production on `OTC_Prod_Unit_No` for a silver
  production table and gold decline-curve views per well.
- Vector Search over the unstructured corpus (daily flowback reports,
  completion narratives) beside the structured Q&A, with the same
  evaluation discipline. (The Explorer app already runs Vector Search over
  the well corpus on the Free Edition workspace.)
- CI on the notebooks (lint, unit tests on the cleaning functions,
  workspace bundle deployment) instead of manual import.

## Documentation

- [SETUP.md](SETUP.md): the click-by-click workspace setup checklist
- [ARCHITECTURE.md](ARCHITECTURE.md): components, data flow, grains, quality gates
- [results/METHOD.md](results/METHOD.md): how the published numbers were computed
- [explorer-v2/SPEC.md](explorer-v2/SPEC.md): the Explorer app specification
- [reporting/README.md](reporting/README.md): dashboard and Genie serialization notes
- [CHANGELOG.md](CHANGELOG.md): what changed, version by version, defects included

## Contributing

Contributions and issues are welcome. Start with
[CONTRIBUTING.md](CONTRIBUTING.md): it covers setup, the commit
convention, and this project's two standing rules (every published number
is computed, and defects are recorded, not smoothed over). Bugs and
feature requests use the issue templates; support questions belong in the
issue tracker too, marked as questions, since there is no separate forum.

## License

MIT. See [LICENSE](LICENSE). The code is MIT licensed; the source data
remains the Oklahoma Corporation Commission's public data, published under
their terms.
