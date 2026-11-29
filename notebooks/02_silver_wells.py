# Databricks notebook source
# MAGIC %md
# MAGIC # 02 - Silver Wells
# MAGIC
# MAGIC Turns `bronze.rbdms_wells` (all strings, as published) into
# MAGIC `silver.wells`: one typed row per well, keyed by the 10-digit API number.
# MAGIC
# MAGIC Cleaning rules, all explicit:
# MAGIC - `API` trimmed and kept as a **string** (leading zeros are significant).
# MAGIC   Rows whose API is not exactly 10 digits are quarantined.
# MAGIC - Coordinates cast to double; values outside Oklahoma's bounding box
# MAGIC   (lat 33.6 to 37.1, lon -103.1 to -94.4) are quarantined, not nulled:
# MAGIC   a bad coordinate is a data defect worth seeing.
# MAGIC - Duplicate APIs are deduplicated deterministically (first row after a
# MAGIC   stable sort); the extra copies are quarantined with reason
# MAGIC   `duplicate_api` so the nightly file's duplication rate stays visible.
# MAGIC
# MAGIC Output tables:
# MAGIC - `silver.wells` - clean well master.
# MAGIC - `silver.wells_quarantine` - rejected rows with `_quarantine_reason`.

# COMMAND ----------

dbutils.widgets.text("catalog", "oklahoma_lakehouse")
CATALOG = dbutils.widgets.get("catalog")
spark.sql(f"USE CATALOG {CATALOG}")

# COMMAND ----------

from pyspark.sql import functions as F
from pyspark.sql.window import Window

bronze = spark.table(f"{CATALOG}.bronze.rbdms_wells")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Normalize and type

# COMMAND ----------

normalized = (
    bronze.withColumn("api", F.trim(F.col("API")))
    .withColumn("well_name", F.trim(F.col("WELL_NAME")))
    .withColumn("well_num", F.trim(F.col("WELL_NUM")))
    .withColumn("operator", F.upper(F.trim(F.col("OPERATOR"))))
    .withColumn("well_status", F.trim(F.col("WELLSTATUS")))
    .withColumn("well_type", F.trim(F.col("WELLTYPE")))
    .withColumn("surface_lat", F.col("SH_LAT").cast("double"))
    .withColumn("surface_lon", F.col("SH_LON").cast("double"))
    .withColumn("county", F.upper(F.trim(F.col("COUNTY"))))
    .withColumn("section", F.col("SECTION").cast("int"))
    .withColumn("township", F.trim(F.col("TOWNSHIP")))
    .withColumn("range", F.trim(F.col("RANGE")))
    .withColumn("principal_meridian", F.trim(F.col("PM")))
    .withColumn("well_records_url", F.trim(F.col("WELL_RECORDS_DOCS")))
)

# COMMAND ----------

# MAGIC %md
# MAGIC ## Validation flags, then split clean vs. quarantine

# COMMAND ----------

flagged = (
    normalized.withColumn(
        "_api_valid", F.col("api").rlike("^[0-9]{10}$")
    )
    .withColumn(
        "_coords_valid",
        F.col("surface_lat").between(33.6, 37.1)
        & F.col("surface_lon").between(-103.1, -94.4),
    )
    .withColumn(
        "_rn",
        F.row_number().over(
            Window.partitionBy("api").orderBy(F.col("well_name"), F.col("operator"))
        ),
    )
)

flagged = flagged.withColumn(
    "_quarantine_reason",
    F.when(~F.col("_api_valid"), F.lit("invalid_api"))
    .when(
        F.col("surface_lat").isNull() | F.col("surface_lon").isNull(),
        F.lit("coordinates_missing"),
    )
    .when(~F.col("_coords_valid"), F.lit("coordinates_out_of_bounds"))
    .when(F.col("_rn") > 1, F.lit("duplicate_api"))
    .otherwise(F.lit(None).cast("string")),
)

silver_cols = [
    "api",
    "well_name",
    "well_num",
    "operator",
    "well_status",
    "well_type",
    "surface_lat",
    "surface_lon",
    "county",
    "section",
    "township",
    "range",
    "principal_meridian",
    "well_records_url",
    "_source_file",
    "_ingested_at",
]

clean = flagged.filter(F.col("_quarantine_reason").isNull()).select(*silver_cols)
quarantine = flagged.filter(F.col("_quarantine_reason").isNotNull()).select(
    *silver_cols, "_quarantine_reason", F.current_timestamp().alias("_quarantined_at")
)

(
    clean.write.format("delta")
    .mode("overwrite")
    .option("overwriteSchema", "true")
    .saveAsTable(f"{CATALOG}.silver.wells")
)
(
    quarantine.write.format("delta")
    .mode("overwrite")
    .option("overwriteSchema", "true")
    .saveAsTable(f"{CATALOG}.silver.wells_quarantine")
)

# COMMAND ----------

# MAGIC %md
# MAGIC ## Run report

# COMMAND ----------

total = bronze.count()
kept = clean.count()
rejected = quarantine.count()
print(f"bronze rows:        {total:,}")
print(f"silver.wells:       {kept:,}")
print(f"quarantine:         {rejected:,} ({rejected / total:.2%} of bronze)")
display(
    quarantine.groupBy("_quarantine_reason")
    .count()
    .orderBy(F.desc("count"))
)
