# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).
Changelogs here are curated for humans, and defects found along the way are
recorded, not smoothed over.

## [Unreleased]

## [1.1.1] - 2026-12-01

### Added
- `LICENSE` (MIT), `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`,
  and `ARCHITECTURE.md`, completing the repository's community health files.
- Issue templates (bug report and feature request YAML forms), a
  repository pull request template, and `.github/CODEOWNERS`.
- `.editorconfig`, a social preview image, repository topics, and the
  Live Explorer app as the repository homepage.

### Changed
- README restructured into landing format: headline numbers, features, and
  quickstart up front; the dated build journal moved into this changelog.
- Wiki disabled; documentation lives in the repo, in one home.

### Fixed
- CI bundle-parse step now installs PyYAML first. The `validate` workflow
  had failed on every run since 2026-11-29 at that step (the clean
  setup-python environment has no PyYAML), which also meant the wording
  guard step never ran.
- The wording guard no longer trips on the project's own honest-scope
  disclaimer in the README.

## [1.1.0] - 2026-11-29

### Added
- Genie knowledge store: 12 structured SQL expressions (measures, filters,
  dimensions), synonyms on 15 columns, entity matching on low-cardinality
  columns, five sample questions, and a summary-style instruction block.
- Benchmark set grown from 12 to 35 questions, adding paraphrases and
  deliberate traps; every expected answer executed against the warehouse
  before filing.
- AI/BI dashboard published and certified: Continental Resources,
  Statewide context, and Data quality pages, with an "About this data"
  block covering sources, refresh cadence, and reading notes.
- Lakeflow declarative pipeline rebuilding bronze to gold into a separate
  `lakeflow` schema, with expectations on the silver tables; its silver
  well count matches the notebooks exactly (442,524).
- Data quality as a product: a saved DQ scoreboard query over the gold
  tables, a daily SQL alert that fires if the QA pass rate drops below
  100%, and Delta constraints (one CHECK, seven NOT NULL) on gold.
- Reporting surface serialized as code under `reporting/` (dashboard and
  Genie space), and the Explorer app source mirrored under `explorer-v2/`.

### Changed
- `gold.qa_evaluation` is now a latest-run snapshot (12 rows, replaced
  each run); every run is preserved in the append-only
  `gold.qa_evaluation_history`. Before this, the dashboard counter read
  24 "of 12" with superseded figures side by side.
- Notebook 05 (`ai_retrieval_qa`) added as the refresh job's fifth task;
  it had never been in the daily job, so the evaluation table only moved
  when the notebook ran by hand.
- Dashboard layout rebuilt in the editor: aligned grids on all three
  pages, taller statewide charts, a completions-by-year filter starting
  at 2010; verified in the rendered published view.

### Fixed
- NULL-coordinate quarantine: Spark's three-valued logic passed rows with
  NULL coordinates through the bounds check, so live silver held 15,116
  wells the pandas mirror had quarantined. Notebook 02 now routes them to
  quarantine with reason `coordinates_missing`; live silver matches the
  mirror exactly (442,524 wells; quarantine 15,139 rows).
- Frac grain: frac counts were tallied per formation row while completions
  were counted at the completion grain, pushing the 2025 Continental frac
  share to 117%. Notebook 04 now counts at the distinct completion grain
  (2025 share reads 100.0%), guarded by a Delta CHECK constraint
  (`frac_completions <= completions`).
- County grain semantics: `continental_by_county` counts distinct wells
  with a completion in that county (1,015), while `continental_wells`
  holds every located well (1,717). Table and column comments now state
  the grain, Genie carries a routing rule (county well counts come from
  the well master; ranks computed as count-greater plus one, never
  ROW_NUMBER), and the Explorer app's county figures were switched to the
  well master. Benchmark re-run after the fixes: 35 of 35 (100%), up from
  32 of 35 on the first full run.

## [1.0.0] - 2026-11-28

### Added
- Five notebooks implementing the medallion pipeline: `01` bronze ingest,
  `02` silver wells, `03` silver completions, `04` gold analytics,
  `05` AI retrieval and evaluation (Genie space plus a curated SQL
  question set as ground truth, 12 questions).
- Unity Catalog `oklahoma_lakehouse` with bronze, silver, and gold
  schemas and a UC Volume landing zone.
- Scheduled refresh job `oklahoma_lakehouse_refresh` (daily 07:00
  America/Chicago). First manual run succeeded in 5m 52s with all tasks
  green; the notebook 05 self-check passed 12 of 12.
- Local pandas mirror of the pipeline logic with computed results,
  charts, and a method note under `results/`.
- Databricks Asset Bundle (`databricks.yml`, `resources/refresh_job.yml`)
  describing the workspace and the job as code.
- CI `validate` workflow: notebook compilation, bundle YAML parse, and a
  wording guard against overstated experience claims.
- Live results at first run: bronze 457,663 wells and 203,595 completion
  rows; silver 442,524 wells and 60,649 completions (99.8% carrying an
  OTC production unit number); Continental cut of 1,717 wells and 1,033
  completions since 2010, top county Grady, top formation Woodford.

[Unreleased]: https://github.com/galaxy-co-ai/oklahoma-production-lakehouse/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/galaxy-co-ai/oklahoma-production-lakehouse/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/galaxy-co-ai/oklahoma-production-lakehouse/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/galaxy-co-ai/oklahoma-production-lakehouse/releases/tag/v1.0.0
