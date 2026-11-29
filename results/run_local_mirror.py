"""Local mirror of notebooks 02 (silver wells), 03 (silver completions) and
04 (gold analytics) from the Oklahoma Production Lakehouse.

Same cleaning rules, pandas instead of Spark, run against the real OCC
source files so the repo carries real results, not promises. Outputs land
in this folder: summary_stats.json, the gold CSVs, charts, METHOD.md data.

Run: python3 run_local_mirror.py
"""

import json
import re
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
DATA = HERE.parent.parent / "data-samples"
OUT = HERE

CONTINENTAL_PREFIX = "CONTINENTAL RESOURCES"

# ---------------------------------------------------------------- wells (02)

w_raw = pd.read_csv(
    DATA / "rbdms-wells.csv", dtype=str, keep_default_na=False
)
wells_bronze_rows = len(w_raw)

w = pd.DataFrame()
w["api"] = w_raw["API"].str.strip()
w["well_name"] = w_raw["WELL_NAME"].str.strip()
w["well_num"] = w_raw["WELL_NUM"].str.strip()
w["operator"] = w_raw["OPERATOR"].str.strip().str.upper()
w["well_status"] = w_raw["WELLSTATUS"].str.strip()
w["well_type"] = w_raw["WELLTYPE"].str.strip()
w["surface_lat"] = pd.to_numeric(w_raw["SH_LAT"], errors="coerce")
w["surface_lon"] = pd.to_numeric(w_raw["SH_LON"], errors="coerce")
w["county"] = w_raw["COUNTY"].str.strip().str.upper()

w["_api_valid"] = w["api"].str.fullmatch(r"[0-9]{10}").fillna(False)
w["_coords_valid"] = w["surface_lat"].between(33.6, 37.1) & w[
    "surface_lon"
].between(-103.1, -94.4)
# row_number over (partition by api order by well_name, operator), nulls first
w = w.sort_values(
    ["api", "well_name", "operator"], kind="mergesort", na_position="first"
)
w["_rn"] = w.groupby("api", dropna=False).cumcount() + 1
w = w.sort_index()

w["_quarantine_reason"] = np.select(
    [
        ~w["_api_valid"],
        ~w["_coords_valid"],
        w["_rn"] > 1,
    ],
    ["invalid_api", "coordinates_out_of_bounds", "duplicate_api"],
    default=None,
)
silver_wells = w[w["_quarantine_reason"].isna()].copy()
wells_quarantine = w[w["_quarantine_reason"].notna()].copy()
wells_quarantine_counts = (
    wells_quarantine["_quarantine_reason"].value_counts().to_dict()
)

continental_wells = silver_wells[
    silver_wells["operator"].str.startswith(CONTINENTAL_PREFIX, na=False)
]

# ---------------------------------------------------------- completions (03)

c_raw = pd.read_excel(DATA / "completions-wells-formations-base.xlsx")
completions_bronze_rows = len(c_raw)


def normalize_api_series(s):
    def norm(v):
        if pd.isna(v):
            return None
        t = str(v).strip()
        t = re.sub(r"\.0$", "", t)
        return t

    return s.map(norm)


def clean_date_series(s, stats, name):
    parsed = pd.to_datetime(s, errors="coerce")
    sentinel = parsed.notna() & (parsed < "1950-01-01")
    stats[f"sentinel_dates_nulled_{name}"] = int(sentinel.sum())
    return parsed.where(~sentinel)


def clean_rate_series(s, stats, name):
    v = pd.to_numeric(s, errors="coerce")
    neg = v.notna() & (v < 0)
    stats[f"negative_rates_nulled_{name}"] = int(neg.sum())
    return v.where(~neg)


date_stats = {}
rate_stats = {}

c = pd.DataFrame()
c["api"] = normalize_api_series(c_raw["API_Number"])


def completion_no_str(v):
    if pd.isna(v):
        return None
    t = str(v).strip()
    return re.sub(r"\.0$", "", t)


c["completion_no"] = c_raw["Completion_No"].map(completion_no_str)
c["well_name"] = c_raw["Well_Name"].astype("string").str.strip()
c["operator_name"] = (
    c_raw["Operator_Name"].astype("string").str.strip().str.upper()
)
c["county_code"] = (
    c_raw["County"].astype("string").str.strip().str.split("-").str.get(0)
)
c["county_name"] = (
    c_raw["County"]
    .astype("string")
    .str.strip()
    .str.replace(r"^[0-9]+-", "", regex=True)
    .str.upper()
)
for src, dst in [
    ("Spud", "spud_date"),
    ("Drilling_Finished", "drilling_finished_date"),
    ("Well_Completion", "completion_date"),
    ("First_Prod", "first_prod_date"),
    ("First_Sales", "first_sales_date"),
    ("Test_Date", "test_date"),
]:
    c[dst] = clean_date_series(c_raw[src], date_stats, dst)
c["formation_name"] = (
    c_raw["Formation_Name"].astype("string").str.strip().str.upper()
)
frac = c_raw["Frac_Completion"].astype("string").str.strip()
c["has_frac"] = frac.notna() & (frac != "")
c["test_oil_bbl_day"] = clean_rate_series(
    c_raw["Oil_BBL_Per_Day"], rate_stats, "oil"
)
c["test_gas_mcf_day"] = clean_rate_series(
    c_raw["Gas_MCF_Per_Day"], rate_stats, "gas"
)
c["test_water_bbl_day"] = clean_rate_series(
    c_raw["Water_BBL_Per_Day"], rate_stats, "water"
)
c["test_gor"] = clean_rate_series(
    c_raw["Gas_Oil_Ratio"], rate_stats, "gor"
)
c["otc_prod_unit_no"] = c_raw["OTC_Prod_Unit_No"].astype("string").str.strip()

c["completion_year"] = (
    c["completion_date"].dt.year.fillna(c["first_prod_date"].dt.year)
    .fillna(c["spud_date"].dt.year)
)

c["_api_valid"] = c["api"].str.fullmatch(r"[0-9]{10}").fillna(False)
# row_number over grain (api, completion_no, formation_name, test_date),
# order by operator_name; null keys group together as in Spark windows.
c["_g_formation"] = c["formation_name"].fillna("\x00NULL")
c["_g_test_date"] = c["test_date"].astype("string").fillna("\x00NULL")
c["_g_completion_no"] = c["completion_no"].fillna("\x00NULL")
c = c.sort_values(
    ["api", "_g_completion_no", "_g_formation", "_g_test_date", "operator_name"],
    kind="mergesort",
    na_position="first",
)
c["_rn"] = c.groupby(
    ["api", "_g_completion_no", "_g_formation", "_g_test_date"], dropna=False
).cumcount() + 1
c = c.sort_index()
c["_quarantine_reason"] = np.select(
    [~c["_api_valid"], c["_rn"] > 1],
    ["invalid_api", "duplicate_completion_row"],
    default=None,
)
silver_comp = c[c["_quarantine_reason"].isna()].copy()
comp_quarantine = c[c["_quarantine_reason"].notna()].copy()
comp_quarantine_counts = (
    comp_quarantine["_quarantine_reason"].value_counts().to_dict()
)

# ---------------------------------------------------------------- gold (04)


def distinct_completions(df):
    return int(df[["api", "completion_no"]].drop_duplicates().shape[0])


# Continental cut
cont_wells_n = int(len(continental_wells))
cont = silver_comp[
    silver_comp["operator_name"].str.startswith(CONTINENTAL_PREFIX, na=False)
].copy()
cont_completions_total = distinct_completions(cont)
cont_wells_in_completions = int(cont["api"].nunique())

# By year (all years, mirrors gold.continental_completions_by_year)
by_year = (
    cont[cont["completion_year"].notna()]
    .groupby("completion_year")
    .apply(
        lambda g: pd.Series(
            {
                "wells_completed": g["api"].nunique(),
                "completions": distinct_completions(g),
                "frac_completions": int(g["has_frac"].sum()),
                "counties_active": g["county_name"].nunique(),
            }
        )
    )
    .reset_index()
    .rename(columns={"completion_year": "completion_year"})
)
by_year["completion_year"] = by_year["completion_year"].astype(int)
by_year = by_year.sort_values("completion_year")
by_year.to_csv(OUT / "continental_completions_by_year.csv", index=False)
assert int(by_year["completions"].sum()) == cont_completions_total, (
    "by-year sum does not reconcile with total Continental completions"
)

# By county (mirrors gold.continental_by_county)
by_county = (
    cont.groupby("county_name")
    .apply(
        lambda g: pd.Series(
            {
                "wells": g["api"].nunique(),
                "completions": distinct_completions(g),
                "first_year": (
                    int(g["completion_year"].min())
                    if g["completion_year"].notna().any()
                    else None
                ),
                "last_year": (
                    int(g["completion_year"].max())
                    if g["completion_year"].notna().any()
                    else None
                ),
            }
        )
    )
    .reset_index()
    .sort_values("completions", ascending=False)
)
by_county.to_csv(OUT / "continental_by_county.csv", index=False)

# By formation (mirrors gold.continental_by_formation)
cont_f = cont[cont["formation_name"].notna() & (cont["formation_name"] != "")]
by_formation = (
    cont_f.groupby("formation_name")
    .apply(
        lambda g: pd.Series(
            {
                "wells": g["api"].nunique(),
                "completions": distinct_completions(g),
            }
        )
    )
    .reset_index()
    .sort_values("completions", ascending=False)
)
by_formation.to_csv(OUT / "continental_by_formation.csv", index=False)

# IP medians for Continental: test rows (test_date present), rates as
# reported; nulls excluded, reported zeros kept (percentile_approx parity).
cont_tests = cont[cont["test_date"].notna()]
med_oil = float(cont_tests["test_oil_bbl_day"].median())
med_gas = float(cont_tests["test_gas_mcf_day"].median())
med_water = float(cont_tests["test_water_bbl_day"].median())

# Frac share at the completion grain: a completion counts as a frac
# completion when any of its silver rows carries frac detail text.
frac_by_completion = cont.groupby(["api", "completion_no"])["has_frac"].any()
frac_share = float(frac_by_completion.mean())

# Top operators since 2010 (mirrors gold.top_operators_by_completions)
since2010 = silver_comp[silver_comp["completion_year"] >= 2010]
top_ops = (
    since2010.groupby("operator_name")
    .apply(
        lambda g: pd.Series(
            {
                "wells": g["api"].nunique(),
                "completions": distinct_completions(g),
                "counties_active": g["county_name"].nunique(),
                "first_completion_year": int(g["completion_year"].min()),
                "last_completion_year": int(g["completion_year"].max()),
                "frac_completions": int(g["has_frac"].sum()),
            }
        )
    )
    .reset_index()
    .sort_values("completions", ascending=False)
    .head(25)
)
top_ops.to_csv(OUT / "top_operators_since_2010.csv", index=False)

# IP by formation, all operators (mirrors gold.ip_rates_by_formation,
# formations with at least 30 tests)
ip = silver_comp[
    silver_comp["test_date"].notna()
    & silver_comp["formation_name"].notna()
    & (silver_comp["formation_name"] != "")
]
ip_by_formation = (
    ip.groupby("formation_name")
    .apply(
        lambda g: pd.Series(
            {
                "tests": len(g),
                "median_oil_bbl_day": g["test_oil_bbl_day"].median(),
                "median_gas_mcf_day": g["test_gas_mcf_day"].median(),
                "median_water_bbl_day": g["test_water_bbl_day"].median(),
            }
        )
    )
    .reset_index()
    .rename(columns={"formation_name": "formation"})
)
ip_by_formation = ip_by_formation[ip_by_formation["tests"] >= 30].sort_values(
    "tests", ascending=False
)
ip_by_formation["tests"] = ip_by_formation["tests"].astype(int)
for col in ["median_oil_bbl_day", "median_gas_mcf_day", "median_water_bbl_day"]:
    ip_by_formation[col] = ip_by_formation[col].round(1)
ip_by_formation.to_csv(OUT / "ip_by_formation.csv", index=False)

# ------------------------------------------------------------- summary JSON

by_year_2010 = by_year[by_year["completion_year"] >= 2010]
summary = {
    "dataset": {
        "wells_file_rows": int(wells_bronze_rows),
        "completions_file_rows": int(completions_bronze_rows),
        "total_wells_silver": int(len(silver_wells)),
        "total_completion_rows_silver": int(len(silver_comp)),
        "total_completions_distinct": distinct_completions(silver_comp),
        "distinct_operators": int(silver_comp["operator_name"].nunique()),
        "distinct_operators_well_master": int(
            silver_wells["operator"].nunique()
        ),
        "completion_year_min": int(silver_comp["completion_year"].min()),
        "completion_year_max": int(silver_comp["completion_year"].max()),
    },
    "continental_resources": {
        "wells_in_well_master": cont_wells_n,
        "wells_in_completions_file": cont_wells_in_completions,
        "completion_rows": int(len(cont)),
        "completions": cont_completions_total,
        "completions_by_year_2010_present": {
            str(int(r.completion_year)): int(r.completions)
            for r in by_year_2010.itertuples()
        },
        "top_counties_by_completions": [
            {
                "county": r.county_name,
                "wells": int(r.wells),
                "completions": int(r.completions),
            }
            for r in by_county.head(10).itertuples()
        ],
        "top_formations_by_completions": [
            {
                "formation": r.formation_name,
                "wells": int(r.wells),
                "completions": int(r.completions),
            }
            for r in by_formation.head(10).itertuples()
        ],
        "ip_test_rows": int(len(cont_tests)),
        "median_ip_oil_bbl_day": med_oil,
        "median_ip_gas_mcf_day": med_gas,
        "median_ip_water_bbl_day": med_water,
        "frac_share_of_completions": round(frac_share, 4),
    },
    "data_quality": {
        "wells_quarantine_counts": {
            k: int(v) for k, v in wells_quarantine_counts.items()
        },
        "completions_quarantine_counts": {
            k: int(v) for k, v in comp_quarantine_counts.items()
        },
        **{k: int(v) for k, v in date_stats.items()},
        **{k: int(v) for k, v in rate_stats.items()},
        "completions_rows_with_otc_unit_no": int(
            silver_comp["otc_prod_unit_no"].notna().sum()
        ),
    },
}
with open(OUT / "summary_stats.json", "w") as f:
    json.dump(summary, f, indent=2)

print(json.dumps(summary, indent=2))
print("CSVs written:", sorted(p.name for p in OUT.glob("*.csv")))
