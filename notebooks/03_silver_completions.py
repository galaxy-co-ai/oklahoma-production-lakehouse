# Databricks notebook source
# MAGIC %md
# MAGIC # 03 - Silver Completions
# MAGIC
# MAGIC Turns `bronze.completions` into `silver.completions` at the grain the
# MAGIC publisher actually ships: **one row per well completion per formation
# MAGIC test** (API + Completion_No + Formation_Name). One API legitimately has
# MAGIC several rows: recompletions, multiple formations, multiple tests. Silver
# MAGIC preserves that grain; gold decides how to aggregate it.
# MAGIC
# MAGIC Cleaning rules, all explicit:
# MAGIC - `API_Number` normalized to a 10-digit string (strips float artifacts
# MAGIC   like `3500100002.0` from spreadsheet round-trips). Rows that cannot be
# MAGIC   normalized are quarantined.
# MAGIC - Dates cast to `date`. The publisher's unknown-date sentinel
# MAGIC   **1900-01-01** (and anything before 1950 on event dates) becomes null:
# MAGIC   an unknown spud date is not a spud date in 1900.
# MAGIC - `County` arrives as `001-ADAIR`: split into `county_code` (`001`) and
# MAGIC   `county_name` (`ADAIR`).
# MAGIC - Test rates (oil BBL/day, gas MCF/day, water BBL/day, GOR) cast to
# MAGIC   double; negative rates become null (a negative IP test is a keying
# MAGIC   error, not a measurement).
# MAGIC - Exact duplicate grain keys are quarantined with reason
# MAGIC   `duplicate_completion_row`; the duplication rate stays visible.
# MAGIC
# MAGIC Output tables: `silver.completions`, `silver.completions_quarantine`.

# COMMAND ----------

dbutils.widgets.text("catalog", "oklahoma_lakehouse")
CATALOG = dbutils.widgets.get("catalog")
spark.sql(f"USE CATALOG {CATALOG}")

# COMMAND ----------

from pyspark.sql import functions as F
from pyspark.sql.window import Window

bronze = spark.table(f"{CATALOG}.bronze.completions")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Helpers: API normalization and sentinel-safe dates

# COMMAND ----------


def normalize_api(col):
    """'3500100002', '3500100002.0', ' 3500100002 ' -> '3500100002'."""
    cleaned = F.regexp_replace(F.trim(col.cast("string")), r"\.0$", "")
    return cleaned


def clean_date(col):
    """Cast to date; publisher sentinel 1900-01-01 and pre-1950 -> null."""
    parsed = F.try_to_date(F.trim(col.cast("string")))
    return F.when(parsed < F.lit("1950-01-01").cast("date"), None).otherwise(parsed)


def clean_rate(col):
    """Cast to double; negative test rates -> null."""
    value = F.trim(col.cast("string")).cast("double")
    return F.when(value < 0, None).otherwise(value)


# COMMAND ----------

# MAGIC %md
# MAGIC ## Normalize and type

# COMMAND ----------

normalized = (
    bronze.withColumn("api", normalize_api(F.col("API_Number")))
    .withColumn("completion_no", F.trim(F.col("Completion_No")))
    .withColumn("well_name", F.trim(F.col("Well_Name")))
    .withColumn("well_number", F.trim(F.col("Well_Number")))
    .withColumn("operator_name", F.upper(F.trim(F.col("Operator_Name"))))
    .withColumn("operator_number", F.trim(F.col("Operator_Number")))
    .withColumn("well_status", F.trim(F.col("Well_Status")))
    .withColumn("well_type", F.trim(F.col("Well_Type")))
    .withColumn("county_code", F.split(F.trim(F.col("County")), "-").getItem(0))
    .withColumn(
        "county_name",
        F.upper(
            F.regexp_replace(F.trim(F.col("County")), "^[0-9]+-", "")
        ),
    )
    .withColumn("section", F.col("Section").cast("double").cast("int"))
    .withColumn("township", F.trim(F.col("Township")))
    .withColumn("range", F.trim(F.col("Range")))
    .withColumn("surface_lat", F.col("Surf_Lat_Y").cast("double"))
    .withColumn("surface_lon", F.col("Surf_Long_X").cast("double"))
    .withColumn("bh_county", F.upper(F.trim(F.col("BH_County"))))
    .withColumn("measured_total_depth_ft", F.col("Measured_Total_Depth").cast("double"))
    .withColumn("true_vertical_depth_ft", F.col("True_Vertical_Depth").cast("double"))
    .withColumn("lateral_length_ft", F.col("Length").cast("double"))
    .withColumn("spud_date", clean_date(F.col("Spud")))
    .withColumn("drilling_finished_date", clean_date(F.col("Drilling_Finished")))
    .withColumn("completion_date", clean_date(F.col("Well_Completion")))
    .withColumn("first_prod_date", clean_date(F.col("First_Prod")))
    .withColumn("first_sales_date", clean_date(F.col("First_Sales")))
    .withColumn("otc_prod_unit_no", F.trim(F.col("OTC_Prod_Unit_No")))
    .withColumn("formation_name", F.upper(F.trim(F.col("Formation_Name"))))
    .withColumn("formation_code", F.trim(F.col("Formation_Code")))
    .withColumn("has_frac", F.trim(F.col("Frac_Completion")).isNotNull())
    .withColumn("has_acid", F.trim(F.col("Acid_Completion")).isNotNull())
    .withColumn("test_date", clean_date(F.col("Test_Date")))
    .withColumn("test_oil_bbl_day", clean_rate(F.col("Oil_BBL_Per_Day")))
    .withColumn("test_gas_mcf_day", clean_rate(F.col("Gas_MCF_Per_Day")))
    .withColumn("test_water_bbl_day", clean_rate(F.col("Water_BBL_Per_Day")))
    .withColumn("test_gor", clean_rate(F.col("Gas_Oil_Ratio")))
    .withColumn("oil_gravity_api", F.col("Oil_Gravity").cast("double"))
    .withColumn("choke_size", F.trim(F.col("Choke_Size")))
    .withColumn("flow_tubing_pressure_psi", F.col("Flow_Tubing_Pressure").cast("double"))
    .withColumn("shut_in_pressure_psi", F.col("Shut_In_Pressure").cast("double"))
)

# Derived: best available completion year for trend analysis.
normalized = normalized.withColumn(
    "completion_year",
    F.coalesce(
        F.year(F.col("completion_date")),
        F.year(F.col("first_prod_date")),
        F.year(F.col("spud_date")),
    ),
)

# COMMAND ----------

# MAGIC %md
# MAGIC ## Validation, dedupe at grain, split clean vs. quarantine

# COMMAND ----------

flagged = normalized.withColumn("_api_valid", F.col("api").rlike("^[0-9]{10}$"))
flagged = flagged.withColumn(
    "_rn",
    F.row_number().over(
        Window.partitionBy("api", "completion_no", "formation_name", "test_date").orderBy(
            F.col("operator_name")
        )
    ),
)
flagged = flagged.withColumn(
    "_quarantine_reason",
    F.when(~F.col("_api_valid"), F.lit("invalid_api"))
    .when(F.col("_rn") > 1, F.lit("duplicate_completion_row"))
    .otherwise(F.lit(None).cast("string")),
)

silver_cols = [
    "api",
    "completion_no",
    "well_name",
    "well_number",
    "operator_name",
    "operator_number",
    "well_status",
    "well_type",
    "county_code",
    "county_name",
    "section",
    "township",
    "range",
    "surface_lat",
    "surface_lon",
    "bh_county",
    "measured_total_depth_ft",
    "true_vertical_depth_ft",
    "lateral_length_ft",
    "spud_date",
    "drilling_finished_date",
    "completion_date",
    "first_prod_date",
    "first_sales_date",
    "completion_year",
    "otc_prod_unit_no",
    "formation_name",
    "formation_code",
    "has_frac",
    "has_acid",
    "test_date",
    "test_oil_bbl_day",
    "test_gas_mcf_day",
    "test_water_bbl_day",
    "test_gor",
    "oil_gravity_api",
    "choke_size",
    "flow_tubing_pressure_psi",
    "shut_in_pressure_psi",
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
    .saveAsTable(f"{CATALOG}.silver.completions")
)
(
    quarantine.write.format("delta")
    .mode("overwrite")
    .option("overwriteSchema", "true")
    .saveAsTable(f"{CATALOG}.silver.completions_quarantine")
)

# COMMAND ----------

# MAGIC %md
# MAGIC ## Run report, including the OTC link coverage
# MAGIC `otc_prod_unit_no` is the join key to Oklahoma Tax Commission monthly
# MAGIC production. Its fill rate is reported every run: it is the ceiling on
# MAGIC any future production-layer join, and it should be watched, not assumed.

# COMMAND ----------

total = bronze.count()
kept = clean.count()
rejected = quarantine.count()
linked = clean.filter(F.col("otc_prod_unit_no").isNotNull()).count()
print(f"bronze rows:            {total:,}")
print(f"silver.completions:     {kept:,}")
print(f"quarantine:             {rejected:,}")
print(f"rows with OTC unit no.: {linked:,} ({linked / kept:.1%} of silver)")
display(
    quarantine.groupBy("_quarantine_reason").count().orderBy(F.desc("count"))
)
