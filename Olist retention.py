"""Analisis retention Olist: SQLite di Google Colab, hasil CSV untuk Power BI."""
import sqlite3
from pathlib import Path

import pandas as pd

DATA_DIR = Path(".")  # folder tempat CSV Olist
OUT_DIR = Path("output")
WINDOW_DAYS = 180  # repeat dihitung dalam 180 hari sejak order pertama

FILES: dict[str, str] = {
    "customers": "olist_customers_dataset.csv",
    "orders": "olist_orders_dataset.csv",
    "order_items": "olist_order_items_dataset.csv",
    "order_reviews": "olist_order_reviews_dataset.csv",
}

# Satu baris per order yang sudah terkirim (status delivered)
BASE_SQL = """
DROP TABLE IF EXISTS fact_orders;
CREATE TABLE fact_orders AS
WITH items AS (
    SELECT order_id, SUM(price) AS revenue, SUM(freight_value) AS freight
    FROM order_items GROUP BY order_id
),
reviews AS (
    SELECT order_id, AVG(review_score) AS score
    FROM order_reviews GROUP BY order_id
)
SELECT c.customer_unique_id, c.customer_state, o.order_id,
       DATE(o.order_purchase_timestamp) AS order_date,
       i.revenue, i.freight, r.score,
       CASE
           WHEN o.order_delivered_customer_date IS NULL THEN 'Tidak diketahui'
           WHEN DATE(o.order_delivered_customer_date)
                > DATE(o.order_estimated_delivery_date) THEN 'Telat'
           ELSE 'Tepat waktu'
       END AS delivery_status,
       ROW_NUMBER() OVER (
           PARTITION BY c.customer_unique_id
           ORDER BY o.order_purchase_timestamp, o.order_id
       ) AS order_number
FROM orders o
JOIN customers c ON c.customer_id = o.customer_id
LEFT JOIN items i ON i.order_id = o.order_id
LEFT JOIN reviews r ON r.order_id = o.order_id
WHERE o.order_status = 'delivered';
"""

# Order pertama tiap pelanggan + apakah dia beli lagi di hari lain
FIRST_SQL = f"""
DROP TABLE IF EXISTS first_orders;
CREATE TABLE first_orders AS
SELECT f.*,
       EXISTS (
           SELECT 1 FROM fact_orders n
           WHERE n.customer_unique_id = f.customer_unique_id
             AND n.order_date > f.order_date
             AND n.order_date <= DATE(f.order_date, '+{WINDOW_DAYS} days')
       ) AS repeated
FROM fact_orders f
WHERE f.order_number = 1
  -- buang pelanggan baru yang belum punya waktu penuh untuk beli lagi
  AND f.order_date <= (SELECT DATE(MAX(order_date), '-{WINDOW_DAYS} days')
                       FROM fact_orders);
"""

QUERIES: dict[str, str] = {
    "sales_monthly": """
        SELECT STRFTIME('%Y-%m', order_date) AS month,
               COUNT(*) AS orders,
               COUNT(DISTINCT customer_unique_id) AS customers,
               ROUND(SUM(revenue), 2) AS revenue
        FROM fact_orders GROUP BY month ORDER BY month
    """,
    "repeat_summary": """
        SELECT COUNT(*) AS customers,
               SUM(repeated) AS repeat_customers,
               ROUND(100.0 * AVG(repeated), 2) AS repeat_rate_pct
        FROM first_orders
    """,
    "cohort": """
        WITH firsts AS (
            SELECT customer_unique_id, order_date AS first_date
            FROM fact_orders WHERE order_number = 1
        ),
        activity AS (
            SELECT DISTINCT f.customer_unique_id,
                   STRFTIME('%Y-%m', f.first_date) AS cohort,
                   (STRFTIME('%Y', o.order_date) - STRFTIME('%Y', f.first_date)) * 12
                   + STRFTIME('%m', o.order_date) - STRFTIME('%m', f.first_date)
                     AS month_number
            FROM firsts f
            JOIN fact_orders o USING (customer_unique_id)
        ),
        counts AS (
            SELECT cohort, month_number, COUNT(*) AS customers
            FROM activity GROUP BY cohort, month_number
        )
        SELECT cohort, month_number, customers,
               ROUND(100.0 * customers / MAX(customers)
                     OVER (PARTITION BY cohort), 2) AS retention_pct
        FROM counts ORDER BY cohort, month_number
    """,
    "repeat_by_delivery": """
        SELECT delivery_status, COUNT(*) AS customers,
               ROUND(100.0 * AVG(repeated), 2) AS repeat_rate_pct
        FROM first_orders GROUP BY delivery_status
    """,
    "repeat_by_review": """
        SELECT CAST(ROUND(score) AS INTEGER) AS review_score,
               COUNT(*) AS customers,
               ROUND(100.0 * AVG(repeated), 2) AS repeat_rate_pct
        FROM first_orders WHERE score IS NOT NULL
        GROUP BY review_score ORDER BY review_score
    """,
    "repeat_by_state": """
        SELECT customer_state, COUNT(*) AS customers,
               ROUND(100.0 * AVG(repeated), 2) AS repeat_rate_pct
        FROM first_orders GROUP BY customer_state
        HAVING COUNT(*) >= 500 ORDER BY repeat_rate_pct DESC
    """,
}


def load_tables(conn: sqlite3.Connection) -> None:
    """Muat semua CSV ke SQLite."""
    missing = [f for f in FILES.values() if not (DATA_DIR / f).exists()]
    if missing:
        raise FileNotFoundError(f"Upload dulu file ini: {', '.join(missing)}")
    for table, filename in FILES.items():
        df = pd.read_csv(DATA_DIR / filename)
        df.to_sql(table, conn, if_exists="replace", index=False)
    conn.execute("CREATE INDEX IF NOT EXISTS ix_cust ON customers(customer_id)")


def run_analysis(conn: sqlite3.Connection) -> dict[str, pd.DataFrame]:
    """Buat tabel dasar, jalankan query, dan simpan hasilnya ke CSV."""
    conn.executescript(BASE_SQL)
    conn.execute(
        "CREATE INDEX ix_fact ON fact_orders(customer_unique_id, order_date)"
    )
    conn.executescript(FIRST_SQL)

    OUT_DIR.mkdir(exist_ok=True)
    results: dict[str, pd.DataFrame] = {}
    for name, sql in QUERIES.items():
        results[name] = pd.read_sql(sql, conn)
        results[name].to_csv(OUT_DIR / f"{name}.csv", index=False)
    pd.read_sql("SELECT * FROM fact_orders", conn).to_csv(
        OUT_DIR / "fact_orders.csv", index=False
    )
    return results


def main() -> None:
    """Jalankan seluruh pipeline."""
    conn = sqlite3.connect("olist.db")
    try:
        load_tables(conn)
        for name, df in run_analysis(conn).items():
            print(f"\n=== {name} ===")
            print(df.head(15).to_string(index=False))
    finally:
        conn.close()


if __name__ == "__main__":
    main()
