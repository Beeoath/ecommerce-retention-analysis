import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse';

export const WINDOW_DAYS = 180;

export type DatasetKey = 'customers' | 'orders' | 'order_items' | 'order_reviews';

export const REQUIRED_FILES: Record<DatasetKey, string> = {
  customers: 'olist_customers_dataset.csv',
  orders: 'olist_orders_dataset.csv',
  order_items: 'olist_order_items_dataset.csv',
  order_reviews: 'olist_order_reviews_dataset.csv',
};

export interface FileStatus {
  table: DatasetKey;
  filename: string;
  exists: boolean;
  source: 'disk' | 'upload' | null;
  sizeBytes: number | null;
  rowCount: number | null;
}

export interface RepeatSummary {
  customers: number;
  repeat_customers: number;
  repeat_rate_pct: number;
}

export interface SalesMonthlyRow {
  month: string;
  orders: number;
  customers: number;
  revenue: number;
}

export interface CohortRow {
  cohort: string;
  month_number: number;
  customers: number;
  retention_pct: number;
}

export interface CohortPivotRow {
  cohort: string;
  size: number;
  values: (number | null)[]; // Months 1..6
}

export interface DeliveryRow {
  delivery_status: string;
  customers: number;
  repeat_customers: number;
  repeat_rate_pct: number;
}

export interface ReviewRow {
  review_score: number;
  customers: number;
  repeat_customers: number;
  repeat_rate_pct: number;
}

export interface StateRow {
  customer_state: string;
  customers: number;
  repeat_customers: number;
  repeat_rate_pct: number;
}

export interface RetentionAnalysis {
  cutoff_date: string;
  max_order_date: string;
  repeat_summary: RepeatSummary;
  sales_monthly: SalesMonthlyRow[];
  cohort: CohortRow[];
  cohort_pivot: {
    columns: string[];
    rows: CohortPivotRow[];
    max_value: number | null;
  };
  repeat_by_delivery: DeliveryRow[];
  repeat_by_review: ReviewRow[];
  repeat_by_state: StateRow[];
}

export interface DashboardPayload {
  ready: boolean;
  error: string | null;
  missingFiles: string[];
  files: FileStatus[];
  data: RetentionAnalysis | null;
}

const DATA_ROOT = process.cwd();
const UPLOAD_DIR = path.join(DATA_ROOT, 'output', 'uploads');

function ensureUploadDir(): void {
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function toDateOnly(value: string | undefined): string {
  if (!value) return '';
  const trimmed = value.trim();
  return trimmed.length >= 10 ? trimmed.slice(0, 10) : '';
}

function parseDateUTC(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function addDaysISO(isoDate: string, days: number): string {
  const dt = new Date(parseDateUTC(isoDate) + days * 86400000);
  return dt.toISOString().slice(0, 10);
}

function monthIndex(ym: string): number {
  const [y, m] = ym.split('-').map(Number);
  return y * 12 + (m - 1);
}

function sqliteRoundInt(value: number): number {
  // Match SQLite ROUND(x) half-away-from-zero behavior for positive ratings
  return Math.floor(value + 0.5);
}

const ASSET_FALLBACK_FILES: Partial<Record<DatasetKey, string>> = {
  orders: 'public/assets/aistudio/olist_orders_dataset_8df58ef3.csv',
  order_items: 'public/assets/aistudio/olist_order_items_dataset_0bc4d068.csv',
  order_reviews: 'public/assets/aistudio/olist_order_reviews_dataset_012b61c7.csv',
};

export function resolveFilePath(table: DatasetKey): {
  filePath: string | null;
  source: 'disk' | 'upload' | null;
} {
  const filename = REQUIRED_FILES[table];
  const uploadedPath = path.join(UPLOAD_DIR, filename);
  if (fs.existsSync(uploadedPath)) {
    return { filePath: uploadedPath, source: 'upload' };
  }
  const rootPath = path.join(DATA_ROOT, filename);
  if (fs.existsSync(rootPath)) {
    return { filePath: rootPath, source: 'disk' };
  }
  const assetRelPath = ASSET_FALLBACK_FILES[table];
  if (assetRelPath) {
    const assetPath = path.join(DATA_ROOT, assetRelPath);
    if (fs.existsSync(assetPath)) {
      return { filePath: assetPath, source: 'disk' };
    }
  }
  return { filePath: null, source: null };
}

export function saveUploadedFile(table: DatasetKey, buffer: Buffer): string {
  ensureUploadDir();
  const filename = REQUIRED_FILES[table];
  const targetPath = path.join(UPLOAD_DIR, filename);
  fs.writeFileSync(targetPath, buffer);
  return targetPath;
}

export function clearUploadedFiles(): void {
  if (fs.existsSync(UPLOAD_DIR)) {
    fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
  }
}

export async function countCsvRows(filePath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    let count = 0;
    const stream = fs.createReadStream(filePath);
    const parser = parse({
      bom: true,
      skip_empty_lines: true,
      relax_column_count: true,
    });
    let firstRow = true;
    parser.on('data', () => {
      if (firstRow) {
        firstRow = false;
        return;
      }
      count += 1;
    });
    parser.on('end', () => resolve(count));
    parser.on('error', reject);
    stream.on('error', reject);
    stream.pipe(parser);
  });
}

async function readCsv(
  filePath: string,
  onRow: (row: Record<string, string>) => void
): Promise<number> {
  return new Promise((resolve, reject) => {
    let count = 0;
    const stream = fs.createReadStream(filePath);
    const parser = parse({
      columns: true,
      bom: true,
      skip_empty_lines: true,
      trim: false,
      relax_column_count: true,
    });
    parser.on('data', (row: Record<string, string>) => {
      count += 1;
      onRow(row);
    });
    parser.on('end', () => resolve(count));
    parser.on('error', reject);
    stream.on('error', reject);
    stream.pipe(parser);
  });
}

interface FactOrder {
  customerUniqueId: string;
  customerState: string;
  orderId: string;
  purchaseTimestamp: string;
  orderDate: string;
  revenue: number;
  freight: number;
  score: number | null;
  deliveryStatus: string;
  orderNumber: number;
}

export interface PipelineCache {
  signature: string;
  files: FileStatus[];
  analysis: RetentionAnalysis | null;
}

let cache: PipelineCache | null = null;
const rowCountCache = new Map<string, number>();

export function invalidateCache(): void {
  cache = null;
}

function getFileSignature(resolved: { table: DatasetKey; filePath: string | null }[]): string {
  return resolved
    .map(({ table, filePath }) => {
      if (!filePath || !fs.existsSync(filePath)) return `${table}:missing`;
      const stat = fs.statSync(filePath);
      return `${table}:${filePath}:${stat.size}:${stat.mtimeMs}`;
    })
    .join('|');
}

async function getCachedRowCount(filePath: string, size: number, mtimeMs: number): Promise<number> {
  const key = `${filePath}:${size}:${mtimeMs}`;
  const existing = rowCountCache.get(key);
  if (existing !== undefined) return existing;
  const counted = await countCsvRows(filePath);
  rowCountCache.set(key, counted);
  return counted;
}

export async function getDashboardPayload(): Promise<DashboardPayload> {
  const tables = Object.keys(REQUIRED_FILES) as DatasetKey[];
  const resolved = tables.map((table) => ({
    table,
    filename: REQUIRED_FILES[table],
    ...resolveFilePath(table),
  }));

  const signature = getFileSignature(resolved);
  const missingFiles = resolved.filter((item) => !item.filePath).map((item) => item.filename);

  if (cache && cache.signature === signature) {
    if (missingFiles.length > 0) {
      return {
        ready: false,
        error: `Upload dulu file ini: ${missingFiles.join(', ')}`,
        missingFiles,
        files: cache.files,
        data: null,
      };
    }
    return {
      ready: true,
      error: null,
      missingFiles: [],
      files: cache.files,
      data: cache.analysis,
    };
  }

  const files: FileStatus[] = [];
  for (const item of resolved) {
    if (item.filePath && fs.existsSync(item.filePath)) {
      const stat = fs.statSync(item.filePath);
      const rowCount = await getCachedRowCount(item.filePath, stat.size, stat.mtimeMs);
      files.push({
        table: item.table,
        filename: item.filename,
        exists: true,
        source: item.source,
        sizeBytes: stat.size,
        rowCount,
      });
    } else {
      files.push({
        table: item.table,
        filename: item.filename,
        exists: false,
        source: null,
        sizeBytes: null,
        rowCount: null,
      });
    }
  }

  if (missingFiles.length > 0) {
    cache = { signature, files, analysis: null };
    return {
      ready: false,
      error: `Upload dulu file ini: ${missingFiles.join(', ')}`,
      missingFiles,
      files,
      data: null,
    };
  }

  const pathMap = Object.fromEntries(
    resolved.map((item) => [item.table, item.filePath as string])
  ) as Record<DatasetKey, string>;

  const analysis = await runAnalysis(pathMap);
  cache = { signature, files, analysis };

  return {
    ready: true,
    error: null,
    missingFiles: [],
    files,
    data: analysis,
  };
}

async function runAnalysis(paths: Record<DatasetKey, string>): Promise<RetentionAnalysis> {
  // 1. customers lookup: customer_id -> { uniqueId, state }
  const customers = new Map<string, { uniqueId: string; state: string }>();
  await readCsv(paths.customers, (row) => {
    const id = row.customer_id?.trim();
    const uniqueId = row.customer_unique_id?.trim();
    const state = row.customer_state?.trim() ?? '';
    if (id && uniqueId) {
      customers.set(id, { uniqueId, state });
    }
  });

  // 2. order_items aggregate: order_id -> { revenue, freight }
  const itemsByOrder = new Map<string, { revenue: number; freight: number }>();
  await readCsv(paths.order_items, (row) => {
    const orderId = row.order_id?.trim();
    if (!orderId) return;
    const price = Number(row.price);
    const freight = Number(row.freight_value);
    const existing = itemsByOrder.get(orderId) ?? { revenue: 0, freight: 0 };
    if (Number.isFinite(price)) existing.revenue += price;
    if (Number.isFinite(freight)) existing.freight += freight;
    itemsByOrder.set(orderId, existing);
  });

  // 3. order_reviews aggregate: order_id -> avg(review_score)
  const reviewsByOrder = new Map<string, { sum: number; count: number }>();
  await readCsv(paths.order_reviews, (row) => {
    const orderId = row.order_id?.trim();
    if (!orderId) return;
    const score = Number(row.review_score);
    if (!Number.isFinite(score)) return;
    const existing = reviewsByOrder.get(orderId) ?? { sum: 0, count: 0 };
    existing.sum += score;
    existing.count += 1;
    reviewsByOrder.set(orderId, existing);
  });

  // 4. fact_orders (delivered orders joined with customers, items, reviews)
  const factOrders: FactOrder[] = [];
  let maxOrderDate = '';

  await readCsv(paths.orders, (row) => {
    if (row.order_status?.trim() !== 'delivered') return;
    const customerId = row.customer_id?.trim();
    const orderId = row.order_id?.trim();
    if (!customerId || !orderId) return;
    const customer = customers.get(customerId);
    if (!customer) return;

    const purchaseTimestamp = row.order_purchase_timestamp?.trim() ?? '';
    const orderDate = toDateOnly(purchaseTimestamp);
    if (!orderDate) return;

    const deliveredDate = toDateOnly(row.order_delivered_customer_date);
    const estimatedDate = toDateOnly(row.order_estimated_delivery_date);
    let deliveryStatus = 'Tidak diketahui';
    if (deliveredDate) {
      deliveryStatus =
        estimatedDate && deliveredDate > estimatedDate ? 'Telat' : 'Tepat waktu';
    }

    const item = itemsByOrder.get(orderId);
    const rev = reviewsByOrder.get(orderId);
    const score = rev && rev.count > 0 ? rev.sum / rev.count : null;

    if (!maxOrderDate || orderDate > maxOrderDate) {
      maxOrderDate = orderDate;
    }

    factOrders.push({
      customerUniqueId: customer.uniqueId,
      customerState: customer.state,
      orderId,
      purchaseTimestamp,
      orderDate,
      revenue: item ? item.revenue : 0,
      freight: item ? item.freight : 0,
      score,
      deliveryStatus,
      orderNumber: 0,
    });
  });

  // Assign ROW_NUMBER() OVER (PARTITION BY customer_unique_id ORDER BY order_purchase_timestamp, order_id)
  const ordersByCustomer = new Map<string, FactOrder[]>();
  for (const order of factOrders) {
    let list = ordersByCustomer.get(order.customerUniqueId);
    if (!list) {
      list = [];
      ordersByCustomer.set(order.customerUniqueId, list);
    }
    list.push(order);
  }

  for (const list of ordersByCustomer.values()) {
    list.sort((a, b) => {
      if (a.purchaseTimestamp < b.purchaseTimestamp) return -1;
      if (a.purchaseTimestamp > b.purchaseTimestamp) return 1;
      if (a.orderId < b.orderId) return -1;
      if (a.orderId > b.orderId) return 1;
      return 0;
    });
    for (let i = 0; i < list.length; i += 1) {
      list[i].orderNumber = i + 1;
    }
  }

  // Cutoff date = MAX(order_date) - 180 days
  const cutoffDate = maxOrderDate ? addDaysISO(maxOrderDate, -WINDOW_DAYS) : '';

  // first_orders + repeated flag
  let totalFirstCustomers = 0;
  let totalRepeatCustomers = 0;
  const deliveryStats = new Map<string, { customers: number; repeated: number }>();
  const reviewStats = new Map<number, { customers: number; repeated: number }>();
  const stateStats = new Map<string, { customers: number; repeated: number }>();

  for (const list of ordersByCustomer.values()) {
    const first = list[0];
    if (!first || first.orderDate > cutoffDate) continue;

    const windowEnd = addDaysISO(first.orderDate, WINDOW_DAYS);
    let repeated = false;
    for (let i = 1; i < list.length; i += 1) {
      const candidate = list[i].orderDate;
      if (candidate > first.orderDate && candidate <= windowEnd) {
        repeated = true;
        break;
      }
    }

    totalFirstCustomers += 1;
    if (repeated) totalRepeatCustomers += 1;

    const dStat = deliveryStats.get(first.deliveryStatus) ?? { customers: 0, repeated: 0 };
    dStat.customers += 1;
    if (repeated) dStat.repeated += 1;
    deliveryStats.set(first.deliveryStatus, dStat);

    if (first.score !== null) {
      const roundedScore = sqliteRoundInt(first.score);
      const rStat = reviewStats.get(roundedScore) ?? { customers: 0, repeated: 0 };
      rStat.customers += 1;
      if (repeated) rStat.repeated += 1;
      reviewStats.set(roundedScore, rStat);
    }

    const sStat = stateStats.get(first.customerState) ?? { customers: 0, repeated: 0 };
    sStat.customers += 1;
    if (repeated) sStat.repeated += 1;
    stateStats.set(first.customerState, sStat);
  }

  // sales_monthly
  const monthlyMap = new Map<string, { orders: number; customers: Set<string>; revenue: number }>();
  for (const order of factOrders) {
    const month = order.orderDate.slice(0, 7);
    let bucket = monthlyMap.get(month);
    if (!bucket) {
      bucket = { orders: 0, customers: new Set<string>(), revenue: 0 };
      monthlyMap.set(month, bucket);
    }
    bucket.orders += 1;
    bucket.customers.add(order.customerUniqueId);
    bucket.revenue += order.revenue;
  }

  const salesMonthly: SalesMonthlyRow[] = Array.from(monthlyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, bucket]) => ({
      month,
      orders: bucket.orders,
      customers: bucket.customers.size,
      revenue: round2(bucket.revenue),
    }));

  // cohort
  const cohortCounts = new Map<string, Map<number, number>>();
  for (const list of ordersByCustomer.values()) {
    const first = list[0];
    if (!first) continue;
    const cohort = first.orderDate.slice(0, 7);
    const firstMonthIdx = monthIndex(cohort);

    const seenMonths = new Set<number>();
    for (const order of list) {
      const oMonthIdx = monthIndex(order.orderDate.slice(0, 7));
      const monthNumber = oMonthIdx - firstMonthIdx;
      if (!seenMonths.has(monthNumber)) {
        seenMonths.add(monthNumber);
        let monthMap = cohortCounts.get(cohort);
        if (!monthMap) {
          monthMap = new Map<number, number>();
          cohortCounts.set(cohort, monthMap);
        }
        monthMap.set(monthNumber, (monthMap.get(monthNumber) ?? 0) + 1);
      }
    }
  }

  const sortedCohorts = Array.from(cohortCounts.keys()).sort((a, b) => a.localeCompare(b));
  const cohortRows: CohortRow[] = [];
  const pivotLookup = new Map<string, Map<number, number>>();

  for (const cohort of sortedCohorts) {
    const monthMap = cohortCounts.get(cohort) as Map<number, number>;
    let maxCust = 0;
    for (const cnt of monthMap.values()) {
      if (cnt > maxCust) maxCust = cnt;
    }
    const sortedMonths = Array.from(monthMap.keys()).sort((a, b) => a - b);
    const pMap = new Map<number, number>();
    for (const m of sortedMonths) {
      const count = monthMap.get(m) as number;
      const pct = maxCust > 0 ? round2((100 * count) / maxCust) : 0;
      cohortRows.push({
        cohort,
        month_number: m,
        customers: count,
        retention_pct: pct,
      });
      pMap.set(m, pct);
    }
    pivotLookup.set(cohort, pMap);
  }

  // cohort_pivot (Bulan 1..6) matching app.py
  const lastMonthStr = salesMonthly.length > 0 ? salesMonthly[salesMonthly.length - 1].month : '';
  const lastMonthIdx = lastMonthStr ? monthIndex(lastMonthStr) : -1;
  let globalMax: number | null = null;

  const pivotRows: CohortPivotRow[] = sortedCohorts.map((cohort) => {
    const cIdx = monthIndex(cohort);
    const pMap = pivotLookup.get(cohort);
    const monthMap = cohortCounts.get(cohort) as Map<number, number>;
    let cohortSize = 0;
    for (const cnt of monthMap.values()) {
      if (cnt > cohortSize) cohortSize = cnt;
    }
    const values: (number | null)[] = [];
    for (let m = 1; m <= 6; m += 1) {
      const raw = pMap?.get(m);
      if (raw !== undefined) {
        values.push(raw);
        if (globalMax === null || raw > globalMax) globalMax = raw;
      } else if (lastMonthIdx >= 0 && cIdx + m <= lastMonthIdx) {
        values.push(0);
        if (globalMax === null || 0 > globalMax) globalMax = 0;
      } else {
        values.push(null);
      }
    }
    return { cohort, size: cohortSize, values };
  });

  const repeatSummary: RepeatSummary = {
    customers: totalFirstCustomers,
    repeat_customers: totalRepeatCustomers,
    repeat_rate_pct:
      totalFirstCustomers > 0
        ? round2((100 * totalRepeatCustomers) / totalFirstCustomers)
        : 0,
  };

  const repeatByDelivery: DeliveryRow[] = Array.from(deliveryStats.entries()).map(
    ([delivery_status, stat]) => ({
      delivery_status,
      customers: stat.customers,
      repeat_customers: stat.repeated,
      repeat_rate_pct: stat.customers > 0 ? round2((100 * stat.repeated) / stat.customers) : 0,
    })
  );

  const repeatByReview: ReviewRow[] = Array.from(reviewStats.entries())
    .sort(([a], [b]) => a - b)
    .map(([review_score, stat]) => ({
      review_score,
      customers: stat.customers,
      repeat_customers: stat.repeated,
      repeat_rate_pct: stat.customers > 0 ? round2((100 * stat.repeated) / stat.customers) : 0,
    }));

  const repeatByState: StateRow[] = Array.from(stateStats.entries())
    .filter(([, stat]) => stat.customers >= 500)
    .map(([customer_state, stat]) => ({
      customer_state,
      customers: stat.customers,
      repeat_customers: stat.repeated,
      repeat_rate_pct: stat.customers > 0 ? round2((100 * stat.repeated) / stat.customers) : 0,
    }))
    .sort((a, b) => b.repeat_rate_pct - a.repeat_rate_pct);

  return {
    cutoff_date: cutoffDate,
    max_order_date: maxOrderDate,
    repeat_summary: repeatSummary,
    sales_monthly: salesMonthly,
    cohort: cohortRows,
    cohort_pivot: {
      columns: ['Bulan 1', 'Bulan 2', 'Bulan 3', 'Bulan 4', 'Bulan 5', 'Bulan 6'],
      rows: pivotRows,
      max_value: globalMax,
    },
    repeat_by_delivery: repeatByDelivery,
    repeat_by_review: repeatByReview,
    repeat_by_state: repeatByState,
  };
}
