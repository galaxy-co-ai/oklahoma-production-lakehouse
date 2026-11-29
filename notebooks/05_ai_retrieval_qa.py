# Databricks notebook source
# MAGIC %md
# MAGIC # 05 - AI Retrieval / Q&A Layer (design + evaluation harness)
# MAGIC
# MAGIC A plain-English question layer over the gold tables, built in two tiers
# MAGIC so it works with or without AI features enabled:
# MAGIC
# MAGIC **Tier 1 - Databricks SQL / Genie (preferred where available).**
# MAGIC A Genie space pointed at the seven gold tables, with the table and
# MAGIC column comments below as its grounding context, answers natural-language
# MAGIC questions by generating SQL against gold. Where Genie is unavailable
# MAGIC (Free Edition availability varies by region and rollout), the same
# MAGIC questions run through the Tier 2 SQL set unchanged.
# MAGIC
# MAGIC **Tier 2 - Curated SQL question set (always works).**
# MAGIC Each evaluation question below carries a hand-written, reviewed SQL
# MAGIC query against gold. This is the fallback path and, more importantly,
# MAGIC the **ground truth** the Genie path is graded against.
# MAGIC
# MAGIC **Evaluation, not vibes.** `gold.qa_evaluation` stores one row per
# MAGIC question for the LATEST run only (a snapshot, replaced every run):
# MAGIC the question, the expected answer (produced by the reviewed Tier 2
# MAGIC SQL), the answer the system under test returned, and a pass flag.
# MAGIC Every run is also appended to `gold.qa_evaluation_history`, which is
# MAGIC the append-only record. Readers that show a score (the dashboard,
# MAGIC the app, the DQ scoreboard) read the snapshot, so a score on screen
# MAGIC always describes exactly one run. A Q&A layer that cannot show its score is a demo, not a
# MAGIC system. The harness at the bottom runs the Tier 2 set against itself
# MAGIC (sanity: 100% expected) and is structured so a Genie/API answer column
# MAGIC can be dropped in and graded by the same comparison.
# MAGIC
# MAGIC Also in scope by design (not in this notebook): the same retrieval
# MAGIC pattern extends to unstructured documents - the flowback daily-report
# MAGIC corpus - via Databricks Vector Search. It is deliberately left out of
# MAGIC the Free Edition build and named in the README's next steps rather
# MAGIC than half-built here.
# MAGIC
# MAGIC Comparison rule: numeric answers pass when they match the expected
# MAGIC value exactly for counts, or within 1% for medians/rates (Genie may
# MAGIC round). Text answers pass on normalized equality.

# COMMAND ----------

dbutils.widgets.text("catalog", "oklahoma_lakehouse")
CATALOG = dbutils.widgets.get("catalog")
spark.sql(f"USE CATALOG {CATALOG}")
C = CATALOG

# COMMAND ----------

# MAGIC %md
# MAGIC ## Grounding context: comments Genie (and humans) read
# MAGIC Genie grounds on table/column comments. These are set on gold so the
# MAGIC natural-language layer knows what "IP rate", "completion", and the
# MAGIC Continental cut mean in this lakehouse's terms.

# COMMAND ----------

spark.sql(
    f"COMMENT ON TABLE {C}.gold.top_operators_by_completions IS "
    "'Operators ranked by well completions in Oklahoma, 2010 to present, "
    "from Oklahoma Corporation Commission completion reports.'"
)
spark.sql(
    f"COMMENT ON TABLE {C}.gold.ip_rates_by_formation IS "
    "'Initial production (IP) test-rate distributions by geological formation: "
    "median and quartile oil (barrels/day), gas (MCF/day), and water "
    "(barrels/day) from reported well tests.'"
)
spark.sql(
    f"COMMENT ON TABLE {C}.gold.continental_completions_by_year IS "
    "'Continental Resources well completions in Oklahoma by year: wells, "
    "completion count, frac completions, and counties active.'"
)
spark.sql(
    f"COMMENT ON TABLE {C}.gold.continental_by_county IS "
    "'Continental Resources Oklahoma completions grouped by county.'"
)
spark.sql(
    f"COMMENT ON TABLE {C}.gold.continental_ip_summary IS "
    "'Continental Resources median initial production test rates by formation.'"
)
print("Gold table comments set.")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Evaluation table

# COMMAND ----------

spark.sql(
    f"""
    CREATE TABLE IF NOT EXISTS {C}.gold.qa_evaluation (
        run_at TIMESTAMP,
        question STRING,
        expected STRING,
        result STRING,
        pass BOOLEAN,
        path STRING
    ) USING DELTA
    """
)
print(f"{C}.gold.qa_evaluation ready")

spark.sql(
    f"""
    CREATE TABLE IF NOT EXISTS {C}.gold.qa_evaluation_history (
        run_at TIMESTAMP,
        question STRING,
        expected STRING,
        result STRING,
        pass BOOLEAN,
        path STRING
    ) USING DELTA
    """
)
print(f"{C}.gold.qa_evaluation_history ready")

# COMMAND ----------

# MAGIC %md
# MAGIC ## The evaluation question set (Tier 2 ground truth)
# MAGIC Twelve questions a reviewer would actually ask this data. Each carries
# MAGIC the reviewed SQL that defines its expected answer over gold.

# COMMAND ----------

QUESTIONS = [
    {
        "question": "How many wells does Continental Resources operate in Oklahoma?",
        "sql": f"SELECT COUNT(*) FROM {C}.gold.continental_wells",
        "kind": "count",
    },
    {
        "question": "Which county has the most Continental Resources completions?",
        "sql": (
            f"SELECT county_name FROM {C}.gold.continental_by_county "
            "ORDER BY completions DESC LIMIT 1"
        ),
        "kind": "text",
    },
    {
        "question": "In which year did Continental Resources complete the most wells?",
        "sql": (
            f"SELECT completion_year FROM {C}.gold.continental_completions_by_year "
            "ORDER BY wells_completed DESC LIMIT 1"
        ),
        "kind": "count",
    },
    {
        "question": "How many wells did Continental Resources complete in its best year?",
        "sql": (
            f"SELECT MAX(wells_completed) FROM {C}.gold.continental_completions_by_year"
        ),
        "kind": "count",
    },
    {
        "question": "Which operator has the most completions in Oklahoma since 2010?",
        "sql": (
            f"SELECT operator_name FROM {C}.gold.top_operators_by_completions "
            "ORDER BY completions DESC LIMIT 1"
        ),
        "kind": "text",
    },
    {
        "question": "How many total completions does the top operator have since 2010?",
        "sql": (
            f"SELECT MAX(completions) FROM {C}.gold.top_operators_by_completions"
        ),
        "kind": "count",
    },
    {
        "question": "Which formation has the highest median oil IP test rate?",
        "sql": (
            f"SELECT formation_name FROM {C}.gold.ip_rates_by_formation "
            "WHERE median_oil_bbl_day IS NOT NULL "
            "ORDER BY median_oil_bbl_day DESC LIMIT 1"
        ),
        "kind": "text",
    },
    {
        "question": "What is the median oil IP test rate for the Woodford formation?",
        "sql": (
            f"SELECT median_oil_bbl_day FROM {C}.gold.ip_rates_by_formation "
            "WHERE formation_name LIKE '%WOODFORD%' LIMIT 1"
        ),
        "kind": "rate",
    },
    {
        "question": "In how many counties has Continental Resources completed wells?",
        "sql": f"SELECT COUNT(*) FROM {C}.gold.continental_by_county",
        "kind": "count",
    },
    {
        "question": "What share of Continental Resources completions were frac completions in the most recent year?",
        "sql": (
            f"SELECT ROUND(100.0 * frac_completions / completions, 1) "
            f"FROM {C}.gold.continental_completions_by_year "
            "WHERE completions > 0 "
            "ORDER BY completion_year DESC LIMIT 1"
        ),
        "kind": "rate",
    },
    {
        "question": "Which formation accounts for the most Continental Resources completions?",
        "sql": (
            f"SELECT formation_name FROM {C}.gold.continental_by_formation "
            "ORDER BY completions DESC LIMIT 1"
        ),
        "kind": "text",
    },
    {
        "question": "How many formations have at least 30 IP tests statewide?",
        "sql": f"SELECT COUNT(*) FROM {C}.gold.ip_rates_by_formation",
        "kind": "count",
    },
]

print(f"{len(QUESTIONS)} evaluation questions loaded")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Harness
# MAGIC `run_sql_path()` executes the Tier 2 SQL and records each answer as
# MAGIC both expected and result (the self-check run). To grade Genie: create
# MAGIC the Genie space over the gold tables, ask the same questions, write
# MAGIC its answers into a `result` column keyed by question, and call
# MAGIC `answers_match()` per row - the comparison rule is identical.

# COMMAND ----------

from pyspark.sql import functions as F


def answers_match(expected, result, kind):
    """Counts: exact. Rates/medians: within 1%. Text: normalized equality."""
    if expected is None or result is None:
        return False
    if kind == "text":
        return str(expected).strip().upper() == str(result).strip().upper()
    try:
        e, r = float(expected), float(result)
    except (TypeError, ValueError):
        return str(expected).strip() == str(result).strip()
    if kind == "count":
        return e == r
    return abs(r - e) <= max(0.01 * abs(e), 1e-9)


def run_sql_path():
    rows = []
    for q in QUESTIONS:
        value = spark.sql(q["sql"]).collect()[0][0]
        rows.append(
            {
                "question": q["question"],
                "expected": None if value is None else str(value),
                "result": None if value is None else str(value),
                "pass": answers_match(value, value, q["kind"]),
                "path": "sql",
            }
        )
    return rows


results = run_sql_path()
results_df = spark.createDataFrame(results).withColumn(
    "run_at", F.current_timestamp()
)
# History is append-only; qa_evaluation itself is a latest-run snapshot, so
# every reader (dashboard, app, DQ scoreboard) sees exactly one run.
results_df.write.format("delta").mode("append").saveAsTable(
    f"{C}.gold.qa_evaluation_history"
)
results_df.write.format("delta").mode("overwrite").saveAsTable(
    f"{C}.gold.qa_evaluation"
)

passed = sum(1 for r in results if r["pass"])
print(f"SQL path self-check: {passed}/{len(results)} passed")
display(results_df.select("question", "expected", "pass"))

# COMMAND ----------

# MAGIC %md
# MAGIC ## Cost and limits notes
# MAGIC - Tier 2 SQL runs on the Free Edition serverless warehouse at no
# MAGIC   incremental cost; the full evaluation set is 12 small gold queries.
# MAGIC - A Genie run costs the same SQL execution plus model tokens for
# MAGIC   question-to-SQL generation; grading it against Tier 2 is what makes
# MAGIC   that spend auditable instead of anecdotal.
# MAGIC - Known failure mode to watch when grading Genie: grain confusion
# MAGIC   (counting completion rows where the question asks for distinct
# MAGIC   wells). The gold comments and the question set are written to expose
# MAGIC   exactly that error.
