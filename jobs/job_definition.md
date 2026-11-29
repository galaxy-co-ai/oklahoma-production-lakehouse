# Job: oklahoma_lakehouse_refresh

The scheduled refresh that keeps the lakehouse current with the OCC's
nightly well file and the completions file. It chains notebooks 01 to 04
in dependency order; notebook 05 (AI layer) is run manually because its
evaluation results are meant to be reviewed, not silently accumulated.

## Definition

- **Name:** `oklahoma_lakehouse_refresh`
- **Compute:** serverless (Free Edition default). No cluster configuration.
- **Schedule:** daily at 07:00 America/Chicago, after the OCC nightly
  publish. Pause status: active.
- **Timeout:** 2 hours. **Retries:** 1 per task, 5-minute interval.
- **Notifications:** on failure, email the workspace owner.

## Tasks (in order)

| # | Task key | Notebook | Depends on | Parameters |
|---|----------|----------|------------|------------|
| 1 | `ingest_bronze` | `notebooks/01_ingest_bronze` | (none) | `catalog`, `landing_path` |
| 2 | `silver_wells` | `notebooks/02_silver_wells` | `ingest_bronze` | `catalog` |
| 3 | `silver_completions` | `notebooks/03_silver_completions` | `ingest_bronze` | `catalog` |
| 4 | `gold_analytics` | `notebooks/04_gold_analytics` | `silver_wells`, `silver_completions` | `catalog` |

Tasks 2 and 3 are independent of each other and run in parallel after
ingest. Task 4 waits for both silver tables.

## Parameters

Job-level parameters, passed through to each notebook's widgets:

| Parameter | Default | Meaning |
|-----------|---------|---------|
| `catalog` | `oklahoma_lakehouse` | Unity Catalog catalog for all schemas |
| `landing_path` | *(empty)* | UC Volume folder with the source files. Empty means notebook 01 derives `/Volumes/<catalog>/bronze/landing`. Only task 1 consumes it. |

## Before each scheduled run

The two source files in the landing volume must be current. The OCC
publishes the well CSV nightly and the completions file on its own
cadence; replacing the files in the volume (Catalog Explorer > volume >
Upload) is the only manual step. At production scale this becomes an
Auto Loader feed on a cloud landing bucket and the manual step disappears.

## Run history as evidence

Each run's notebook outputs include the run reports: bronze row counts,
silver quarantine rates by reason, the OTC link fill rate, and the
Continental well count. A healthy run shows stable quarantine rates;
a jump in `invalid_api` or `duplicate_api` means the publisher changed
something, and the run history is where that gets caught.

## Creating the job in the UI

Workflows > Create Job > add four notebook tasks with the paths, order,
and parameters above > Schedule: daily 07:00 America/Chicago > Create.
Then run it once manually ("Run now") and confirm all four tasks succeed
before relying on the schedule.
