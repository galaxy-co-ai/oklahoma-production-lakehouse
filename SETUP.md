# Setup checklist (account owner)

One-time setup for the Oklahoma Production Lakehouse in Databricks Free
Edition. About 20 minutes, most of it upload time.

## 1. Create the workspace

- [ ] Sign up for Databricks Free Edition: https://www.databricks.com/product/free-edition
- [ ] Confirm you land in the workspace home (not the account console).

## 2. Get the code in

- [ ] Workspace > Create > Git folder, and clone this repo, **or**
      upload the five files from `notebooks/` via Workspace > Import.
- [ ] Confirm all five notebooks open: 01 through 05.

## 3. Download the source data

From the OCC Oil & Gas Data Files page:
https://oklahoma.gov/occ/divisions/oil-gas/oil-gas-data.html

- [ ] **RBDMS Well Data** CSV (nightly file). Save it as exactly
      `rbdms-wells.csv`.
- [ ] **Well Completions / Formations** XLSX (2010 to present base file).
      Save it as exactly `completions-wells-formations-base.xlsx`.

The notebooks look for those exact filenames.

## 4. Create the catalog, volume, and upload

- [ ] Run notebook `01_ingest_bronze` once with default parameters.
      Its first cells create the `oklahoma_lakehouse` catalog, the
      bronze/silver/gold schemas, and the `bronze.landing` volume.
      (It will fail at the file-read step until the files exist: expected.)
      If `CREATE CATALOG` is not permitted, create a catalog named
      `oklahoma_lakehouse` in Catalog Explorer first, then re-run.
- [ ] Catalog Explorer > `oklahoma_lakehouse` > `bronze` > `landing`
      volume > Upload: both files from step 3.

## 5. Run order

- [ ] `01_ingest_bronze` (full run: both bronze tables land)
- [ ] `02_silver_wells`
- [ ] `03_silver_completions`
- [ ] `04_gold_analytics`
- [ ] `05_ai_retrieval_qa` (builds the evaluation table and runs the
      12-question self-check; expect 12/12 on the SQL path)

Check each notebook's run report before moving on: quarantine rates in
02 and 03, the Continental well count in 04.

## 6. Schedule it

- [ ] Create the job from `jobs/job_definition.md` (Workflows > Create
      Job), daily 07:00 America/Chicago.
- [ ] Run it once manually and confirm all four tasks succeed.

## 7. Optional: Genie space

- [ ] Data Intelligence / Genie: create a space over the seven gold
      tables built in 04. The table comments set by notebook 05 are its
      grounding context.
- [ ] Ask the 12 questions from notebook 05 and compare against the
      `gold.qa_evaluation` expected values.
