import * as XLSX from 'xlsx';
import type {
  FsRevenueEntryDoc,
  FsRevenueStoreDoc,
  RevenueChannel,
  RevenueMatrixMetric,
  RevenueStoreClassification,
  RevenueStoreStatus,
} from '../types';

export const REVENUE_MONTH_LABELS = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
] as const;

export const STORE_CHART_COLORS = [
  '#047857', // emerald-700
  '#2563eb', // blue-600
  '#d97706', // amber-600
  '#7c3aed', // violet-600
  '#dc2626', // red-600
  '#0891b2', // cyan-600
  '#db2777', // pink-600
  '#4f46e5', // indigo-600
  '#65a30d', // lime-600
  '#ea580c', // orange-600
];

export const YEAR_CHART_COLORS = [
  '#64748b', // slate-500
  '#047857', // emerald-700
  '#2563eb', // blue-600
  '#d97706', // amber-600
  '#7c3aed', // violet-600
];

export type RevenueMatrixOrder = 'chronological' | 'yoy_month';

export interface RevenueFilterState {
  channel: RevenueChannel;
  years: number[];
  months: number[]; // [] = all months (1..12)
  classification: 'all' | RevenueStoreClassification;
  status: 'all' | RevenueStoreStatus;
  storeIds: string[] | null; // null = all eligible stores
  matrixOrder?: RevenueMatrixOrder;
}

export interface RevenueKpis {
  totalRevenue: number;
  totalOrders: number;
  avgTicket: number;
  overallAvgTicket: number;
  ifoodRevenue: number;
  ifoodOrders: number;
  ifoodAvgTicket: number;
  storeRevenue: number;
  storeOrders: number;
  storeAvgTicket: number;
  ifoodSharePct: number;
  storeSharePct: number;
  ifoodOrderSharePct: number;
  storeOrderSharePct: number;
  entriesCount: number;
}

export interface MonthlyConsolidatedPoint {
  yearMonth: string;
  year: number;
  monthNum: number;
  monthLabel: string;
  ifoodRevenue: number;
  ifoodOrders: number;
  ifoodAvgTicket: number;
  storeRevenue: number;
  storeOrders: number;
  storeAvgTicket: number;
  totalRevenue: number;
  totalOrders: number;
  overallAvgTicket: number;
  filteredRevenue: number;
  filteredOrders: number;
  avgTicket: number;
  ifoodSharePct: number;
  ifoodOrderSharePct: number;
}

export interface StorePerformanceRow {
  store: FsRevenueStoreDoc;
  ifoodRevenue: number;
  ifoodOrders: number;
  ifoodAvgTicket: number;
  storeRevenue: number;
  storeOrders: number;
  storeAvgTicket: number;
  totalRevenue: number;
  totalOrders: number;
  overallAvgTicket: number;
  filteredRevenue: number;
  filteredOrders: number;
  avgTicket: number;
  ifoodSharePct: number;
  shareOfNetworkPct: number;
  ordersShareOfNetworkPct: number;
  monthsWithData: number;
}

export interface ClassificationSummaryRow {
  classification: RevenueStoreClassification;
  label: string;
  storesCount: number;
  ifoodRevenue: number;
  ifoodOrders: number;
  ifoodAvgTicket: number;
  storeRevenue: number;
  storeOrders: number;
  storeAvgTicket: number;
  totalRevenue: number;
  totalOrders: number;
  overallAvgTicket: number;
  filteredRevenue: number;
  filteredOrders: number;
  avgTicket: number;
  ifoodSharePct: number;
  shareOfNetworkPct: number;
}

export interface MatrixCellStat {
  revenue: number;
  orders: number;
  ticket: number;
}

export interface MatrixRowPoint {
  yearMonth: string;
  year: number;
  monthNum: number;
  monthLabel: string;
  cells: Record<string, MatrixCellStat>;
  networkTotal: MatrixCellStat;
}

export interface RevenueAnalyticsPayload {
  availableYears: number[];
  effectiveYears: number[];
  effectiveMonths: number[];
  eligibleStores: FsRevenueStoreDoc[];
  activeStores: FsRevenueStoreDoc[];
  filteredEntries: FsRevenueEntryDoc[];
  kpis: RevenueKpis;
  monthlyConsolidated: MonthlyConsolidatedPoint[];
  byStore: StorePerformanceRow[];
  byClassification: ClassificationSummaryRow[];
  multiStoreMonthly: Array<Record<string, number | string>>;
  yoyComparison: Array<Record<string, number | string>>;
  matrix: {
    stores: FsRevenueStoreDoc[];
    rows: MatrixRowPoint[];
    totals: {
      cells: Record<string, MatrixCellStat>;
      networkTotal: MatrixCellStat;
      monthlyAverage: {
        cells: Record<string, MatrixCellStat>;
        networkTotal: MatrixCellStat;
      };
    };
  };
}

export function getEntryRevenue(entry: FsRevenueEntryDoc, channel: RevenueChannel): number {
  if (channel === 'ifood') return entry.ifoodRevenue;
  if (channel === 'loja') return entry.storeRevenue;
  return entry.ifoodRevenue + entry.storeRevenue;
}

export function getEntryOrders(entry: FsRevenueEntryDoc, channel: RevenueChannel): number {
  if (channel === 'ifood') return entry.ifoodOrders;
  if (channel === 'loja') return entry.storeOrders;
  return entry.ifoodOrders + entry.storeOrders;
}

export function calcTicket(revenue: number, orders: number): number {
  return orders > 0 ? revenue / orders : 0;
}

export function formatYearMonthLabel(year: number, monthNum: number): string {
  const label = REVENUE_MONTH_LABELS[monthNum - 1] || String(monthNum).padStart(2, '0');
  return `${label}/${year}`;
}

export function makeYearMonthKey(year: number, monthNum: number): string {
  return `${year}-${String(monthNum).padStart(2, '0')}`;
}

export function makeRevenueEntryId(year: number, monthNum: number, storeId: string): string {
  const safeStore = storeId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `rev_${year}_${String(monthNum).padStart(2, '0')}_${safeStore}`.slice(0, 128);
}

export function computeRevenueAnalytics(
  stores: FsRevenueStoreDoc[],
  entries: FsRevenueEntryDoc[],
  filters: RevenueFilterState,
): RevenueAnalyticsPayload {
  const sortedStores = [...stores].sort((a, b) =>
    a.sortOrder !== b.sortOrder
      ? a.sortOrder - b.sortOrder
      : a.name.localeCompare(b.name, 'pt-BR'),
  );

  const yearsSet = new Set<number>();
  for (const e of entries) {
    if (e.year >= 2000 && e.year <= 2100) yearsSet.add(e.year);
  }
  const availableYears = Array.from(yearsSet).sort((a, b) => a - b);

  const effectiveYears =
    filters.years.length > 0
      ? filters.years.filter((y) => yearsSet.has(y) || availableYears.length === 0)
      : availableYears;

  const effectiveMonths =
    filters.months.length > 0
      ? Array.from(new Set(filters.months.filter((m) => m >= 1 && m <= 12))).sort((a, b) => a - b)
      : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const monthSet = new Set(effectiveMonths);

  const eligibleStores = sortedStores.filter((s) => {
    if (filters.classification !== 'all' && s.classification !== filters.classification) {
      return false;
    }
    if (filters.status !== 'all' && s.status !== filters.status) {
      return false;
    }
    return true;
  });

  const activeStores =
    filters.storeIds === null
      ? eligibleStores
      : eligibleStores.filter((s) => filters.storeIds!.includes(s.id));

  const activeStoreIds = new Set(activeStores.map((s) => s.id));
  const yearSet = new Set(effectiveYears);

  // Entries matching store, year, AND selected months
  const filteredEntries = entries.filter(
    (e) =>
      activeStoreIds.has(e.storeId) &&
      (effectiveYears.length === 0 || yearSet.has(e.year)) &&
      monthSet.has(e.monthNum),
  );

  let ifoodRevenue = 0;
  let ifoodOrders = 0;
  let storeRevenue = 0;
  let storeOrders = 0;

  for (const e of filteredEntries) {
    ifoodRevenue += e.ifoodRevenue;
    ifoodOrders += e.ifoodOrders;
    storeRevenue += e.storeRevenue;
    storeOrders += e.storeOrders;
  }

  const grandTotalRevenue = ifoodRevenue + storeRevenue;
  const grandTotalOrders = ifoodOrders + storeOrders;
  const filteredRevenue =
    filters.channel === 'ifood'
      ? ifoodRevenue
      : filters.channel === 'loja'
        ? storeRevenue
        : grandTotalRevenue;
  const filteredOrders =
    filters.channel === 'ifood'
      ? ifoodOrders
      : filters.channel === 'loja'
        ? storeOrders
        : grandTotalOrders;

  const kpis: RevenueKpis = {
    totalRevenue: filteredRevenue,
    totalOrders: filteredOrders,
    avgTicket: calcTicket(filteredRevenue, filteredOrders),
    overallAvgTicket: calcTicket(grandTotalRevenue, grandTotalOrders),
    ifoodRevenue,
    ifoodOrders,
    ifoodAvgTicket: calcTicket(ifoodRevenue, ifoodOrders),
    storeRevenue,
    storeOrders,
    storeAvgTicket: calcTicket(storeRevenue, storeOrders),
    ifoodSharePct: grandTotalRevenue > 0 ? (ifoodRevenue / grandTotalRevenue) * 100 : 0,
    storeSharePct: grandTotalRevenue > 0 ? (storeRevenue / grandTotalRevenue) * 100 : 0,
    ifoodOrderSharePct: grandTotalOrders > 0 ? (ifoodOrders / grandTotalOrders) * 100 : 0,
    storeOrderSharePct: grandTotalOrders > 0 ? (storeOrders / grandTotalOrders) * 100 : 0,
    entriesCount: filteredEntries.length,
  };

  // Build ordered (year, monthNum) periods so 2025 & 2026 are NEVER merged anonymously
  const existingPeriodKeys = new Set(entries.map((e) => makeYearMonthKey(e.year, e.monthNum)));
  const yearsWithAnyEntries = new Set(entries.map((e) => e.year));
  const seriesYears = effectiveYears.length > 0 ? effectiveYears : [new Date().getFullYear()];
  const explicitMonthsSelected = filters.months.length > 0;

  interface PeriodDescriptor {
    yearMonth: string;
    year: number;
    monthNum: number;
    monthLabel: string;
  }

  const chronoPeriods: PeriodDescriptor[] = [];
  for (const y of seriesYears) {
    const yearHasData = yearsWithAnyEntries.has(y);
    for (const m of effectiveMonths) {
      const ym = makeYearMonthKey(y, m);
      if (explicitMonthsSelected || !yearHasData || existingPeriodKeys.has(ym)) {
        chronoPeriods.push({
          yearMonth: ym,
          year: y,
          monthNum: m,
          monthLabel: formatYearMonthLabel(y, m),
        });
      }
    }
  }

  // Monthly Consolidated by Year/Month (always chronological for time-series)
  const periodTotalsMap = new Map<
    string,
    {
      ifoodRevenue: number;
      ifoodOrders: number;
      storeRevenue: number;
      storeOrders: number;
    }
  >();

  for (const e of filteredEntries) {
    const ym = makeYearMonthKey(e.year, e.monthNum);
    const prev = periodTotalsMap.get(ym) || {
      ifoodRevenue: 0,
      ifoodOrders: 0,
      storeRevenue: 0,
      storeOrders: 0,
    };
    prev.ifoodRevenue += e.ifoodRevenue;
    prev.ifoodOrders += e.ifoodOrders;
    prev.storeRevenue += e.storeRevenue;
    prev.storeOrders += e.storeOrders;
    periodTotalsMap.set(ym, prev);
  }

  const monthlyConsolidated: MonthlyConsolidatedPoint[] = chronoPeriods.map((p) => {
    const b = periodTotalsMap.get(p.yearMonth) || {
      ifoodRevenue: 0,
      ifoodOrders: 0,
      storeRevenue: 0,
      storeOrders: 0,
    };
    const totRev = b.ifoodRevenue + b.storeRevenue;
    const totOrd = b.ifoodOrders + b.storeOrders;
    const filtRev =
      filters.channel === 'ifood'
        ? b.ifoodRevenue
        : filters.channel === 'loja'
          ? b.storeRevenue
          : totRev;
    const filtOrd =
      filters.channel === 'ifood'
        ? b.ifoodOrders
        : filters.channel === 'loja'
          ? b.storeOrders
          : totOrd;

    return {
      yearMonth: p.yearMonth,
      year: p.year,
      monthNum: p.monthNum,
      monthLabel: p.monthLabel,
      ifoodRevenue: b.ifoodRevenue,
      ifoodOrders: b.ifoodOrders,
      ifoodAvgTicket: Number(calcTicket(b.ifoodRevenue, b.ifoodOrders).toFixed(2)),
      storeRevenue: b.storeRevenue,
      storeOrders: b.storeOrders,
      storeAvgTicket: Number(calcTicket(b.storeRevenue, b.storeOrders).toFixed(2)),
      totalRevenue: totRev,
      totalOrders: totOrd,
      overallAvgTicket: Number(calcTicket(totRev, totOrd).toFixed(2)),
      filteredRevenue: filtRev,
      filteredOrders: filtOrd,
      avgTicket: Number(calcTicket(filtRev, filtOrd).toFixed(2)),
      ifoodSharePct: totRev > 0 ? (b.ifoodRevenue / totRev) * 100 : 0,
      ifoodOrderSharePct: totOrd > 0 ? (b.ifoodOrders / totOrd) * 100 : 0,
    };
  });

  // Store Performance Ranking
  const storeAccMap = new Map<
    string,
    {
      ifoodRevenue: number;
      ifoodOrders: number;
      storeRevenue: number;
      storeOrders: number;
      monthsSet: Set<string>;
    }
  >();

  for (const s of activeStores) {
    storeAccMap.set(s.id, {
      ifoodRevenue: 0,
      ifoodOrders: 0,
      storeRevenue: 0,
      storeOrders: 0,
      monthsSet: new Set<string>(),
    });
  }

  for (const e of filteredEntries) {
    const acc = storeAccMap.get(e.storeId);
    if (!acc) continue;
    acc.ifoodRevenue += e.ifoodRevenue;
    acc.ifoodOrders += e.ifoodOrders;
    acc.storeRevenue += e.storeRevenue;
    acc.storeOrders += e.storeOrders;
    if (e.ifoodRevenue + e.storeRevenue > 0 || e.ifoodOrders + e.storeOrders > 0) {
      acc.monthsSet.add(e.yearMonth);
    }
  }

  const byStore: StorePerformanceRow[] = activeStores
    .map((s) => {
      const acc = storeAccMap.get(s.id)!;
      const totRev = acc.ifoodRevenue + acc.storeRevenue;
      const totOrd = acc.ifoodOrders + acc.storeOrders;
      const filtRev =
        filters.channel === 'ifood'
          ? acc.ifoodRevenue
          : filters.channel === 'loja'
            ? acc.storeRevenue
            : totRev;
      const filtOrd =
        filters.channel === 'ifood'
          ? acc.ifoodOrders
          : filters.channel === 'loja'
            ? acc.storeOrders
            : totOrd;

      return {
        store: s,
        ifoodRevenue: acc.ifoodRevenue,
        ifoodOrders: acc.ifoodOrders,
        ifoodAvgTicket: Number(calcTicket(acc.ifoodRevenue, acc.ifoodOrders).toFixed(2)),
        storeRevenue: acc.storeRevenue,
        storeOrders: acc.storeOrders,
        storeAvgTicket: Number(calcTicket(acc.storeRevenue, acc.storeOrders).toFixed(2)),
        totalRevenue: totRev,
        totalOrders: totOrd,
        overallAvgTicket: Number(calcTicket(totRev, totOrd).toFixed(2)),
        filteredRevenue: filtRev,
        filteredOrders: filtOrd,
        avgTicket: Number(calcTicket(filtRev, filtOrd).toFixed(2)),
        ifoodSharePct: totRev > 0 ? (acc.ifoodRevenue / totRev) * 100 : 0,
        shareOfNetworkPct: filteredRevenue > 0 ? (filtRev / filteredRevenue) * 100 : 0,
        ordersShareOfNetworkPct: filteredOrders > 0 ? (filtOrd / filteredOrders) * 100 : 0,
        monthsWithData: acc.monthsSet.size,
      };
    })
    .sort((a, b) => b.filteredRevenue - a.filteredRevenue);

  const CLASSIFICATION_ORDER: Array<{ key: RevenueStoreClassification; label: string }> = [
    { key: 'matriz', label: 'Matriz' },
    { key: 'filial', label: 'Filial Própria' },
    { key: 'franquia', label: 'Franquia' },
  ];

  const byClassification: ClassificationSummaryRow[] = CLASSIFICATION_ORDER.map((cls) => {
    const groupRows = byStore.filter((r) => r.store.classification === cls.key);
    let cIfoodRev = 0;
    let cIfoodOrd = 0;
    let cStoreRev = 0;
    let cStoreOrd = 0;
    let cFiltRev = 0;
    let cFiltOrd = 0;
    for (const r of groupRows) {
      cIfoodRev += r.ifoodRevenue;
      cIfoodOrd += r.ifoodOrders;
      cStoreRev += r.storeRevenue;
      cStoreOrd += r.storeOrders;
      cFiltRev += r.filteredRevenue;
      cFiltOrd += r.filteredOrders;
    }
    const cTotRev = cIfoodRev + cStoreRev;
    const cTotOrd = cIfoodOrd + cStoreOrd;
    return {
      classification: cls.key,
      label: cls.label,
      storesCount: groupRows.length,
      ifoodRevenue: cIfoodRev,
      ifoodOrders: cIfoodOrd,
      ifoodAvgTicket: Number(calcTicket(cIfoodRev, cIfoodOrd).toFixed(2)),
      storeRevenue: cStoreRev,
      storeOrders: cStoreOrd,
      storeAvgTicket: Number(calcTicket(cStoreRev, cStoreOrd).toFixed(2)),
      totalRevenue: cTotRev,
      totalOrders: cTotOrd,
      overallAvgTicket: Number(calcTicket(cTotRev, cTotOrd).toFixed(2)),
      filteredRevenue: cFiltRev,
      filteredOrders: cFiltOrd,
      avgTicket: Number(calcTicket(cFiltRev, cFiltOrd).toFixed(2)),
      ifoodSharePct: cTotRev > 0 ? (cIfoodRev / cTotRev) * 100 : 0,
      shareOfNetworkPct: filteredRevenue > 0 ? (cFiltRev / filteredRevenue) * 100 : 0,
    };
  }).filter((row) => row.storesCount > 0);

  // Multi-Store Monthly Matrix & Chart Series keyed by (yearMonth, storeId)
  const cellAccum = new Map<string, { revenue: number; orders: number }>();
  for (const e of filteredEntries) {
    const key = `${makeYearMonthKey(e.year, e.monthNum)}::${e.storeId}`;
    const prev = cellAccum.get(key) || { revenue: 0, orders: 0 };
    prev.revenue += getEntryRevenue(e, filters.channel);
    prev.orders += getEntryOrders(e, filters.channel);
    cellAccum.set(key, prev);
  }

  const buildRowForPeriod = (p: PeriodDescriptor): MatrixRowPoint => {
    const cells: Record<string, MatrixCellStat> = {};
    let rowRev = 0;
    let rowOrd = 0;
    for (const s of activeStores) {
      const acc = cellAccum.get(`${p.yearMonth}::${s.id}`) || { revenue: 0, orders: 0 };
      const ticket = calcTicket(acc.revenue, acc.orders);
      cells[s.id] = {
        revenue: Number(acc.revenue.toFixed(2)),
        orders: acc.orders,
        ticket: Number(ticket.toFixed(2)),
      };
      rowRev += acc.revenue;
      rowOrd += acc.orders;
    }
    return {
      yearMonth: p.yearMonth,
      year: p.year,
      monthNum: p.monthNum,
      monthLabel: p.monthLabel,
      cells,
      networkTotal: {
        revenue: Number(rowRev.toFixed(2)),
        orders: rowOrd,
        ticket: Number(calcTicket(rowRev, rowOrd).toFixed(2)),
      },
    };
  };

  // Multi-Store Chart Series (chronological Year/Month)
  const multiStoreMonthly: Array<Record<string, number | string>> = chronoPeriods.map((p) => {
    const chartPoint: Record<string, number | string> = {
      yearMonth: p.yearMonth,
      year: p.year,
      monthNum: p.monthNum,
      monthLabel: p.monthLabel,
    };
    for (const s of activeStores) {
      const acc = cellAccum.get(`${p.yearMonth}::${s.id}`) || { revenue: 0, orders: 0 };
      const ticket = calcTicket(acc.revenue, acc.orders);
      chartPoint[`${s.id}__rev`] = Number(acc.revenue.toFixed(2));
      chartPoint[`${s.id}__ord`] = acc.orders;
      chartPoint[`${s.id}__tkt`] = Number(ticket.toFixed(2));
    }
    return chartPoint;
  });

  // Matrix rows (chronological OR grouped side-by-side by month for YoY comparison)
  const matrixPeriods =
    filters.matrixOrder === 'yoy_month'
      ? [...chronoPeriods].sort((a, b) =>
          a.monthNum !== b.monthNum ? a.monthNum - b.monthNum : a.year - b.year,
        )
      : chronoPeriods;

  const matrixRows: MatrixRowPoint[] = [];
  const storeTotals: Record<string, { revenue: number; orders: number }> = {};
  for (const s of activeStores) storeTotals[s.id] = { revenue: 0, orders: 0 };
  let grandMatrixRev = 0;
  let grandMatrixOrd = 0;

  for (const p of matrixPeriods) {
    const row = buildRowForPeriod(p);
    matrixRows.push(row);
    for (const s of activeStores) {
      const acc = cellAccum.get(`${p.yearMonth}::${s.id}`) || { revenue: 0, orders: 0 };
      storeTotals[s.id].revenue += acc.revenue;
      storeTotals[s.id].orders += acc.orders;
    }
    grandMatrixRev += row.networkTotal.revenue;
    grandMatrixOrd += row.networkTotal.orders;
  }

  const totalCells: Record<string, MatrixCellStat> = {};
  const avgCells: Record<string, MatrixCellStat> = {};
  const divisor = matrixRows.length > 0 ? matrixRows.length : 1;

  for (const s of activeStores) {
    const tot = storeTotals[s.id];
    const weightedTicket = Number(calcTicket(tot.revenue, tot.orders).toFixed(2));
    totalCells[s.id] = {
      revenue: Number(tot.revenue.toFixed(2)),
      orders: tot.orders,
      ticket: weightedTicket,
    };
    avgCells[s.id] = {
      revenue: Number((tot.revenue / divisor).toFixed(2)),
      orders: Math.round(tot.orders / divisor),
      ticket: weightedTicket,
    };
  }

  // YoY Comparison across all selected/available years (for activeStores & effectiveMonths)
  const yoyYears = effectiveYears.length > 0 ? effectiveYears : availableYears;
  const yoyAccum = new Map<string, { revenue: number; orders: number }>();
  for (const e of entries) {
    if (!activeStoreIds.has(e.storeId)) continue;
    if (yoyYears.length > 0 && !yoyYears.includes(e.year)) continue;
    if (!monthSet.has(e.monthNum)) continue;
    const key = `${e.monthNum}::${e.year}`;
    const prev = yoyAccum.get(key) || { revenue: 0, orders: 0 };
    prev.revenue += getEntryRevenue(e, filters.channel);
    prev.orders += getEntryOrders(e, filters.channel);
    yoyAccum.set(key, prev);
  }

  const yoyComparison: Array<Record<string, number | string>> = [];
  for (const m of effectiveMonths) {
    const pt: Record<string, number | string> = {
      monthNum: m,
      monthLabel: REVENUE_MONTH_LABELS[m - 1],
    };
    for (const y of yoyYears) {
      const acc = yoyAccum.get(`${m}::${y}`) || { revenue: 0, orders: 0 };
      pt[`rev_${y}`] = Number(acc.revenue.toFixed(2));
      pt[`ord_${y}`] = acc.orders;
      pt[`tkt_${y}`] = Number(calcTicket(acc.revenue, acc.orders).toFixed(2));
    }
    yoyComparison.push(pt);
  }

  const grandWeightedTicket = Number(calcTicket(grandMatrixRev, grandMatrixOrd).toFixed(2));

  return {
    availableYears,
    effectiveYears,
    effectiveMonths,
    eligibleStores,
    activeStores,
    filteredEntries,
    kpis,
    monthlyConsolidated,
    byStore,
    byClassification,
    multiStoreMonthly,
    yoyComparison,
    matrix: {
      stores: activeStores,
      rows: matrixRows,
      totals: {
        cells: totalCells,
        networkTotal: {
          revenue: Number(grandMatrixRev.toFixed(2)),
          orders: grandMatrixOrd,
          ticket: grandWeightedTicket,
        },
        monthlyAverage: {
          cells: avgCells,
          networkTotal: {
            revenue: Number((grandMatrixRev / divisor).toFixed(2)),
            orders: Math.round(grandMatrixOrd / divisor),
            ticket: grandWeightedTicket,
          },
        },
      },
    },
  };
}

// ============================================================================
// EXCEL / CSV IMPORT PARSER
// ============================================================================

export interface ParsedRevenueImportRow {
  year: number;
  monthNum: number;
  yearMonth: string;
  storeName: string;
  matchedStoreId: string | null;
  statusHint: RevenueStoreStatus | null;
  classificationHint: RevenueStoreClassification | null;
  ifoodRevenue: number;
  ifoodOrders: number;
  storeRevenue: number;
  storeOrders: number;
}

export interface ParsedRevenueImportResult {
  rows: ParsedRevenueImportRow[];
  newStoresDetected: Array<{
    name: string;
    status: RevenueStoreStatus;
    classification: RevenueStoreClassification;
  }>;
  warnings: string[];
}

function normalizeTextKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function parseLocaleNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : 0;
  }
  if (typeof raw !== 'string') return 0;
  const cleaned = raw.replace(/R\$/gi, '').replace(/\s+/g, '').trim();
  if (!cleaned || cleaned === '-' || cleaned === '—') return 0;
  // Detect BR format (e.g. 12.345,67 or 123,45) vs EN format (12,345.67 or 123.45)
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  let normalized = cleaned;
  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    normalized = cleaned.replace(',', '.');
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : 0;
}

const MONTH_ABBR_MAP: Record<string, number> = {
  jan: 1,
  janeiro: 1,
  fev: 2,
  feb: 2,
  fevereiro: 2,
  mar: 3,
  marco: 3,
  abr: 4,
  apr: 4,
  abril: 4,
  mai: 5,
  may: 5,
  maio: 5,
  jun: 6,
  junho: 6,
  jul: 7,
  julho: 7,
  ago: 8,
  aug: 8,
  agosto: 8,
  set: 9,
  sep: 9,
  setembro: 9,
  out: 10,
  oct: 10,
  outubro: 10,
  nov: 11,
  novembro: 11,
  dez: 12,
  dec: 12,
  dezembro: 12,
};

function parseYearAndMonth(
  rawYear: unknown,
  rawMonthNum: unknown,
  rawMesStr: unknown,
  rawComp: unknown,
): { year: number; monthNum: number } | null {
  let year = Math.round(parseLocaleNumber(rawYear));
  let monthNum = Math.round(parseLocaleNumber(rawMonthNum));

  if (year >= 2000 && year <= 2100 && monthNum >= 1 && monthNum <= 12) {
    return { year, monthNum };
  }

  const mesStr = String(rawMesStr || '').trim();
  if (mesStr) {
    const slashMatch = mesStr.match(/^([a-zA-ZçÇ]+|\d{1,2})[/-](\d{2,4})$/);
    if (slashMatch) {
      const p1 = slashMatch[1].toLowerCase();
      const p2 = Number(slashMatch[2]);
      const parsedY = p2 < 100 ? 2000 + p2 : p2;
      const parsedM = /^\d+$/.test(p1) ? Number(p1) : MONTH_ABBR_MAP[normalizeTextKey(p1)] || 0;
      if (parsedY >= 2000 && parsedY <= 2100 && parsedM >= 1 && parsedM <= 12) {
        return { year: parsedY, monthNum: parsedM };
      }
    }
    const abbrOnly = MONTH_ABBR_MAP[normalizeTextKey(mesStr)];
    if (abbrOnly && year >= 2000 && year <= 2100) {
      return { year, monthNum: abbrOnly };
    }
  }

  if (rawComp instanceof Date && !Number.isNaN(rawComp.getTime())) {
    return { year: rawComp.getUTCFullYear(), monthNum: rawComp.getUTCMonth() + 1 };
  }

  if (typeof rawComp === 'number' && rawComp > 30000 && rawComp < 80000) {
    const d = XLSX.SSF.parse_date_code(rawComp);
    if (d && d.y >= 2000 && d.m >= 1 && d.m <= 12) {
      return { year: d.y, monthNum: d.m };
    }
  }

  if (typeof rawComp === 'string' && rawComp.trim()) {
    const iso = rawComp.trim().match(/^(\d{4})-(\d{1,2})/);
    if (iso) {
      const y = Number(iso[1]);
      const m = Number(iso[2]);
      if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12) return { year: y, monthNum: m };
    }
  }

  return null;
}

export async function parseRevenueExcelFile(
  file: File,
  existingStores: FsRevenueStoreDoc[],
): Promise<ParsedRevenueImportResult> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });

  const sheetName =
    wb.SheetNames.find((n) => normalizeTextKey(n).includes('base_faturamento')) ||
    wb.SheetNames.find((n) => normalizeTextKey(n).includes('base')) ||
    wb.SheetNames.find((n) => !normalizeTextKey(n).includes('instru')) ||
    wb.SheetNames[0];

  if (!sheetName) {
    throw new Error('Nenhuma aba válida encontrada no arquivo.');
  }

  const sheet = wb.Sheets[sheetName];
  const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  if (rawObjects.length === 0) {
    throw new Error(`A aba "${sheetName}" está vazia ou sem cabeçalhos válidos.`);
  }

  const storeByNormName = new Map<string, FsRevenueStoreDoc>();
  for (const s of existingStores) {
    storeByNormName.set(normalizeTextKey(s.name), s);
  }

  const dedup = new Map<string, ParsedRevenueImportRow>();
  const newStoresMap = new Map<
    string,
    { name: string; status: RevenueStoreStatus; classification: RevenueStoreClassification }
  >();
  const warnings: string[] = [];

  rawObjects.forEach((rawRow, idx) => {
    const normRow: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawRow)) {
      normRow[normalizeTextKey(k)] = v;
    }

    const ymParsed = parseYearAndMonth(
      normRow.ano ?? normRow.year,
      normRow.mes_num ?? normRow.mesnum ?? normRow.mes_numero,
      normRow.mes ?? normRow.month,
      normRow.competencia ?? normRow.data,
    );

    const storeNameRaw = String(
      normRow.loja ?? normRow.store ?? normRow.unidade ?? '',
    ).trim();

    if (!ymParsed || !storeNameRaw) {
      if (storeNameRaw || normRow.ano || normRow.mes) {
        warnings.push(`Linha ${idx + 2}: competência ou loja inválida ignorada.`);
      }
      return;
    }

    const ifoodRev = Math.max(
      0,
      Number(
        parseLocaleNumber(
          normRow.faturamento_ifood ?? normRow.fat_ifood ?? normRow.ifood_faturamento ?? normRow.ifood,
        ).toFixed(2),
      ),
    );
    const ifoodOrd = Math.max(
      0,
      Math.round(
        parseLocaleNumber(normRow.pedidos_ifood ?? normRow.ped_ifood ?? normRow.qtd_ifood),
      ),
    );
    const storeRev = Math.max(
      0,
      Number(
        parseLocaleNumber(
          normRow.faturamento_loja ?? normRow.fat_loja ?? normRow.loja_faturamento ?? normRow.loja_fisica,
        ).toFixed(2),
      ),
    );
    const storeOrd = Math.max(
      0,
      Math.round(
        parseLocaleNumber(normRow.pedidos_loja ?? normRow.ped_loja ?? normRow.qtd_loja),
      ),
    );

    const statusRaw = normalizeTextKey(String(normRow.status_loja ?? normRow.status ?? ''));
    const statusHint: RevenueStoreStatus | null = statusRaw.includes('encerr')
      ? 'encerrada'
      : statusRaw.includes('ativ')
        ? 'ativa'
        : null;

    const classRaw = normalizeTextKey(String(normRow.classificacao ?? normRow.tipo ?? ''));
    const classificationHint: RevenueStoreClassification | null = classRaw.includes('matriz')
      ? 'matriz'
      : classRaw.includes('franq')
        ? 'franquia'
        : classRaw.includes('filial')
          ? 'filial'
          : null;

    const normStore = normalizeTextKey(storeNameRaw);
    const matched = storeByNormName.get(normStore) || null;
    if (!matched && !newStoresMap.has(normStore)) {
      newStoresMap.set(normStore, {
        name: storeNameRaw.slice(0, 80),
        status: statusHint || 'ativa',
        classification: classificationHint || 'filial',
      });
    }

    const key = `${ymParsed.year}-${String(ymParsed.monthNum).padStart(2, '0')}::${normStore}`;
    dedup.set(key, {
      year: ymParsed.year,
      monthNum: ymParsed.monthNum,
      yearMonth: makeYearMonthKey(ymParsed.year, ymParsed.monthNum),
      storeName: matched ? matched.name : storeNameRaw.slice(0, 80),
      matchedStoreId: matched ? matched.id : null,
      statusHint,
      classificationHint,
      ifoodRevenue: ifoodRev,
      ifoodOrders: ifoodOrd,
      storeRevenue: storeRev,
      storeOrders: storeOrd,
    });
  });

  const rows = Array.from(dedup.values()).sort((a, b) =>
    a.year !== b.year
      ? a.year - b.year
      : a.monthNum !== b.monthNum
        ? a.monthNum - b.monthNum
        : a.storeName.localeCompare(b.storeName, 'pt-BR'),
  );

  if (rows.length === 0) {
    throw new Error(
      'Nenhuma linha válida encontrada. Use colunas como Ano, Mes_Num, Loja, Faturamento_iFood, Pedidos_iFood, Faturamento_Loja e Pedidos_Loja.',
    );
  }

  return {
    rows,
    newStoresDetected: Array.from(newStoresMap.values()),
    warnings,
  };
}

// ============================================================================
// EXCEL WORKBOOK EXPORT (MATRIZ + RESUMO + BASE)
// ============================================================================

export function exportRevenueWorkbook(params: {
  stores: FsRevenueStoreDoc[];
  entries: FsRevenueEntryDoc[];
  analytics: RevenueAnalyticsPayload;
  metric: RevenueMatrixMetric;
  channel: RevenueChannel;
}): void {
  const wb = XLSX.utils.book_new();
  const metricLabel =
    params.metric === 'revenue'
      ? 'Faturamento (R$)'
      : params.metric === 'orders'
        ? 'Pedidos'
        : 'Ticket Médio (R$)';
  const channelLabel =
    params.channel === 'geral' ? 'Geral (Loja + iFood)' : params.channel === 'ifood' ? 'iFood' : 'Loja';

  // Sheet 1: Matriz Geral
  const matrixAoA: Array<Array<string | number>> = [
    [`CustoBase — Matriz Geral (${metricLabel}) · Canal: ${channelLabel}`],
    [`Anos: ${params.analytics.effectiveYears.join(', ') || 'Todos'}`],
    [],
    ['Mês', ...params.analytics.matrix.stores.map((s) => s.name), 'TOTAL REDE'],
  ];

  for (const row of params.analytics.matrix.rows) {
    matrixAoA.push([
      row.monthLabel,
      ...params.analytics.matrix.stores.map((s) => row.cells[s.id]?.[params.metric] ?? 0),
      row.networkTotal[params.metric],
    ]);
  }

  matrixAoA.push([
    'TOTAL DO PERÍODO',
    ...params.analytics.matrix.stores.map(
      (s) => params.analytics.matrix.totals.cells[s.id]?.[params.metric] ?? 0,
    ),
    params.analytics.matrix.totals.networkTotal[params.metric],
  ]);

  const wsMatrix = XLSX.utils.aoa_to_sheet(matrixAoA);
  wsMatrix['!cols'] = [
    { wch: 18 },
    ...params.analytics.matrix.stores.map(() => ({ wch: 16 })),
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, wsMatrix, 'Matriz_Geral');

  // Sheet 2: Consolidado Mensal da Rede (com totais)
  const monthlyAoA: Array<Array<string | number>> = [
    [
      'Mês / Ano',
      'Fat. iFood',
      'Ped. iFood',
      'TM iFood',
      'Fat. Loja',
      'Ped. Loja',
      'TM Loja',
      'Fat. Total',
      'Pedidos Total',
      'TM Geral',
      'Share iFood (%)',
    ],
  ];
  for (const row of params.analytics.monthlyConsolidated) {
    monthlyAoA.push([
      row.monthLabel,
      Number(row.ifoodRevenue.toFixed(2)),
      row.ifoodOrders,
      row.ifoodAvgTicket,
      Number(row.storeRevenue.toFixed(2)),
      row.storeOrders,
      row.storeAvgTicket,
      Number(row.totalRevenue.toFixed(2)),
      row.totalOrders,
      row.overallAvgTicket,
      Number(row.ifoodSharePct.toFixed(1)),
    ]);
  }
  const k = params.analytics.kpis;
  monthlyAoA.push([
    'TOTAL DO PERÍODO',
    Number(k.ifoodRevenue.toFixed(2)),
    k.ifoodOrders,
    Number(k.ifoodAvgTicket.toFixed(2)),
    Number(k.storeRevenue.toFixed(2)),
    k.storeOrders,
    Number(k.storeAvgTicket.toFixed(2)),
    Number((k.ifoodRevenue + k.storeRevenue).toFixed(2)),
    k.ifoodOrders + k.storeOrders,
    Number(k.overallAvgTicket.toFixed(2)),
    Number(k.ifoodSharePct.toFixed(1)),
  ]);
  const wsMonthly = XLSX.utils.aoa_to_sheet(monthlyAoA);
  XLSX.utils.book_append_sheet(wb, wsMonthly, 'Consolidado_Mensal');

  // Sheet 3: Resumo por Loja (com totais)
  const storeRows = params.analytics.byStore.map((r) => ({
    Loja: r.store.name,
    Classificacao:
      r.store.classification === 'matriz'
        ? 'Matriz'
        : r.store.classification === 'franquia'
          ? 'Franquia'
          : 'Filial Própria',
    Status: r.store.status === 'ativa' ? 'Ativa' : 'Encerrada',
    Faturamento_iFood: Number(r.ifoodRevenue.toFixed(2)),
    Pedidos_iFood: r.ifoodOrders,
    TM_iFood: r.ifoodAvgTicket,
    Faturamento_Loja: Number(r.storeRevenue.toFixed(2)),
    Pedidos_Loja: r.storeOrders,
    TM_Loja: r.storeAvgTicket,
    Faturamento_Total: Number(r.totalRevenue.toFixed(2)),
    Pedidos_Total: r.totalOrders,
    Ticket_Medio_Geral: r.overallAvgTicket,
    Share_iFood_Pct: Number(r.ifoodSharePct.toFixed(2)),
    Participacao_Rede_Pct: Number(r.shareOfNetworkPct.toFixed(2)),
  }));
  storeRows.push({
    Loja: 'TOTAL DA REDE',
    Classificacao: '—',
    Status: '—',
    Faturamento_iFood: Number(k.ifoodRevenue.toFixed(2)),
    Pedidos_iFood: k.ifoodOrders,
    TM_iFood: Number(k.ifoodAvgTicket.toFixed(2)),
    Faturamento_Loja: Number(k.storeRevenue.toFixed(2)),
    Pedidos_Loja: k.storeOrders,
    TM_Loja: Number(k.storeAvgTicket.toFixed(2)),
    Faturamento_Total: Number((k.ifoodRevenue + k.storeRevenue).toFixed(2)),
    Pedidos_Total: k.ifoodOrders + k.storeOrders,
    Ticket_Medio_Geral: Number(k.overallAvgTicket.toFixed(2)),
    Share_iFood_Pct: Number(k.ifoodSharePct.toFixed(2)),
    Participacao_Rede_Pct: 100,
  });
  const wsStores = XLSX.utils.json_to_sheet(storeRows);
  XLSX.utils.book_append_sheet(wb, wsStores, 'Desempenho_Lojas');

  // Sheet 4: Base de Faturamento
  const storeById = new Map(params.stores.map((s) => [s.id, s]));
  const baseRows = [...params.entries]
    .sort((a, b) =>
      a.year !== b.year
        ? a.year - b.year
        : a.monthNum !== b.monthNum
          ? a.monthNum - b.monthNum
          : a.storeName.localeCompare(b.storeName, 'pt-BR'),
    )
    .map((e) => {
      const st = storeById.get(e.storeId);
      const totRev = e.ifoodRevenue + e.storeRevenue;
      const totOrd = e.ifoodOrders + e.storeOrders;
      return {
        Ano: e.year,
        Mes_Num: e.monthNum,
        Mes: formatYearMonthLabel(e.year, e.monthNum),
        Competencia: e.yearMonth,
        Loja: st?.name || e.storeName,
        Classificacao: st?.classification || 'filial',
        Status_Loja: st?.status === 'encerrada' ? 'Encerrada' : 'Ativa',
        Faturamento_iFood: Number(e.ifoodRevenue.toFixed(2)),
        Pedidos_iFood: e.ifoodOrders,
        TM_iFood: Number(calcTicket(e.ifoodRevenue, e.ifoodOrders).toFixed(2)),
        Faturamento_Loja: Number(e.storeRevenue.toFixed(2)),
        Pedidos_Loja: e.storeOrders,
        TM_Loja: Number(calcTicket(e.storeRevenue, e.storeOrders).toFixed(2)),
        Faturamento_Total: Number(totRev.toFixed(2)),
        Pedidos_Total: totOrd,
        Ticket_Medio: Number(calcTicket(totRev, totOrd).toFixed(2)),
      };
    });
  const wsBase = XLSX.utils.json_to_sheet(baseRows);
  XLSX.utils.book_append_sheet(wb, wsBase, 'Base_Faturamento');

  XLSX.writeFile(wb, `CustoBase_Faturamento_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
