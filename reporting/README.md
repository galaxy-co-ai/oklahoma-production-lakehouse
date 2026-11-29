# Reporting surface as code

The two workspace-authored reporting assets, serialized from the live
workspace on 2026-11-29 so the reporting surface is reproducible from this
repo (Project punch item 1.8, closed by the reporting closeout pass).

- `dashboard.serialized.json`: the AI/BI (Lakeview) dashboard
  "Oklahoma Production Lakehouse", dashboard ID
  01f1ebcdd7891b22a03c18665d17930b. 7 datasets over the gold schema,
  3 pages, 8 widgets.
- `genie_space.serialized.json`: the Genie space "Oklahoma Production
  Lakehouse", space ID 01f1ebcc4c391bf0b2244db1699e942e. 6 gold tables,
  general instructions, 12 trusted example queries, 12 benchmark questions
  (last benchmark run: 12 of 12).

## Redeploy

Dashboard: create or update through the Lakeview dashboards API
(POST /api/2.0/lakeview/dashboards with `serialized_dashboard` set to the
file contents, or PATCH the existing dashboard ID), then publish.

Genie: create or update through the Genie spaces API
(POST /api/2.0/genie/spaces with `serialized_space` set to the file
contents, or the update endpoint for the existing space ID).

Both assets read only the `oklahoma_lakehouse.gold` schema (plus, for the
dashboard's data quality page, a quarantine dataset over
`oklahoma_lakehouse.silver.wells_quarantine`), so a lakehouse rebuilt by
the bundle job is all they need underneath them.

## Keeping these current

These files are snapshots. Whenever the dashboard or the Genie space is
edited in the workspace, re-export and commit the fresh serialization in
the same change. A reporting surface that exists only inside a workspace
is not done; that is the rule this folder exists to enforce.
