export type UserRole = 'admin_master' | 'admin' | 'franqueado';

export type AuthMethod = 'google' | 'password';

export type StoreType = 'matriz' | 'filial' | 'franquia';

export interface AuthUser {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
  authMethod: AuthMethod;
  assignedStoreIds: string[];
  workspaceOwnerId?: string;
  photoURL?: string | null;
  createdAt?: string;
}

export interface StoreDoc {
  id: string;
  name: string;
  code: string;
  city: string;
  type: StoreType;
  active: boolean;
  seeded: boolean;
  ownerId: string;
  memberIds: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface CategoryRow {
  id: string;
  storeId: string;
  name: string;
  description: string;
  alert_threshold_pct: number;
  sort_order: number;
  ownerId?: string;
  memberIds?: string[];
}

export interface FsIngredientDoc {
  id: string;
  storeId: string;
  sku: string;
  name: string;
  categoryId: string;
  categoryName: string;
  categorySortOrder: number;
  unit: string;
  supplier: string;
  packageSize: number;
  baseCost: number | null;
  alertThresholdPct: number;
  prices: Record<string, number>;
  active: boolean;
  sortOrder: number;
  ownerId: string;
  memberIds: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface IngredientMatrixRow {
  id: string;
  sku: string;
  name: string;
  category_id: string;
  category_name: string;
  category_sort_order: number;
  sort_order: number;
  unit: string;
  supplier: string;
  package_size: number;
  base_cost: number | null;
  alert_threshold_pct: number;
  prices: Record<string, number>;
  latestQuotedPrice: number | null;
  currentPrice: number | null;
  previousPrice: number;
  basePrice: number;
  momPct: number;
  trailing12mPct: number;
  status: 'critico' | 'atencao' | 'estavel' | 'queda' | 'sem_cotacao';
}

export interface MonthlySeriesPoint {
  yearMonth: string;
  label: string;
  priceIndex: number;
  momPct: number;
  accumPct: number;
}

export interface CategoryInflationStat {
  id: string;
  name: string;
  ingredientCount: number;
  avgMomPct: number;
  avg12mPct: number;
  thresholdPct: number;
  aboveThresholdCount: number;
}

export interface FsRecipeItem {
  ingredientId: string;
  ingredientName: string;
  unit: string;
  quantity: number;
  lossFactorPct: number;
  unitCostRef?: number | null;
  refBasePrice?: number | null;
}

export interface FsRecipeDoc {
  id: string;
  storeId: string;
  name: string;
  category: string;
  subcategory: string;
  sortOrder: number;
  yieldPortions: number;
  prepMinutes: number;
  laborOverhead: number;
  notes: string;
  items: FsRecipeItem[];
  ownerId: string;
  memberIds: string[];
}

export interface RecipeItemDetail {
  id: string;
  recipe_id: string;
  ingredient_id: string;
  ingredient_name: string;
  linked_ingredient_name: string | null;
  unit: string;
  quantity: number;
  loss_factor_pct: number;
  unit_cost_ref: number | null;
  ref_base_price: number | null;
  isLinkedToIngredient: boolean;
  currentUnitPrice: number;
  currentCost: number;
  baseCost: number;
}

export interface RecipeDetail {
  id: string;
  name: string;
  category: string;
  subcategory: string;
  sortOrder: number;
  yield_portions: number;
  prep_minutes: number;
  labor_overhead: number;
  notes: string;
  totalWeightGrams: number;
  ingredientsTotal: number;
  totalBatchCost: number;
  costPerPortion: number;
  baseCostPerPortion: number;
  inflation12mPct: number;
  monthlyCostPerPortion: Record<string, number>;
  items: RecipeItemDetail[];
  rawDoc: FsRecipeDoc;
}

export interface FsProductDoc {
  id: string;
  storeId: string;
  sku: string;
  name: string;
  category: string;
  subcategory: string;
  sortOrder: number;
  recipeId: string | null;
  sellingPrice: number;
  packagingCost: number;
  targetMarginPct: number;
  monthlyVolume: number;
  monthlyPrices: Record<string, number>;
  monthlyManualCosts: Record<string, number>;
  ownerId: string;
  memberIds: string[];
}

export interface ProductMonthCell {
  yearMonth: string;
  autoCost: number;
  manualCost: number | null;
  effectiveCost: number;
  isManualCost: boolean;
  hasCost: boolean;
  sellingPrice: number;
  hasPrice: boolean;
  cmvPct: number;
  marginValue: number;
  marginPct: number;
  belowTarget: boolean;
}

export interface ProductDetail {
  id: string;
  sku: string;
  name: string;
  category: string;
  subcategory: string;
  sortOrder: number;
  recipe_id: string | null;
  selling_price: number;
  hasPrice: boolean;
  hasCost: boolean;
  packaging_cost: number;
  target_margin_pct: number;
  monthly_volume: number;
  recipeCost: number;
  totalCmv: number;
  cmvPct: number;
  grossMarginValue: number;
  grossMarginPct: number;
  baseMarginPct: number;
  marginDeltaPts: number;
  suggestedPrice: number;
  belowTarget: boolean;
  hasManualCostLatest: boolean;
  monthly: Record<string, ProductMonthCell>;
  rawDoc: FsProductDoc;
}

export interface CmvMonthlySeriesPoint {
  yearMonth: string;
  label: string;
  avgCost: number;
  avgSellingPrice: number;
  avgCmvPct: number;
  avgMarginPct: number;
  costedCount: number;
  priceCount: number;
  cmvCount: number;
}

export interface InsightItem {
  id: string;
  kind: 'spike' | 'drop' | 'margin_pressure' | 'category_pressure' | 'unpriced';
  severity: 'critico' | 'atencao' | 'positivo' | 'info';
  title: string;
  metricLabel: string;
  detail: string;
  category?: string;
  targetTab: ActiveTab;
}

export interface DashboardPayload {
  latestMonth: string;
  months: string[];
  kpis: {
    momInflationPct: number;
    trailing12mInflationPct: number;
    trackedIngredients: number;
    unpricedIngredients: number;
    outlierIngredientsCount: number;
    avgCmvPct: number;
    avgMarginPct: number;
    productsBelowMargin: number;
    pricedProductsCount: number;
  };
  monthlySeries: MonthlySeriesPoint[];
  cmvMonthlySeries: CmvMonthlySeriesPoint[];
  byCategory: CategoryInflationStat[];
  topRisers: IngredientMatrixRow[];
  top12mRisers: IngredientMatrixRow[];
  topDrops: IngredientMatrixRow[];
  outliers: IngredientMatrixRow[];
  insights: InsightItem[];
  categories: CategoryRow[];
}

export interface BackupHistoryRow {
  id: string;
  store_id: string;
  destination: 'google_drive' | 'json_snapshot';
  filename: string;
  size_bytes: number;
  drive_file_id: string | null;
  checksum_sha256: string;
  created_by: string;
  created_at: string;
}

export interface AuditLogRow {
  id: string;
  store_id: string;
  store_name: string;
  table_name: string;
  record_id: string | null;
  action: string;
  user_id: string;
  user_email: string;
  summary: string;
  created_at: string;
}

export interface StoreCollections {
  store: StoreDoc | null;
  categories: CategoryRow[];
  ingredients: FsIngredientDoc[];
  pricingCostOverrides: Record<string, number>;
  recipes: FsRecipeDoc[];
  products: FsProductDoc[];
  auditLogs: AuditLogRow[];
  backupHistory: BackupHistoryRow[];
  coreReady?: boolean;
}

export type RevenueStoreClassification = 'matriz' | 'filial' | 'franquia';
export type RevenueStoreStatus = 'ativa' | 'encerrada';
export type RevenueChannel = 'geral' | 'ifood' | 'loja';
export type RevenueMatrixMetric = 'revenue' | 'orders' | 'ticket';

export interface FsRevenueStoreDoc {
  id: string;
  name: string;
  classification: RevenueStoreClassification;
  status: RevenueStoreStatus;
  closedYear: number | null;
  notes: string;
  sortOrder: number;
  ownerId: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface FsRevenueEntryDoc {
  id: string;
  year: number;
  monthNum: number;
  yearMonth: string;
  storeId: string;
  storeName: string;
  ifoodRevenue: number;
  ifoodOrders: number;
  storeRevenue: number;
  storeOrders: number;
  ownerId: string;
  updatedByEmail: string;
  createdAt?: string;
  updatedAt?: string;
}

export type ActiveTab =
  | 'overview'
  | 'revenue'
  | 'spreadsheet'
  | 'cost-charts'
  | 'recipes'
  | 'recipes-charts'
  | 'insights'
  | 'sync'
  | 'logs'
  | 'stores'
  | 'access';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin_master: 'Administrador Master',
  admin: 'Administrador',
  franqueado: 'Franqueado',
};

export const STORE_TYPE_LABELS: Record<StoreType, string> = {
  matriz: 'Matriz',
  filial: 'Filial',
  franquia: 'Franquia',
};

export const REVENUE_CLASSIFICATION_LABELS: Record<RevenueStoreClassification, string> = {
  matriz: 'Matriz',
  filial: 'Filial Própria',
  franquia: 'Franquia',
};

export const REVENUE_STATUS_LABELS: Record<RevenueStoreStatus, string> = {
  ativa: 'Ativa',
  encerrada: 'Encerrada',
};
