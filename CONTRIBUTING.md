# Contributing

Thanks for looking under the hood. This project is a proof project built in
the open, and it is kept to a working standard: everything in it runs, and
every number in it is computed.

## Setup

You need a Databricks Free Edition workspace and about 20 minutes. The
click-by-click checklist is [SETUP.md](SETUP.md). In short:

1. Create the workspace and import this repo as a Git folder.
2. Download the two OCC source files (links in SETUP.md) and upload them
   into the landing volume.
3. Run the notebooks in order, 01 to 05, or run the refresh job.

For the published results only, no workspace is needed:
`results/run_local_mirror.py` runs the pipeline logic in pandas against
the OCC files in `data/` and regenerates the tables and charts in
`results/`. Python 3.11 matches CI.

## Making a change

- Branch off `main`. One change per pull request.
- Use [Conventional Commits](https://www.conventionalcommits.org/):
  `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`,
  `chore`, with a scope when it helps (`fix(notebooks): ...`).
- Fill in the pull request template. CI must pass: every notebook
  compiles, the bundle YAML parses, and the wording guard passes.
- Add a `CHANGELOG.md` entry under `## [Unreleased]` for anything a
  reader of the project would want to know.

## Notebook conventions

- Every notebook takes a `catalog` widget parameter (default
  `oklahoma_lakehouse`).
- Every notebook prints a run report, including quarantine counts and
  reasons. A run that cannot show its data quality is not done.
- Cleaning rules live in the silver notebooks; the local mirror in
  `results/` implements the same rules. Change one, change the other,
  and say so in the pull request.

## The two standing rules

1. **Every published number is computed.** Figures in the README,
   `results/`, or the dashboard come from the local mirror or a live
   workspace run against the OCC files. Never type a number from memory,
   and never illustrate a result. If a number changes, the run that
   produced the new one is named in the pull request.
2. **Defects are recorded, not smoothed over.** Data quirks, logic bugs,
   and platform limits go in the CHANGELOG and the method note with
   their counts and their fixes. This project's credibility is the
   product; an honest defect log is a feature.

A related wording rule, enforced by CI: describe the experience this
project actually demonstrates. Do not inflate it.

## Questions and bugs

Open an issue with the templates provided. For bugs, include the
notebook or surface, the run report excerpt, and what you expected.
Security reports follow [SECURITY.md](SECURITY.md), not the public
tracker.
