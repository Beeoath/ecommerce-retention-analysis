export type DatasetKey = 'customers' | 'orders' | 'order_items' | 'order_reviews';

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

export interface CohortPivotRow {
  cohort: string;
  size: number;
  values: (number | null)[];
}

export interface RetentionAnalysis {
  cutoff_date: string;
  max_order_date: string;
  repeat_summary: RepeatSummary;
  sales_monthly: SalesMonthlyRow[];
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
