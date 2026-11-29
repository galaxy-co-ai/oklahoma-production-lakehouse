# Databricks notebook source
# MAGIC %md
# MAGIC # 01 - Ingest Bronze
# MAGIC
# MAGIC Lands the two public Oklahoma Corporation Commission (OCC) source files in
# MAGIC Delta Lake **exactly as published**: no cleaning, no type inference, no
# MAGIC dropped columns. The only columns added are `_ingested_at` (timestamp) and
# MAGIC `_source_file` (provenance). Every downstream fix happens in silver, where
# MAGIC it is visible and tested, never silently at ingest.
# MAGIC
# MAGIC Sources (OCC Oil & Gas Data Files, https://oklahoma.gov/occ/divisions/oil-gas/oil-gas-data.html):
# MAGIC - `rbdms-wells.csv` - RBDMS well master, published nightly (~458k wells).
# MAGIC - `completions-wells-formations-base.xlsx` - well completions / formations /
# MAGIC   initial production tests, 2010 to present (~204k completion rows).
# MAGIC
# MAGIC Parameters (widgets, overridable from the Job):
# MAGIC - `catalog`: Unity Catalog catalog name (default `oklahoma_lakehouse`).
# MAGIC - `landing_path`: UC Volume folder holding the two uploaded source files.

# COMMAND ----------

dbutils.widgets.text("catalog", "oklahoma_lakehouse")
dbutils.widgets.text("landing_path", "")

CATALOG = dbutils.widgets.get("catalog")
_landing = dbutils.widgets.get("landing_path")
LANDING = _landing or f"/Volumes/{CATALOG}/bronze/landing"

print(f"Catalog: {CATALOG}")
print(f"Landing path: {LANDING}")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Catalog and schemas
# MAGIC One catalog, three medallion schemas. If `CREATE CATALOG` is not permitted
# MAGIC in your workspace, create the catalog in the Catalog Explorer UI first, or
# MAGIC pass the workspace default catalog name as the `catalog` parameter.

# COMMAND ----------

spark.sql(f"CREATE CATALOG IF NOT EXISTS {CATALOG}")
for schema in ("bronze", "silver", "gold"):
    spark.sql(f"CREATE SCHEMA IF NOT EXISTS {CATALOG}.{schema}")
spark.sql(f"CREATE VOLUME IF NOT EXISTS {CATALOG}.bronze.landing")
spark.sql(f"USE CATALOG {CATALOG}")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Bronze: RBDMS well master (CSV)
# MAGIC Read with `inferSchema=false` on purpose: bronze keeps the publisher's
# MAGIC bytes. A malformed value must survive to silver, where it is quarantined
# MAGIC with a reason, instead of failing or being coerced here.

# COMMAND ----------

from pyspark.sql import functions as F

wells_raw = (
    spark.read.option("header", "true")
    .option("inferSchema", "false")
    .option("multiLine", "true")
    .option("escape", '"')
    .csv(f"{LANDING}/rbdms-wells.csv")
)

wells_bronze = wells_raw.withColumn("_ingested_at", F.current_timestamp()).withColumn(
    "_source_file", F.lit("rbdms-wells.csv")
)

(
    wells_bronze.write.format("delta")
    .mode("overwrite")
    .option("overwriteSchema", "true")
    .saveAsTable(f"{CATALOG}.bronze.rbdms_wells")
)

print(f"bronze.rbdms_wells rows: {wells_bronze.count():,}")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Bronze: completions / formations / IP tests (XLSX)
# MAGIC Databricks Free Edition has no bundled Spark Excel connector, so the
# MAGIC workbook is read with pandas on the driver (76 MB, ~204k rows: comfortably
# MAGIC single-node) with every cell kept as a string, then converted to a Spark
# MAGIC DataFrame. Same bronze contract: raw values, plus provenance columns.
# MAGIC At production scale this step becomes an Auto Loader / spark-excel ingest;
# MAGIC the bronze table contract would not change.

# COMMAND ----------

# MAGIC %pip install openpyxl

# COMMAND ----------

import pandas as pd

pdf = pd.read_excel(
    f"{LANDING}/completions-wells-formations-base.xlsx",
    sheet_name="Sheet1",
    dtype=str,
    engine="openpyxl",
)
# Normalize only the header whitespace the publisher ships; values untouched.
pdf.columns = [
    __import__("re").sub(r"[ ,;{}()\n\t=]", "_", str(c).strip()) for c in pdf.columns
]

completions_bronze = spark.createDataFrame(pdf)
completions_bronze = completions_bronze.withColumn(
    "_ingested_at", F.current_timestamp()
).withColumn("_source_file", F.lit("completions-wells-formations-base.xlsx"))

(
    completions_bronze.write.format("delta")
    .mode("overwrite")
    .option("overwriteSchema", "true")
    .saveAsTable(f"{CATALOG}.bronze.completions")
)

print(f"bronze.completions rows: {completions_bronze.count():,}")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Ingest summary
# MAGIC Bronze row counts are recorded in the table history and printed below.
# MAGIC A nightly OCC refresh re-runs this notebook and overwrites bronze;
# MAGIC Delta time travel on the bronze tables is the audit trail.

# COMMAND ----------

for table in ("bronze.rbdms_wells", "bronze.completions"):
    df = spark.table(f"{CATALOG}.{table}")
    print(f"{table}: {df.count():,} rows, {len(df.columns)} columns")
