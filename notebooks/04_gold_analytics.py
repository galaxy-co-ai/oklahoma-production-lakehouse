# Databricks notebook source
# MAGIC %md
# MAGIC # 04 - Gold Analytics
# MAGIC
# MAGIC The answers layer. Every gold table is a question a hiring manager, a
# MAGIC production engineer, or a landman actually asks, pre-computed from
# MAGIC silver with plain SQL so any reviewer can read the logic top to bottom.
# MAGIC
# MAGIC Tables built:
# MAGIC - `gold.completions_by_operator_county_year` - completion counts at the
# MAGIC   operator x county x year grain (distinct wells and completion rows).
# MAGIC - `gold.top_operators_by_completions` - operator leaderboard, 2010 on.
# MAGIC - `gold.ip_rates_by_formation` - initial production (IP) test-rate
# MAGIC   distributions by formation: median and quartiles for oil, gas, water.
# MAGIC - `gold.continental_wells` - Continental Resources wells from the well
# MAGIC   master (their Oklahoma footprint in public data).
# MAGIC - `gold.continental_completions_by_year` - their completion trend.
# MAGIC - `gold.continental_by_county` / `gold.continental_by_formation` -
# MAGIC   where and in what rock they complete.
# MAGIC - `gold.continental_ip_summary` - their median IP rates by formation.
# MAGIC
# MAGIC Grain discipline: silver completions are one row per completion per
# MAGIC formation test, so "wells" always means `COUNT(DISTINCT api)` and
# MAGIC "completions" means `COUNT(DISTINCT api, completion_no)`. The two are
# MAGIC never conflated.

# COMMAND ----------

dbutils.widgets.text("catalog", "oklahoma_lakehouse")
CATALOG = dbutils.widgets.get("catalog")
spark.sql(f"USE CATALOG {CATALOG}")
C = CATALOG  # short alias for the SQL below

# COMMAND ----------

# MAGIC %md
# MAGIC ## Completions by operator, county, and year

# COMMAND ----------

spark.sql(
    f"""
    CREATE OR REPLACE TABLE {C}.gold.completions_by_operator_county_year
    USING DELTA AS
    SELECT
        operator_name,
        county_name,
        completion_year,
        COUNT(DISTINCT api) AS wells_completed,
        COUNT(DISTINCT api, completion_no) AS completions,
        COUNT(DISTINCT CASE WHEN has_frac THEN CONCAT_WS('-', api, CAST(completion_no AS STRING)) END) AS frac_completions,
        COUNT(otc_prod_unit_no) AS rows_with_otc_unit
    FROM {C}.silver.completions
    WHERE completion_year IS NOT NULL
    GROUP BY operator_name, county_name, completion_year
    """
)
print("gold.completions_by_operator_county_year built")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Top operators by completions (2010 to present, the file's coverage)

# COMMAND ----------

spark.sql(
    f"""
    CREATE OR REPLACE TABLE {C}.gold.top_operators_by_completions
    USING DELTA AS
    SELECT
        operator_name,
        COUNT(DISTINCT api) AS wells,
        COUNT(DISTINCT api, completion_no) AS completions,
        COUNT(DISTINCT county_name) AS counties_active,
        MIN(completion_year) AS first_completion_year,
        MAX(completion_year) AS last_completion_year,
        COUNT(DISTINCT CASE WHEN has_frac THEN CONCAT_WS('-', api, CAST(completion_no AS STRING)) END) AS frac_completions
    FROM {C}.silver.completions
    WHERE completion_year >= 2010
    GROUP BY operator_name
    ORDER BY completions DESC
    """
)
display(spark.table(f"{C}.gold.top_operators_by_completions").limit(25))

# COMMAND ----------

# MAGIC %md
# MAGIC ## IP test-rate distributions by formation
# MAGIC IP tests are the closest thing public data has to a well's first
# MAGIC impression: oil BBL/day, gas MCF/day, water BBL/day on the reported
# MAGIC test date. Medians and quartiles (percentile_approx), never just
# MAGIC averages: IP distributions are heavily right-skewed.

# COMMAND ----------

spark.sql(
    f"""
    CREATE OR REPLACE TABLE {C}.gold.ip_rates_by_formation
    USING DELTA AS
    SELECT
        formation_name,
        COUNT(*) AS tests,
        COUNT(DISTINCT api) AS wells_tested,
        percentile_approx(test_oil_bbl_day, 0.5) AS median_oil_bbl_day,
        percentile_approx(test_oil_bbl_day, 0.25) AS p25_oil_bbl_day,
        percentile_approx(test_oil_bbl_day, 0.75) AS p75_oil_bbl_day,
        percentile_approx(test_gas_mcf_day, 0.5) AS median_gas_mcf_day,
        percentile_approx(test_gas_mcf_day, 0.25) AS p25_gas_mcf_day,
        percentile_approx(test_gas_mcf_day, 0.75) AS p75_gas_mcf_day,
        percentile_approx(test_water_bbl_day, 0.5) AS median_water_bbl_day,
        percentile_approx(test_gor, 0.5) AS median_gor
    FROM {C}.silver.completions
    WHERE test_date IS NOT NULL
      AND formation_name IS NOT NULL
      AND formation_name <> ''
    GROUP BY formation_name
    HAVING COUNT(*) >= 30
    ORDER BY tests DESC
    """
)
display(spark.table(f"{C}.gold.ip_rates_by_formation").limit(25))

# COMMAND ----------

# MAGIC %md
# MAGIC ## The Continental Resources cut
# MAGIC The well master carries the operator as a plain string
# MAGIC (`CONTINENTAL RESOURCES`); the completions file carries variants
# MAGIC (`CONTINENTAL RESOURCES, INC.` and similar). Both are matched on the
# MAGIC normalized prefix so neither file's convention silently drops wells.

# COMMAND ----------

spark.sql(
    f"""
    CREATE OR REPLACE TABLE {C}.gold.continental_wells
    USING DELTA AS
    SELECT *
    FROM {C}.silver.wells
    WHERE operator LIKE 'CONTINENTAL RESOURCES%'
    """
)

spark.sql(
    f"""
    CREATE OR REPLACE TABLE {C}.gold.continental_completions_by_year
    USING DELTA AS
    SELECT
        completion_year,
        COUNT(DISTINCT api) AS wells_completed,
        COUNT(DISTINCT api, completion_no) AS completions,
        COUNT(DISTINCT CASE WHEN has_frac THEN CONCAT_WS('-', api, CAST(completion_no AS STRING)) END) AS frac_completions,
        COUNT(DISTINCT county_name) AS counties_active
    FROM {C}.silver.completions
    WHERE operator_name LIKE 'CONTINENTAL RESOURCES%'
      AND completion_year IS NOT NULL
    GROUP BY completion_year
    ORDER BY completion_year
    """
)

spark.sql(
    f"""
    CREATE OR REPLACE TABLE {C}.gold.continental_by_county
    USING DELTA AS
    SELECT
        county_name,
        COUNT(DISTINCT api) AS wells,
        COUNT(DISTINCT api, completion_no) AS completions,
        MIN(completion_year) AS first_year,
        MAX(completion_year) AS last_year
    FROM {C}.silver.completions
    WHERE operator_name LIKE 'CONTINENTAL RESOURCES%'
    GROUP BY county_name
    ORDER BY completions DESC
    """
)

spark.sql(
    f"""
    CREATE OR REPLACE TABLE {C}.gold.continental_by_formation
    USING DELTA AS
    SELECT
        formation_name,
        COUNT(DISTINCT api) AS wells,
        COUNT(DISTINCT api, completion_no) AS completions
    FROM {C}.silver.completions
    WHERE operator_name LIKE 'CONTINENTAL RESOURCES%'
      AND formation_name IS NOT NULL
      AND formation_name <> ''
    GROUP BY formation_name
    ORDER BY completions DESC
    """
)

spark.sql(
    f"""
    CREATE OR REPLACE TABLE {C}.gold.continental_ip_summary
    USING DELTA AS
    SELECT
        formation_name,
        COUNT(*) AS tests,
        percentile_approx(test_oil_bbl_day, 0.5) AS median_oil_bbl_day,
        percentile_approx(test_gas_mcf_day, 0.5) AS median_gas_mcf_day,
        percentile_approx(test_water_bbl_day, 0.5) AS median_water_bbl_day,
        percentile_approx(test_gor, 0.5) AS median_gor
    FROM {C}.silver.completions
    WHERE operator_name LIKE 'CONTINENTAL RESOURCES%'
      AND test_date IS NOT NULL
      AND formation_name IS NOT NULL
      AND formation_name <> ''
    GROUP BY formation_name
    ORDER BY tests DESC
    """
)

# COMMAND ----------

# MAGIC %md
# MAGIC ## Run report

# COMMAND ----------

clr_wells = spark.table(f"{C}.gold.continental_wells").count()
print(f"Continental Resources wells in silver.wells: {clr_wells:,}")
display(spark.table(f"{C}.gold.continental_completions_by_year"))
display(spark.table(f"{C}.gold.continental_by_county").limit(15))
display(spark.table(f"{C}.gold.continental_ip_summary").limit(15))
