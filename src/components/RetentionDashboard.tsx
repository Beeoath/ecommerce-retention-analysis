import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BookOpen, Grid3X3, LayoutDashboard, MapPin } from 'lucide-react';
import type { RetentionAnalysis } from '../types.ts';

export type NavSection = 'dashboard' | 'cohort' | 'wilayah' | 'metodologi';
type RevenueRange = '6B' | '1T' | 'Semua';

interface RetentionDashboardProps {
  data: RetentionAnalysis;
  activeNav: NavSection;
  onSelectNav: (nav: NavSection) => void;
}

const MAUVE = '#B784A7';
const TEXT_PRIMARY = '#F5F0F4';
const TEXT_SECONDARY = '#9C929E';
const BORDER = '#3A323C';
const PANEL_BG = '#0B090C';

function fmtInt(n: number): string {
  return n.toLocaleString('id-ID');
}

function fmtPct(n: number, digits = 2): string {
  return `${n.toFixed(digits).replace('.', ',')}%`;
}

function fmtBRL(n: number): string {
  return `BRL ${n.toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * z);
  const poly =
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t) *
    Math.exp(-z * z);
  return x >= 0 ? poly : 2 - poly;
}

function twoProportionZTest(
  k1: number,
  n1: number,
  k2: number,
  n2: number
): { z: number; pValue: number } | null {
  if (n1 <= 0 || n2 <= 0) return null;
  const p1 = k1 / n1;
  const p2 = k2 / n2;
  const pooled = (k1 + k2) / (n1 + n2);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2));
  if (se === 0) return null;
  const z = (p1 - p2) / se;
  return { z, pValue: erfc(Math.abs(z) / Math.SQRT2) };
}

function cohortCellStyle(value: number | null, maxVal: number): {
  backgroundColor: string;
  color: string;
} {
  if (value === null) {
    return { backgroundColor: '#0E0A0F', color: TEXT_SECONDARY };
  }
  if (value === 0) {
    return { backgroundColor: '#161118', color: TEXT_SECONDARY };
  }
  const ratio = maxVal > 0 ? Math.min(1, value / maxVal) : 0;
  // Dark plum (#241A27) -> Mauve (#B784A7)
  const r = Math.round(36 + (183 - 36) * ratio);
  const g = Math.round(26 + (132 - 26) * ratio);
  const b = Math.round(39 + (167 - 39) * ratio);
  return {
    backgroundColor: `rgb(${r}, ${g}, ${b})`,
    color: ratio >= 0.62 ? '#0E0A0F' : TEXT_PRIMARY,
  };
}

export const NAV_ITEMS: { id: NavSection; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'cohort', label: 'Cohort', icon: Grid3X3 },
  { id: 'wilayah', label: 'Wilayah', icon: MapPin },
  { id: 'metodologi', label: 'Metodologi', icon: BookOpen },
];

export function RetentionDashboard({ data, activeNav }: RetentionDashboardProps) {
  const [range, setRange] = useState<RevenueRange>('Semua');

  const {
    cutoff_date: cutoffDate,
    max_order_date: maxOrderDate,
    repeat_summary: summary,
    sales_monthly: sales,
    cohort_pivot: cohortPivot,
    repeat_by_delivery: deliveryRaw,
    repeat_by_review: reviewRaw,
    repeat_by_state: stateRows,
  } = data;

  const overallRate = summary.repeat_rate_pct;

  // Filtered monthly revenue
  const filteredSales = useMemo(() => {
    if (range === '6B') return sales.slice(-6);
    if (range === '1T') return sales.slice(-12);
    return sales;
  }, [sales, range]);

  const filteredRevenueTotal = filteredSales.reduce((sum, r) => sum + r.revenue, 0);
  const peakRow = filteredSales.reduce(
    (best, r) => (r.revenue > best.revenue ? r : best),
    filteredSales[0]
  );

  // Delivery stats
  const deliveryOrder = ['Tepat waktu', 'Telat', 'Tidak diketahui'];
  const deliverySorted = [...deliveryRaw].sort(
    (a, b) => deliveryOrder.indexOf(a.delivery_status) - deliveryOrder.indexOf(b.delivery_status)
  );
  const onTime = deliveryRaw.find((d) => d.delivery_status === 'Tepat waktu');
  const late = deliveryRaw.find((d) => d.delivery_status === 'Telat');
  const deliveryTest =
    onTime && late
      ? twoProportionZTest(
          onTime.repeat_customers,
          onTime.customers,
          late.repeat_customers,
          late.customers
        )
      : null;

  // Review stats
  const reviewSorted = [...reviewRaw].sort((a, b) => a.review_score - b.review_score);
  const bestReview = reviewSorted.reduce(
    (best, row) => (row.repeat_rate_pct > best.repeat_rate_pct ? row : best),
    reviewSorted[0]
  );
  const highRatings = reviewSorted.filter((r) => r.review_score >= 4);
  const highRatingCustomers = highRatings.reduce((sum, r) => sum + r.customers, 0);
  const highRatingRepeats = highRatings.reduce((sum, r) => sum + r.repeat_customers, 0);
  const highRatingRate =
    highRatingCustomers > 0 ? (100 * highRatingRepeats) / highRatingCustomers : 0;
  const highRatingShare =
    summary.customers > 0 ? (100 * highRatingCustomers) / summary.customers : 0;
  const notRepeatPct = Math.max(0, 100 - overallRate);
  const deliveryDiffPp =
    onTime && late ? Math.abs(onTime.repeat_rate_pct - late.repeat_rate_pct) : 0;

  // Cohort >= 2017-01
  const cohortRows2017 = cohortPivot.rows.filter((r) => r.cohort >= '2017-01');
  const excludedCohorts = cohortPivot.rows.length - cohortRows2017.length;
  let cohortMax = 0;
  for (const row of cohortRows2017) {
    for (const val of row.values) {
      if (val !== null && val > cohortMax) cohortMax = val;
    }
  }

  // State chart
  const topState = stateRows[0];
  const largestState = stateRows.reduce(
    (best, row) => (row.customers > best.customers ? row : best),
    stateRows[0]
  );
  const stateChartData = stateRows.map((row) => ({
    ...row,
    labelText: `${fmtPct(row.repeat_rate_pct)}  (n=${fmtInt(row.customers)})`,
    isTop: topState ? row.customer_state === topState.customer_state : false,
  }));
  const stateMaxX = Math.max(
    overallRate * 1.4,
    ...stateChartData.map((r) => r.repeat_rate_pct * 1.42)
  );

  const firstMonth = sales[0]?.month ?? '';
  const lastMonth = sales[sales.length - 1]?.month ?? '';

  const headlineSubtitle =
    onTime && late && deliveryTest
      ? `Hanya ${fmtPct(overallRate)} (${fmtInt(summary.repeat_customers)} dari ${fmtInt(summary.customers)}) pelanggan membeli ulang dalam 180 hari; pengiriman tepat waktu ${fmtPct(onTime.repeat_rate_pct)} vs telat ${fmtPct(late.repeat_rate_pct)} (p=${deliveryTest.pValue.toFixed(2).replace('.', ',')}).`
      : `Hanya ${fmtPct(overallRate)} (${fmtInt(summary.repeat_customers)} dari ${fmtInt(summary.customers)}) pelanggan membeli ulang dalam 180 hari.`;

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-col gap-1.5">
        <h1 className="text-[28px] font-semibold tracking-tight text-[#F5F0F4] sm:text-[34px]">
          Retention <span className="text-[#B784A7]">pelanggan</span>
        </h1>
        <p className="text-sm leading-relaxed text-[#9C929E] sm:text-[15px]">
          {headlineSubtitle}
        </p>
      </header>

      {/* DASHBOARD VIEW */}
      {activeNav === 'dashboard' && (
        <div className="space-y-5">
          {/* Ringkasan untuk bisnis */}
          <section className="panel-obsidian p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#F5F0F4]">
                Ringkasan untuk bisnis
              </h2>
              <span className="rounded-full border border-[#3A323C] px-3 py-0.5 text-[11px] font-medium text-[#9C929E]">
                3 temuan utama
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <article className="flex flex-col gap-2.5 rounded-[14px] border border-[#3A323C]/80 bg-[#120E14] p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#B784A7]">
                  1. Pembelian ulang rendah
                </p>
                <p className="text-sm leading-relaxed text-[#9C929E]">
                  <strong className="font-semibold text-[#F5F0F4]">Temuan:</strong>{' '}
                  Repeat rate 180 hari hanya {fmtPct(overallRate)} ({fmtInt(summary.repeat_customers)} dari {fmtInt(summary.customers)} pelanggan).
                </p>
                <p className="text-sm leading-relaxed text-[#9C929E]">
                  <strong className="font-semibold text-[#F5F0F4]">Artinya bagi bisnis:</strong>{' '}
                  Sekitar {fmtPct(notRepeatPct)} pelanggan tidak kembali, sehingga pertumbuhan masih sangat bergantung pada mencari pelanggan baru.
                </p>
                <p className="text-sm leading-relaxed text-[#F5F0F4]">
                  <strong className="font-semibold text-[#B784A7]">Tindakan:</strong>{' '}
                  Dorong pembelian kedua dalam beberapa bulan pertama setelah transaksi awal.
                </p>
              </article>

              <article className="flex flex-col gap-2.5 rounded-[14px] border border-[#3A323C]/80 bg-[#120E14] p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#B784A7]">
                  2. Ketepatan kirim belum cukup
                </p>
                <p className="text-sm leading-relaxed text-[#9C929E]">
                  <strong className="font-semibold text-[#F5F0F4]">Temuan:</strong>{' '}
                  {onTime && late && deliveryTest
                    ? `Tepat waktu ${fmtPct(onTime.repeat_rate_pct)} (n=${fmtInt(onTime.customers)}) vs telat ${fmtPct(late.repeat_rate_pct)} (n=${fmtInt(late.customers)}), selisih ${deliveryDiffPp.toFixed(2).replace('.', ',')} pp (p=${deliveryTest.pValue.toFixed(2).replace('.', ',')}).`
                    : 'Selisih pengiriman tepat waktu dan telat kecil serta belum signifikan.'}
                </p>
                <p className="text-sm leading-relaxed text-[#9C929E]">
                  <strong className="font-semibold text-[#F5F0F4]">Artinya bagi bisnis:</strong>{' '}
                  Perbedaannya kecil dan belum signifikan. Memperbaiki pengiriman saja kemungkinan tidak cukup menaikkan pembelian ulang.
                </p>
                <p className="text-sm leading-relaxed text-[#F5F0F4]">
                  <strong className="font-semibold text-[#B784A7]">Tindakan:</strong>{' '}
                  Tetap pantau pengiriman, tetapi jangan jadikan satu-satunya strategi retention.
                </p>
              </article>

              <article className="flex flex-col gap-2.5 rounded-[14px] border border-[#3A323C]/80 bg-[#120E14] p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#B784A7]">
                  3. Puas belum berarti kembali
                </p>
                <p className="text-sm leading-relaxed text-[#9C929E]">
                  <strong className="font-semibold text-[#F5F0F4]">Temuan:</strong>{' '}
                  Pembeli rating 4–5 ({fmtInt(highRatingCustomers)} orang, {fmtPct(highRatingShare, 1)} sampel) punya repeat rate gabungan hanya {fmtPct(highRatingRate)} ({fmtInt(highRatingRepeats)} beli lagi).
                </p>
                <p className="text-sm leading-relaxed text-[#9C929E]">
                  <strong className="font-semibold text-[#F5F0F4]">Artinya bagi bisnis:</strong>{' '}
                  Pelanggan yang puas tetap jarang kembali berbelanja tanpa pemicu baru.
                </p>
                <p className="text-sm leading-relaxed text-[#F5F0F4]">
                  <strong className="font-semibold text-[#B784A7]">Tindakan:</strong>{' '}
                  Hubungi lagi pembeli rating 4–5 dengan penawaran yang relevan.
                </p>
              </article>
            </div>
          </section>

          {/* Baris 1: 3 kolom */}
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* (a) Repeat rate + pelanggan + beli lagi */}
            <div className="kpi-glow-panel flex flex-col justify-between p-5 lg:col-span-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-[#F5F0F4]">
                  Repeat rate (180 hari)
                </span>
                <span className="rounded-full border border-[#3A323C] bg-[#0B090C]/70 px-3 py-1 text-xs font-medium text-[#9C929E]">
                  180H
                </span>
              </div>

              <div className="my-6">
                <p className="text-5xl font-semibold tracking-tight text-[#F5F0F4]">
                  {fmtPct(overallRate)}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-[#9C929E]">
                  Order ulang pada hari berbeda setelah order pertama.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 border-t border-[#3A323C]/70 pt-4">
                <div>
                  <p className="text-xs text-[#9C929E]">Pelanggan (n)</p>
                  <p className="mt-0.5 text-lg font-semibold text-[#F5F0F4]">
                    {fmtInt(summary.customers)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#9C929E]">Beli lagi</p>
                  <p className="mt-0.5 text-lg font-semibold text-[#B784A7]">
                    {fmtInt(summary.repeat_customers)}
                  </p>
                </div>
              </div>
            </div>

            {/* (b) Pengiriman vs repeat rate sebagai daftar */}
            <div className="panel-obsidian flex flex-col p-5 lg:col-span-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-medium text-[#F5F0F4]">
                  Pengiriman vs repeat rate
                </h2>
                {deliveryTest && (
                  <span className="rounded-full border border-[#3A323C] px-2.5 py-0.5 text-[11px] font-medium text-[#9C929E]">
                    p={deliveryTest.pValue.toFixed(2).replace('.', ',')}
                  </span>
                )}
              </div>

              <div className="mt-4 flex-1 divide-y divide-[#3A323C]/60">
                {deliverySorted.map((row) => {
                  const delta = row.repeat_rate_pct - overallRate;
                  const deltaLabel = `${delta > 0 ? '+' : ''}${delta.toFixed(2).replace('.', ',')} pp vs rata-rata`;
                  const isOnTime = row.delivery_status === 'Tepat waktu';
                  const barWidth = Math.max(
                    4,
                    Math.min(100, (row.repeat_rate_pct / Math.max(overallRate * 1.4, 2.5)) * 100)
                  );
                  return (
                    <div key={row.delivery_status} className="py-3 first:pt-1 last:pb-1">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F5F0F4]">
                            {row.delivery_status}
                          </p>
                          <p className="text-xs text-[#9C929E]">
                            n={fmtInt(row.customers)} pelanggan · {fmtInt(row.repeat_customers)} beli lagi
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-semibold text-[#F5F0F4]">
                            {fmtPct(row.repeat_rate_pct)}
                          </p>
                          <p
                            className={`text-[11px] font-medium ${
                              isOnTime ? 'text-[#B784A7]' : 'text-[#9C929E]'
                            }`}
                          >
                            {deltaLabel}
                          </p>
                        </div>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#1C1620]">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${barWidth}%`,
                            backgroundColor: isOnTime ? MAUVE : '#564A5A',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <p className="mt-3 text-xs leading-relaxed text-[#9C929E]">
                <strong className="font-semibold text-[#F5F0F4]">Artinya:</strong>{' '}
                {deliveryTest && deliveryTest.pValue >= 0.05
                  ? `Selisih ${deliveryDiffPp.toFixed(2).replace('.', ',')} pp belum cukup kuat (p=${deliveryTest.pValue.toFixed(2).replace('.', ',')}), jadi memperbaiki pengiriman saja kemungkinan belum mendorong banyak pembelian ulang.`
                  : 'Pengiriman tepat waktu terlihat lebih tinggi, tetapi tetap perlu diuji sebelum dianggap sebagai penyebab utama.'}
              </p>
            </div>

            {/* (c) Rating 1-5 sebagai grid kartu kecil */}
            <div className="panel-obsidian flex flex-col p-5 lg:col-span-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-medium text-[#F5F0F4]">
                  Repeat rate per rating
                </h2>
                <span className="text-xs text-[#9C929E]">Skala 1–5</span>
              </div>

              <div className="mt-4 grid flex-1 grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-2">
                {reviewSorted.map((row) => {
                  const isBest =
                    bestReview && row.review_score === bestReview.review_score;
                  return (
                    <div
                      key={row.review_score}
                      className={`flex flex-col justify-between rounded-[14px] border p-3 ${
                        isBest
                          ? 'border-[#B784A7]/70 bg-[#B784A7]/12'
                          : 'border-[#3A323C]/80 bg-[#120E14]'
                      } ${row.review_score === 5 ? 'sm:col-span-2 lg:col-span-2' : ''}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-[#9C929E]">
                          Rating {row.review_score}
                        </span>
                        {isBest && (
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-[#B784A7]">
                            Tertinggi
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-lg font-semibold text-[#F5F0F4]">
                        {fmtPct(row.repeat_rate_pct)}
                      </p>
                      <p className="mt-1 text-[11px] text-[#9C929E]">
                        n={fmtInt(row.customers)}
                      </p>
                    </div>
                  );
                })}
              </div>

              <p className="mt-3 text-xs leading-relaxed text-[#9C929E]">
                <strong className="font-semibold text-[#F5F0F4]">Artinya:</strong>{' '}
                Meski rating 4–5 adalah kelompok terbesar (n={fmtInt(highRatingCustomers)}), repeat rate-nya hanya {fmtPct(highRatingRate)} sehingga kepuasan saja belum cukup membuat pelanggan kembali.
              </p>
            </div>
          </section>

          {/* Baris 2: Area chart revenue bulanan lebar penuh */}
          <section className="panel-obsidian p-5 sm:p-6">
            <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-[#F5F0F4]">
                  Revenue bulanan
                </h2>
                <p className="mt-0.5 text-xs text-[#9C929E]">
                  Total rentang ({range}): <span className="text-[#F5F0F4]">{fmtBRL(filteredRevenueTotal)}</span>
                  {peakRow
                    ? ` · Puncak ${peakRow.month} (${fmtBRL(peakRow.revenue)}, n=${fmtInt(peakRow.customers)})`
                    : ''}
                </p>
              </div>

              <div className="flex items-center gap-1.5" role="tablist" aria-label="Rentang waktu revenue">
                {(['6B', '1T', 'Semua'] as RevenueRange[]).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    role="tab"
                    aria-selected={range === opt}
                    onClick={() => setRange(opt)}
                    className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
                      range === opt ? 'filter-pill-active' : 'filter-pill-idle'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>

            <div className="h-[280px] w-full sm:h-[310px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={filteredSales}
                  margin={{ top: 12, right: 16, left: 6, bottom: 8 }}
                >
                  <defs>
                    <linearGradient id="mauveAreaFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#B784A7" stopOpacity={0.34} />
                      <stop offset="75%" stopColor="#B784A7" stopOpacity={0.07} />
                      <stop offset="100%" stopColor="#0B090C" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    stroke="#2B242D"
                    strokeDasharray="3 4"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 11.5, fill: TEXT_SECONDARY }}
                    tickLine={false}
                    axisLine={{ stroke: '#2B242D' }}
                    minTickGap={22}
                  />
                  <YAxis
                    domain={[0, 'auto']}
                    width={54}
                    tick={{ fontSize: 11.5, fill: TEXT_SECONDARY }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(val: number) =>
                      val >= 1_000_000
                        ? `${(val / 1_000_000).toFixed(1).replace('.', ',')}jt`
                        : val >= 1000
                          ? `${Math.round(val / 1000)}k`
                          : String(val)
                    }
                  />
                  <Tooltip
                    cursor={{ stroke: MAUVE, strokeWidth: 1, strokeDasharray: '4 4' }}
                    contentStyle={{
                      backgroundColor: '#161118',
                      borderColor: BORDER,
                      borderRadius: '14px',
                      color: TEXT_PRIMARY,
                      fontSize: '12px',
                      padding: '10px 14px',
                    }}
                    labelStyle={{ color: TEXT_SECONDARY, marginBottom: '4px' }}
                    formatter={(value) => [fmtBRL(Number(value)), 'Revenue']}
                    labelFormatter={(label, payload) => {
                      const row = payload?.[0]?.payload as
                        | { orders: number; customers: number }
                        | undefined;
                      if (!row) return String(label);
                      return `${label} · n=${fmtInt(row.customers)} pelanggan · ${fmtInt(row.orders)} order`;
                    }}
                  />
                  <Area
                    type="linear"
                    dataKey="revenue"
                    stroke={MAUVE}
                    strokeWidth={2.5}
                    fill="url(#mauveAreaFill)"
                    dot={false}
                    activeDot={{
                      r: 6,
                      fill: '#F5D8EB',
                      stroke: MAUVE,
                      strokeWidth: 3,
                    }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            <p className="mt-3 border-t border-[#3A323C]/60 pt-3 text-xs leading-relaxed text-[#9C929E]">
              <strong className="font-semibold text-[#F5F0F4]">Artinya:</strong>{' '}
              Penjualan terlihat tinggi pada periode ramai seperti {peakRow ? peakRow.month : lastMonth} ({peakRow ? fmtBRL(peakRow.revenue) : ''}), tetapi repeat rate hanya {fmtPct(overallRate)} sehingga bisnis masih sangat bergantung pada pembeli baru.
            </p>
          </section>

          {/* Rencana uji: A/B test voucher order kedua */}
          <section className="panel-obsidian p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#F5F0F4]">
                  Rencana uji
                </h2>
                <p className="mt-0.5 text-xs text-[#9C929E]">
                  A/B test voucher untuk mendorong order kedua.
                </p>
              </div>
              <span className="rounded-full border border-[#B784A7]/60 bg-[#B784A7]/12 px-3 py-1 text-[11px] font-semibold text-[#B784A7]">
                Usulan · Belum diuji
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <div className="rounded-[14px] border border-[#3A323C]/80 bg-[#120E14] p-4">
                <p className="text-xs font-medium text-[#9C929E]">Pembagian kelompok</p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#F5F0F4]">
                  Pelanggan order pertama dibagi secara acak menjadi dua kelompok yang seimbang.
                </p>
              </div>

              <div className="rounded-[14px] border border-[#3A323C]/80 bg-[#120E14] p-4">
                <p className="text-xs font-medium text-[#9C929E]">Kelompok A (kontrol)</p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#F5F0F4]">
                  Tidak diberi voucher setelah pembelian pertama.
                </p>
              </div>

              <div className="rounded-[14px] border border-[#B784A7]/60 bg-[#B784A7]/10 p-4">
                <p className="text-xs font-medium text-[#B784A7]">Kelompok B (uji)</p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#F5F0F4]">
                  Diberi voucher untuk order kedua dengan batas waktu tertentu.
                </p>
              </div>

              <div className="rounded-[14px] border border-[#3A323C]/80 bg-[#120E14] p-4">
                <p className="text-xs font-medium text-[#9C929E]">Metrik yang dipantau</p>
                <p className="mt-1.5 text-sm leading-relaxed text-[#F5F0F4]">
                  Metrik utama: pembelian ulang. Pantau juga biaya voucher dan margin agar promo tetap sehat.
                </p>
              </div>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-[#9C929E]">
              Catatan: rancangan ini adalah <strong className="font-semibold text-[#F5F0F4]">usulan eksperimen dan belum diuji</strong>. Tidak ada klaim sebab-akibat atau perkiraan kenaikan revenue sebelum uji selesai dijalankan.
            </p>
          </section>
        </div>
      )}

      {/* COHORT VIEW */}
      {activeNav === 'cohort' && (
        <section className="panel-obsidian p-5 sm:p-6">
          <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold text-[#F5F0F4]">
                Heatmap retention cohort (mulai 2017-01)
              </h2>
              <p className="mt-1 text-sm text-[#9C929E]">
                Bulan 1–6 setelah order pertama. Angka 0,00% berarti bulan sudah lewat tanpa pembeli ulang; sel kosong belum terjadi.
                {excludedCohorts > 0
                  ? ` ${excludedCohorts} cohort awal 2016 disembunyikan karena ukuran sampel sangat kecil.`
                  : ''}
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs text-[#9C929E]">
              <span>0,00%</span>
              <span
                className="inline-block h-2.5 w-20 rounded-full border border-[#3A323C]"
                style={{
                  background: 'linear-gradient(90deg, #161118 0%, #5F4158 50%, #B784A7 100%)',
                }}
              />
              <span>{fmtPct(cohortMax)}</span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-separate border-spacing-1 text-xs">
              <thead>
                <tr className="text-[#9C929E]">
                  <th className="px-2.5 py-2 text-left font-medium">Cohort</th>
                  <th className="px-2.5 py-2 text-right font-medium">n</th>
                  {cohortPivot.columns.map((col) => (
                    <th key={col} className="px-2.5 py-2 text-center font-medium">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {cohortRows2017.map((row) => (
                  <tr key={row.cohort}>
                    <td className="whitespace-nowrap px-2.5 py-1.5 font-medium text-[#F5F0F4]">
                      {row.cohort}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-1.5 text-right tabular-nums text-[#9C929E]">
                      {fmtInt(row.size)}
                    </td>
                    {row.values.map((val, idx) => {
                      const style = cohortCellStyle(val, cohortMax);
                      return (
                        <td
                          key={`${row.cohort}-${idx}`}
                          title={
                            val === null
                              ? `${row.cohort} · Bulan ${idx + 1}: belum terjadi`
                              : `${row.cohort} · Bulan ${idx + 1}: ${fmtPct(val)} (n=${fmtInt(row.size)})`
                          }
                          style={style}
                          className={`rounded-md px-2 py-2 text-center tabular-nums ${
                            val === null ? 'border border-[#261F28]' : 'font-medium'
                          }`}
                        >
                          {val === null ? '' : `${val.toFixed(2).replace('.', ',')}%`}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-4 border-t border-[#3A323C]/60 pt-3 text-xs leading-relaxed text-[#9C929E]">
            <strong className="font-semibold text-[#F5F0F4]">Artinya:</strong>{' '}
            Di semua kelompok sejak 2017-01, kurang dari {cohortMax < 1 ? '1%' : fmtPct(cohortMax)} pelanggan kembali pada bulan 1–6, jadi peluang pembelian ulang menurun cepat bila tidak segera ditindaklanjuti.
          </p>
        </section>
      )}

      {/* WILAYAH VIEW */}
      {activeNav === 'wilayah' && (
        <section className="panel-obsidian p-5 sm:p-6">
          <div className="mb-5">
            <h2 className="text-lg font-semibold text-[#F5F0F4]">
              Repeat rate per wilayah (state)
            </h2>
            <p className="mt-1 text-sm text-[#9C929E]">
              Menampilkan {stateRows.length} state dengan minimal 500 pelanggan order pertama, diurutkan menurun.
              {topState && largestState
                ? ` Tertinggi di ${topState.customer_state} (${fmtPct(topState.repeat_rate_pct)}, n=${fmtInt(topState.customers)}), sementara basis terbesar berada di ${largestState.customer_state} (n=${fmtInt(largestState.customers)}).`
                : ''}
            </p>
          </div>

          <div className="h-[460px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={stateChartData}
                layout="vertical"
                margin={{ top: 10, right: 120, left: 6, bottom: 12 }}
              >
                <CartesianGrid stroke="#2B242D" strokeDasharray="3 4" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, Number(stateMaxX.toFixed(2))]}
                  tick={{ fontSize: 11.5, fill: TEXT_SECONDARY }}
                  tickLine={false}
                  axisLine={{ stroke: '#2B242D' }}
                  tickFormatter={(v: number) => `${v.toFixed(1).replace('.', ',')}%`}
                />
                <YAxis
                  type="category"
                  dataKey="customer_state"
                  width={42}
                  tick={{ fontSize: 12.5, fill: TEXT_PRIMARY, fontWeight: 500 }}
                  tickLine={false}
                  axisLine={false}
                />
                <ReferenceLine
                  x={overallRate}
                  stroke={TEXT_SECONDARY}
                  strokeDasharray="4 4"
                  label={{
                    value: `Rata-rata ${fmtPct(overallRate)}`,
                    position: 'top',
                    fill: TEXT_SECONDARY,
                    fontSize: 11,
                  }}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(183, 132, 167, 0.08)' }}
                  contentStyle={{
                    backgroundColor: '#161118',
                    borderColor: BORDER,
                    borderRadius: '14px',
                    color: TEXT_PRIMARY,
                    fontSize: '12px',
                  }}
                  formatter={(_val, _name, item) => {
                    const row = item.payload as {
                      repeat_rate_pct: number;
                      customers: number;
                      repeat_customers: number;
                    };
                    return [
                      `${fmtPct(row.repeat_rate_pct)} (${fmtInt(row.repeat_customers)} / n=${fmtInt(row.customers)})`,
                      'Repeat rate',
                    ];
                  }}
                />
                <Bar dataKey="repeat_rate_pct" radius={[0, 8, 8, 0]} barSize={22}>
                  {stateChartData.map((row) => (
                    <Cell
                      key={row.customer_state}
                      fill={row.isTop ? MAUVE : '#5C4B60'}
                    />
                  ))}
                  <LabelList
                    dataKey="labelText"
                    position="right"
                    fill={TEXT_PRIMARY}
                    fontSize={11.5}
                    fontWeight={500}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <p className="mt-4 border-t border-[#3A323C]/60 pt-3 text-xs leading-relaxed text-[#9C929E]">
            <strong className="font-semibold text-[#F5F0F4]">Artinya:</strong>{' '}
            {topState && largestState
              ? `Uji promo lebih tepat dimulai di ${largestState.customer_state} karena jumlah pelanggannya paling besar (n=${fmtInt(largestState.customers)}), bukan hanya mengejar ${topState.customer_state} (n=${fmtInt(topState.customers)}).`
              : 'Prioritaskan uji retensi di wilayah dengan jumlah pelanggan paling besar agar hasil uji lebih stabil.'}
          </p>
        </section>
      )}

      {/* METODOLOGI VIEW */}
      {activeNav === 'metodologi' && (
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <article className="panel-obsidian p-5 sm:p-6">
            <h2 className="text-base font-semibold text-[#F5F0F4]">
              Definisi & batasan analisis
            </h2>
            <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-[#9C929E]">
              <li>
                Hanya order berstatus <code className="text-[#F5F0F4]">delivered</code> yang dianalisis dengan identitas pelanggan <code className="text-[#F5F0F4]">customer_unique_id</code>.
              </li>
              <li>
                Repeat dihitung bila terdapat pembelian berikutnya pada hari yang berbeda dalam 180 hari setelah order pertama.
              </li>
              <li>
                Pelanggan dengan order pertama setelah <span className="text-[#F5F0F4]">{cutoffDate}</span> dikeluarkan agar semua sampel memiliki jendela observasi penuh (order terakhir: {maxOrderDate}).
              </li>
              <li>
                Seluruh perbedaan antar kelompok menunjukkan korelasi, belum membuktikan hubungan sebab-akibat.
              </li>
            </ul>
          </article>

          <article className="panel-obsidian p-5 sm:p-6">
            <h2 className="text-base font-semibold text-[#F5F0F4]">
              Uji statistik & sumber data
            </h2>
            <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-[#9C929E]">
              <li>
                Selisih pengiriman tepat waktu vs telat diuji memakai uji z dua proporsi dua arah (α=0,05) menggunakan jumlah pelanggan aktual
                {deliveryTest ? ` (p=${deliveryTest.pValue.toFixed(2).replace('.', ',')}).` : '.'}
              </li>
              <li>
                Halaman Wilayah hanya menampilkan state dengan n ≥ 500 pelanggan order pertama agar persentase lebih stabil.
              </li>
              <li>
                Sumber data: dataset publik <span className="text-[#F5F0F4]">Olist Brazilian E-Commerce</span> (4 tabel CSV: customers, orders, order_items, order_reviews; mata uang BRL; periode {firstMonth}–{lastMonth}).
              </li>
            </ul>
          </article>

          <article className="panel-obsidian p-5 sm:p-6 md:col-span-2">
            <h2 className="text-base font-semibold text-[#F5F0F4]">
              Implikasi bisnis yang dapat diuji
            </h2>
            <p className="mt-2.5 text-sm leading-relaxed text-[#9C929E]">
              Dengan repeat rate dasar 180 hari sebesar <span className="text-[#F5F0F4]">{fmtPct(overallRate)}</span> ({fmtInt(summary.repeat_customers)} dari {fmtInt(summary.customers)} pelanggan), ruang peningkatan terbesar berada pada kampanye aktivasi ulang bulan ke-1 hingga ke-3. Pengujian eksperimental (A/B test) sebaiknya diprioritaskan di state bervolume tinggi seperti{' '}
              <span className="text-[#F5F0F4]">
                {largestState ? `${largestState.customer_state} (n=${fmtInt(largestState.customers)})` : 'SP'}
              </span>{' '}
              agar hasil pengujian cukup kuat secara statistik.
            </p>
          </article>
        </section>
      )}
    </div>
  );
}
