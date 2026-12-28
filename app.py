"""Dashboard retention Olist. Jalankan: streamlit run app.py"""
import sqlite3
from pathlib import Path

import pandas as pd
import streamlit as st

import olist_retention as pipeline

ROOT = Path(__file__).parent
DATA_DIR = ROOT / "output"


@st.cache_resource(show_spinner="Mengolah data Olist...")
def build() -> None:
    """Buat folder output dari CSV mentah, sekali per server."""
    pipeline.DATA_DIR = ROOT
    pipeline.OUT_DIR = DATA_DIR
    conn = sqlite3.connect(":memory:")
    try:
        pipeline.load_tables(conn)
        pipeline.run_analysis(conn)
    finally:
        conn.close()


@st.cache_data
def load(name: str) -> pd.DataFrame:
    """Baca satu CSV hasil olist_retention.py."""
    return pd.read_csv(DATA_DIR / f"{name}.csv")


st.set_page_config(page_title="Retention pelanggan Olist", layout="wide")
st.title("Seberapa sering pelanggan Olist beli lagi?")

try:
    build()
    summary = load("repeat_summary").iloc[0]
    sales = load("sales_monthly")
    cohort = load("cohort")
    delivery = load("repeat_by_delivery")
    review = load("repeat_by_review")
    state = load("repeat_by_state")
except FileNotFoundError as err:
    st.error(str(err))
    st.stop()

c1, c2, c3 = st.columns(3)
c1.metric("Repeat rate (180 hari)", f"{summary['repeat_rate_pct']:.2f}%")
c2.metric("Pelanggan dianalisis", f"{int(summary['customers']):,}")
c3.metric("Beli lagi", f"{int(summary['repeat_customers']):,}")

st.subheader("Revenue bulanan")
st.line_chart(sales, x="month", y="revenue", x_label="Bulan", y_label="Revenue (BRL)")

left, right = st.columns(2)
with left:
    st.subheader("Repeat rate per status pengiriman")
    st.bar_chart(delivery, x="delivery_status", y="repeat_rate_pct",
                 x_label="Status", y_label="%")
    st.dataframe(delivery, hide_index=True)
with right:
    st.subheader("Repeat rate per rating")
    st.bar_chart(review, x="review_score", y="repeat_rate_pct",
                 x_label="Rating", y_label="%")
    st.dataframe(review, hide_index=True)

st.subheader("Retention per cohort (%)")
table = cohort[cohort["month_number"].between(1, 6)].pivot(
    index="cohort", columns="month_number", values="retention_pct"
)
# Isi 0 untuk bulan yang sudah lewat, biarkan kosong untuk bulan yang belum terjadi
table = table.reindex(index=sorted(cohort["cohort"].unique()), columns=range(1, 7))
last_month = pd.Period(sales["month"].max(), freq="M")
for month in table.columns:
    passed = [pd.Period(c, freq="M") + month <= last_month for c in table.index]
    table.loc[passed, month] = table.loc[passed, month].fillna(0)
table.columns = [f"Bulan {m}" for m in table.columns]
st.dataframe(table.style.format("{:.2f}", na_rep="").highlight_max(axis=None))

st.subheader("Repeat rate per state")
st.bar_chart(state, x="customer_state", y="repeat_rate_pct",
             x_label="State", y_label="%", sort="-repeat_rate_pct")

st.caption("Perbedaan antar kelompok menunjukkan korelasi, belum sebab-akibat.")
