import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  ArrowRight,
  FileSpreadsheet,
  FileText,
  Sparkles,
  BarChart3,
  PieChart,
  Layers,
  Tag,
  Building2,
  SlidersHorizontal,
  ChevronDown,
  Search,
  X,
  Check,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Legend,
  Cell,
} from 'recharts';
import { formatCurrencyBRL, formatMonthShort, formatPercentSigned } from '../lib/api';
import { STORE_TYPE_LABELS } from '../types';
import type { ActiveTab, DashboardPayload, ProductDetail, StoreDoc } from '../types';

type OverviewChartTab = 'custos' | 'cmv' | 'categorias' | 'produtos';
const MAX_OVERVIEW_PRODUCTS = 10;

interface OverviewViewProps {
  store: StoreDoc | null;
  dashboard: DashboardPayload | null;
  products: ProductDetail[];
  loading: boolean;
  onNavigate: (tab: ActiveTab) => void;
  onExportPdf: () => void;
  onExportExcel: () => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  store,
  dashboard,
  products,
  loading,
  onNavigate,
  onExportPdf,
  onExportExcel,
}) => {
  const [chartTab, setChartTab] = useState<OverviewChartTab>('custos');
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [activePicker, setActivePicker] = useState<'card' | 'chart' | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const cardPickerRef = useRef<HTMLDivElement | null>(null);
  const chartPickerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!activePicker) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      const container = activePicker === 'card' ? cardPickerRef.current : chartPickerRef.current;
      if (container && !container.contains(target)) {
        setActivePicker(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActivePicker(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [activePicker]);

  const pricedProducts = useMemo(() => products.filter((p) => p.hasPrice), [products]);

  const effectiveSelectedProducts = useMemo(() => {
    const validMap = new Map(pricedProducts.map((p) => [p.id, p]));
    return selectedProductIds
      .map((id) => validMap.get(id))
      .filter((p): p is ProductDetail => Boolean(p))
      .slice(0, MAX_OVERVIEW_PRODUCTS);
  }, [pricedProducts, selectedProductIds]);

  const effectiveSelectedIds = useMemo(
    () => effectiveSelectedProducts.map((p) => p.id),
    [effectiveSelectedProducts],
  );

  const filteredPickerProducts = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    if (!q) return pricedProducts;
    return pricedProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.subcategory && p.subcategory.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q)),
    );
  }, [pricedProducts, pickerQuery]);

  const toggleSelectedProduct = (id: string) => {
    setSelectedProductIds((prev) => {
      const validSet = new Set(pricedProducts.map((p) => p.id));
      const cleanPrev = prev.filter((item) => validSet.has(item));
      if (cleanPrev.includes(id)) {
        return cleanPrev.filter((item) => item !== id);
      }
      if (cleanPrev.length >= MAX_OVERVIEW_PRODUCTS) {
        return cleanPrev;
      }
      return [...cleanPrev, id];
    });
  };

  const marginCardProducts = useMemo(() => {
    if (effectiveSelectedProducts.length > 0) return effectiveSelectedProducts;
    return pricedProducts.slice(0, 6);
  }, [effectiveSelectedProducts, pricedProducts]);

  const categoryChartData = useMemo(() => {
    if (!dashboard) return [];
    return dashboard.byCategory.map((c) => ({
      name: c.name.length > 16 ? `${c.name.slice(0, 14)}…` : c.name,
      fullName: c.name,
      avg12mPct: Number(c.avg12mPct.toFixed(2)),
      avgMomPct: Number(c.avgMomPct.toFixed(2)),
    }));
  }, [dashboard]);

  const topRisersChartData = useMemo(() => {
    if (!dashboard) return [];
    return dashboard.top12mRisers.slice(0, 8).map((item) => ({
      name: item.name.length > 20 ? `${item.name.slice(0, 18)}…` : item.name,
      fullName: item.name,
      trailing12mPct: Number(item.trailing12mPct.toFixed(2)),
      categoryName: item.category_name,
    }));
  }, [dashboard]);

  const productMarginChartData = useMemo(() => {
    const selectedWithCost = effectiveSelectedProducts.filter((p) => p.hasPrice && p.hasCost);
    const source =
      selectedWithCost.length > 0
        ? selectedWithCost
        : [...products]
            .filter((p) => p.hasPrice && p.hasCost)
            .sort((a, b) => {
              if (a.belowTarget !== b.belowTarget) return a.belowTarget ? -1 : 1;
              return a.grossMarginPct - b.grossMarginPct;
            })
            .slice(0, 10);
    return source.map((p) => ({
      name: p.name.length > 17 ? `${p.name.slice(0, 15)}…` : p.name,
      fullName: p.name,
      marginPct: Number(p.grossMarginPct.toFixed(1)),
      targetPct: Number(p.target_margin_pct.toFixed(1)),
      cost: Number(p.totalCmv.toFixed(2)),
      price: Number(p.selling_price.toFixed(2)),
    }));
  }, [effectiveSelectedProducts, products]);

  if (loading || !dashboard) {
    return (
      <div className="space-y-6">
        <div className="h-9 w-72 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
          <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
        </div>
      </div>
    );
  }

  const { kpis, monthlySeries, cmvMonthlySeries, byCategory, top12mRisers, insights, latestMonth } =
    dashboard;
  const hasCmvData = (cmvMonthlySeries[cmvMonthlySeries.length - 1]?.cmvCount ?? 0) > 0;
  const hasAnyCmvHistory = cmvMonthlySeries.some((pt) => pt.costedCount > 0 || pt.priceCount > 0);

  const chartTabs: Array<{
    id: OverviewChartTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    targetTab: ActiveTab;
    targetLabel: string;
  }> = [
    {
      id: 'custos',
      label: 'Custos & Inflação',
      icon: BarChart3,
      targetTab: 'cost-charts',
      targetLabel: 'Gráficos de Custos',
    },
    {
      id: 'cmv',
      label: 'CMV & Precificação',
      icon: PieChart,
      targetTab: 'recipes-charts',
      targetLabel: 'Gráficos de CMV',
    },
    {
      id: 'categorias',
      label: 'Categorias & Altas 12M',
      icon: Layers,
      targetTab: 'cost-charts',
      targetLabel: 'Comparar Insumos',
    },
    {
      id: 'produtos',
      label: 'Produtos & Margens',
      icon: Tag,
      targetTab: 'recipes-charts',
      targetLabel: 'Analisar Produtos',
    },
  ];

  const activeTabMeta = chartTabs.find((t) => t.id === chartTab) || chartTabs[0];

  return (
    <div className="space-y-7">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Building2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {store?.name || 'Loja Matriz'}
            </span>
            {store && (
              <>
                <span>·</span>
                <span>{STORE_TYPE_LABELS[store.type]}</span>
                <span>·</span>
                <span className="font-mono">{store.code}</span>
              </>
            )}
            <span>·</span>
            <span>Competência {formatMonthShort(latestMonth)}</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Visão Geral — Custos, Inflação e CMV
          </h1>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onExportExcel}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            Exportar Excel
          </button>
          <button
            type="button"
            onClick={onExportPdf}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 whitespace-nowrap"
          >
            <FileText className="w-4 h-4" />
            Relatório PDF
          </button>
        </div>
      </div>

      {/* Executive KPI Strip (5 core metrics covering Costs + CMV + Margin + Insights) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Variação mensal vs. mês anterior
          </p>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                kpis.momInflationPct > 2.5
                  ? 'text-red-700 dark:text-red-400'
                  : kpis.momInflationPct < 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {formatPercentSigned(kpis.momInflationPct)}
            </span>
            {kpis.momInflationPct >= 0 ? (
              <TrendingUp className="w-4 h-4 text-red-600 dark:text-red-400" />
            ) : (
              <TrendingDown className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            )}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            Acumulado desde o mês-base:{' '}
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
              {formatPercentSigned(kpis.trailing12mInflationPct)}
            </span>
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            CMV Médio do Cardápio
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {hasCmvData ? `${kpis.avgCmvPct.toFixed(1).replace('.', ',')}%` : '—'}
            </span>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            {kpis.pricedProductsCount} cotados de {products.length} no cardápio
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Margem calculada média
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                kpis.productsBelowMargin > 0
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {hasCmvData ? `${kpis.avgMarginPct.toFixed(1).replace('.', ',')}%` : '—'}
            </span>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            {!hasCmvData
              ? 'Cadastre custo e preço para calcular'
              : kpis.productsBelowMargin > 0
                ? `${kpis.productsBelowMargin} abaixo da meta`
                : 'Todos dentro da meta'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Insumos cotados
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {kpis.trackedIngredients - kpis.unpricedIngredients}
            </span>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            de {kpis.trackedIngredients} ingredientes monitorados
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Insumos Acima do Limite
          </p>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-2xl font-bold font-mono tabular-nums ${
                kpis.outlierIngredientsCount > 0
                  ? 'text-red-700 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {kpis.outlierIngredientsCount}
            </span>
            <span className="text-xs text-slate-400 font-mono">/ {kpis.trackedIngredients}</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('insights')}
            className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
          >
            Ver insights
            <ArrowUpRight className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Tabbed Analytics Card: 4 sections × 2 charts each */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div
            role="tablist"
            aria-label="Seções de gráficos da Visão Geral"
            className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 p-1"
          >
            {chartTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = chartTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setChartTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-emerald-700 dark:text-emerald-400' : ''}`} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onNavigate(activeTabMeta.targetTab)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0 self-start lg:self-auto"
          >
            <span>{activeTabMeta.targetLabel}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {chartTab === 'custos' && (
          <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="p-6">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Aumento médio acumulado dos insumos (%)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  0% = mês-base ({monthlySeries[0]?.label || '—'}); cada insumo cotado tem peso igual.
                </p>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={monthlySeries} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="ovCostGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#047857" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#047857" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis
                      domain={['auto', 'auto']}
                      tickFormatter={(value) => `${value}%`}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <ReferenceLine y={0} stroke="#64748b" strokeDasharray="4 4" strokeOpacity={0.5} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '0.5rem',
                        border: '1px solid #cbd5e1',
                        fontSize: '12px',
                        backgroundColor: '#ffffff',
                        color: '#0f172a',
                      }}
                      formatter={(value: unknown) => [
                        formatPercentSigned(Number(value)),
                        'Aumento desde o mês-base',
                      ]}
                    />
                    <Area
                      type="monotone"
                      dataKey="accumPct"
                      stroke="#047857"
                      strokeWidth={2.2}
                      fill="url(#ovCostGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="p-6">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Variação mensal dos insumos vs. mês anterior (%)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Variação média mês a mês; barras vermelhas indicam alta de preço e verdes indicam alívio.
                </p>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlySeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis
                      tickFormatter={(v) => `${v}%`}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <ReferenceLine y={0} stroke="#64748b" strokeOpacity={0.5} />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '0.5rem',
                        border: '1px solid #cbd5e1',
                        fontSize: '12px',
                        backgroundColor: '#ffffff',
                        color: '#0f172a',
                      }}
                      formatter={(value: unknown) => [formatPercentSigned(Number(value)), 'Variação do Mês']}
                    />
                    <Bar dataKey="momPct" radius={[4, 4, 0, 0]}>
                      {monthlySeries.map((entry, idx) => (
                        <Cell
                          key={idx}
                          fill={entry.momPct > 0 ? '#dc2626' : '#047857'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {chartTab === 'cmv' && (
          <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="p-6">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Trajetória Mensal de CMV (%) vs Margem (%)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Consolidado dos últimos meses; a margem usa o preço cadastrado, não vendas realizadas.
                </p>
              </div>
              {hasCmvData ? (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={cmvMonthlySeries} margin={{ top: 4, right: 12, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                      <Legend
                        verticalAlign="top"
                        align="right"
                        height={28}
                        formatter={(v) => (v === 'avgMarginPct' ? 'Margem Média (%)' : 'CMV Médio (%)')}
                        wrapperStyle={{ fontSize: '11px', paddingBottom: '4px' }}
                      />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis
                        domain={[0, 100]}
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '0.5rem',
                          border: '1px solid #cbd5e1',
                          fontSize: '12px',
                          backgroundColor: '#ffffff',
                          color: '#0f172a',
                        }}
                        formatter={(value: unknown, name: unknown) => [
                          `${Number(value).toFixed(1).replace('.', ',')}%`,
                          name === 'avgMarginPct' ? 'Margem Média' : 'CMV Médio',
                        ]}
                      />
                      <Line
                        type="monotone"
                        dataKey="avgMarginPct"
                        stroke="#047857"
                        strokeWidth={2.2}
                        dot={{ r: 2.5 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="avgCmvPct"
                        stroke="#d97706"
                        strokeWidth={2.2}
                        dot={{ r: 2.5 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-72 flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  <p>Cadastre preços de venda na Projeção CMV para visualizar a trajetória de CMV e margem.</p>
                  <button
                    type="button"
                    onClick={() => onNavigate('recipes')}
                    className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    Ir para Receitas &amp; CMV
                  </button>
                </div>
              )}
            </div>

            <div className="p-6">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Custo Médio Efetivo vs Preço Médio Cadastrado (R$)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Evolução em reais do custo unitário médio frente ao preço médio do cardápio.
                </p>
              </div>
              {hasAnyCmvHistory ? (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={cmvMonthlySeries} margin={{ top: 4, right: 12, left: -4, bottom: 0 }}>
                      <defs>
                        <linearGradient id="ovCmvPriceGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#047857" stopOpacity={0.2} />
                          <stop offset="95%" stopColor="#047857" stopOpacity={0.01} />
                        </linearGradient>
                        <linearGradient id="ovCmvCostGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#dc2626" stopOpacity={0.18} />
                          <stop offset="95%" stopColor="#dc2626" stopOpacity={0.01} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                      <Legend
                        verticalAlign="top"
                        align="right"
                        height={28}
                        formatter={(v) => (v === 'avgSellingPrice' ? 'Preço Cadastrado' : 'Custo Efetivo')}
                        wrapperStyle={{ fontSize: '11px', paddingBottom: '4px' }}
                      />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis
                        tickFormatter={(v) => `R$${v}`}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '0.5rem',
                          border: '1px solid #cbd5e1',
                          fontSize: '12px',
                          backgroundColor: '#ffffff',
                          color: '#0f172a',
                        }}
                        formatter={(value: unknown, key: unknown) => [
                          formatCurrencyBRL(Number(value)),
                          key === 'avgSellingPrice' ? 'Preço Médio' : 'Custo Médio',
                        ]}
                      />
                      <Area
                        type="monotone"
                        dataKey="avgSellingPrice"
                        stroke="#047857"
                        strokeWidth={2.2}
                        fill="url(#ovCmvPriceGrad)"
                      />
                      <Area
                        type="monotone"
                        dataKey="avgCost"
                        stroke="#dc2626"
                        strokeWidth={2.2}
                        fill="url(#ovCmvCostGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-72 flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Sem histórico de custo ou preço suficiente para comparar valores unitários.
                </div>
              )}
            </div>
          </div>
        )}

        {chartTab === 'categorias' && (
          <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="p-6">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Inflação por Categoria — 12 Meses vs Mês Atual (%)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Pressão de custos por grupo de insumos no acumulado de 12 meses e no último mês.
                </p>
              </div>
              {categoryChartData.length > 0 ? (
                <div className="h-76 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={categoryChartData} margin={{ top: 4, right: 12, left: 4, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                      <Legend
                        verticalAlign="top"
                        align="right"
                        height={28}
                        iconType="square"
                        formatter={(v) => (v === 'avg12mPct' ? 'Acumulado 12M (%)' : 'Último Mês (%)')}
                        wrapperStyle={{ fontSize: '11px', paddingBottom: '4px' }}
                      />
                      <XAxis
                        dataKey="name"
                        angle={-22}
                        textAnchor="end"
                        interval={0}
                        height={66}
                        dy={4}
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        width={42}
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <ReferenceLine y={0} stroke="#64748b" strokeOpacity={0.5} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '0.5rem',
                          border: '1px solid #cbd5e1',
                          fontSize: '12px',
                          backgroundColor: '#ffffff',
                          color: '#0f172a',
                        }}
                        labelFormatter={(_label, payload) =>
                          payload?.[0]?.payload?.fullName || String(_label ?? '')
                        }
                        formatter={(value: unknown, key: unknown) => [
                          formatPercentSigned(Number(value)),
                          key === 'avg12mPct' ? 'Acumulado 12M' : 'Último Mês',
                        ]}
                      />
                      <Bar dataKey="avg12mPct" fill="#047857" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="avgMomPct" fill="#2563eb" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-72 flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Nenhuma categoria com insumos cotados ainda.
                </div>
              )}
            </div>

            <div className="p-6">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Ranking de Maiores Altas em 12 Meses (%)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Os 8 insumos com maior variação acumulada positiva nos últimos 12 meses.
                </p>
              </div>
              {topRisersChartData.length > 0 ? (
                <div className="h-76 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      layout="vertical"
                      data={topRisersChartData}
                      margin={{ top: 4, right: 18, left: 6, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} horizontal={false} />
                      <XAxis
                        type="number"
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={132}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '0.5rem',
                          border: '1px solid #cbd5e1',
                          fontSize: '12px',
                          backgroundColor: '#ffffff',
                          color: '#0f172a',
                        }}
                        labelFormatter={(_label, payload) =>
                          payload?.[0]?.payload?.fullName || String(_label ?? '')
                        }
                        formatter={(value: unknown) => [
                          formatPercentSigned(Number(value)),
                          'Alta em 12M',
                        ]}
                      />
                      <Bar dataKey="trailing12mPct" fill="#dc2626" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-72 flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Sem insumos com variação positiva no período.
                </div>
              )}
            </div>
          </div>
        )}

        {chartTab === 'produtos' && (
          <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="p-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {effectiveSelectedProducts.length > 0
                      ? 'Produtos Selecionados — Margem Atual vs Meta (%)'
                      : 'Produtos em Atenção — Margem Atual vs Meta (%)'}
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {effectiveSelectedProducts.length > 0
                      ? `Exibindo ${productMarginChartData.length} produto(s) selecionado(s) manualmente.`
                      : 'Prioriza os itens abaixo da meta ou com menor margem calculada (até 10 itens).'}
                  </p>
                </div>

                {pricedProducts.length > 0 && (
                  <div ref={chartPickerRef} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setActivePicker((prev) => (prev === 'chart' ? null : 'chart'))
                      }
                      aria-expanded={activePicker === 'chart'}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        effectiveSelectedIds.length > 0
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>
                        Selecionar ({effectiveSelectedIds.length}/{MAX_OVERVIEW_PRODUCTS})
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                    </button>

                    {activePicker === 'chart' && (
                      <div className="absolute right-0 mt-2 w-80 sm:w-96 z-30 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-3">
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            autoFocus
                            value={pickerQuery}
                            onChange={(e) => setPickerQuery(e.target.value)}
                            placeholder="Escreva o nome do produto..."
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-8 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none"
                          />
                          {pickerQuery && (
                            <button
                              type="button"
                              onClick={() => setPickerQuery('')}
                              aria-label="Limpar busca"
                              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="mt-2 flex items-center justify-between px-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-mono tabular-nums">
                            Selecionados: {effectiveSelectedIds.length}/{MAX_OVERVIEW_PRODUCTS}
                          </span>
                          {effectiveSelectedIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedProductIds([])}
                              className="font-medium text-red-600 dark:text-red-400 hover:underline whitespace-nowrap"
                            >
                              Limpar seleção
                            </button>
                          )}
                        </div>
                        <div className="mt-2 max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                          {filteredPickerProducts.length === 0 ? (
                            <div className="px-3 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                              Nenhum produto cotado encontrado para &ldquo;{pickerQuery}&rdquo;.
                            </div>
                          ) : (
                            filteredPickerProducts.map((p) => {
                              const isSelected = effectiveSelectedIds.includes(p.id);
                              const isLimitReached =
                                !isSelected && effectiveSelectedIds.length >= MAX_OVERVIEW_PRODUCTS;
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  disabled={isLimitReached}
                                  onClick={() => toggleSelectedProduct(p.id)}
                                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 text-left text-xs transition-colors ${
                                    isSelected
                                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 text-slate-900 dark:text-slate-100'
                                      : isLimitReached
                                        ? 'opacity-45 cursor-not-allowed text-slate-400 dark:text-slate-500'
                                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                        isSelected
                                          ? 'border-emerald-600 bg-emerald-600 text-white'
                                          : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                                      }`}
                                    >
                                      {isSelected && <Check className="w-3 h-3" />}
                                    </span>
                                    <div className="min-w-0">
                                      <div className="font-medium truncate">{p.name}</div>
                                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                        {p.category}
                                      </div>
                                    </div>
                                  </div>
                                  <span
                                    className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 ${
                                      p.belowTarget
                                        ? 'text-red-700 dark:text-red-400'
                                        : 'text-emerald-700 dark:text-emerald-400'
                                    }`}
                                  >
                                    {p.grossMarginPct.toFixed(1).replace('.', ',')}%
                                  </span>
                                </button>
                              );
                            })
                          )}
                        </div>
                        <div className="mt-2.5 flex items-center justify-end">
                          <button
                            type="button"
                            onClick={() => setActivePicker(null)}
                            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 whitespace-nowrap"
                          >
                            Concluir
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
              {productMarginChartData.length > 0 ? (
                <div className="h-76 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={productMarginChartData} margin={{ top: 4, right: 12, left: 8, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                      <Legend
                        verticalAlign="top"
                        align="right"
                        height={28}
                        iconType="square"
                        formatter={(v) => (v === 'marginPct' ? 'Margem Atual (%)' : 'Meta (%)')}
                        wrapperStyle={{ fontSize: '11px', paddingBottom: '4px' }}
                      />
                      <XAxis
                        dataKey="name"
                        angle={-24}
                        textAnchor="end"
                        interval={0}
                        height={72}
                        dy={4}
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        width={42}
                        domain={[0, 100]}
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '0.5rem',
                          border: '1px solid #cbd5e1',
                          fontSize: '12px',
                          backgroundColor: '#ffffff',
                          color: '#0f172a',
                        }}
                        labelFormatter={(_label, payload) =>
                          payload?.[0]?.payload?.fullName || String(_label ?? '')
                        }
                        formatter={(value: unknown, key: unknown) => [
                          `${Number(value).toFixed(1).replace('.', ',')}%`,
                          key === 'marginPct' ? 'Margem Atual' : 'Meta Definida',
                        ]}
                      />
                      <Bar dataKey="marginPct" fill="#047857" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="targetPct" fill="#94a3b8" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-72 flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  <p>Nenhum produto com preço de venda e custo cadastrados ainda.</p>
                  <button
                    type="button"
                    onClick={() => onNavigate('recipes')}
                    className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    Cadastrar preços em Receitas &amp; CMV
                  </button>
                </div>
              )}
            </div>

            <div className="p-6">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Custo Unitário vs Preço de Venda (R$)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Comparação direta em reais para os mesmos produtos exibidos ao lado.
                </p>
              </div>
              {productMarginChartData.length > 0 ? (
                <div className="h-76 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={productMarginChartData} margin={{ top: 4, right: 12, left: 8, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                      <Legend
                        verticalAlign="top"
                        align="right"
                        height={28}
                        iconType="square"
                        formatter={(v) => (v === 'price' ? 'Preço de Venda (R$)' : 'Custo Unitário (R$)')}
                        wrapperStyle={{ fontSize: '11px', paddingBottom: '4px' }}
                      />
                      <XAxis
                        dataKey="name"
                        angle={-24}
                        textAnchor="end"
                        interval={0}
                        height={72}
                        dy={4}
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        width={52}
                        tickFormatter={(v) => `R$${v}`}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '0.5rem',
                          border: '1px solid #cbd5e1',
                          fontSize: '12px',
                          backgroundColor: '#ffffff',
                          color: '#0f172a',
                        }}
                        labelFormatter={(_label, payload) =>
                          payload?.[0]?.payload?.fullName || String(_label ?? '')
                        }
                        formatter={(value: unknown, key: unknown) => [
                          formatCurrencyBRL(Number(value)),
                          key === 'price' ? 'Preço Cadastrado' : 'Custo Unitário',
                        ]}
                      />
                      <Bar dataKey="price" fill="#047857" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="cost" fill="#d97706" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-72 flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Cadastre preços de venda para comparar custo versus preço unitário.
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Automatic Data Insights Strip */}
      {insights.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Insights Automáticos da Operação
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('insights')}
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
            >
              Painel completo de Insights
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {insights.slice(0, 3).map((ins) => (
              <div
                key={ins.id}
                className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[11px] font-semibold uppercase tracking-wide ${
                        ins.severity === 'critico'
                          ? 'text-red-700 dark:text-red-400'
                          : ins.severity === 'atencao'
                            ? 'text-amber-700 dark:text-amber-400'
                            : ins.severity === 'positivo'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {ins.severity === 'critico'
                        ? 'Atenção crítica'
                        : ins.severity === 'atencao'
                          ? 'Pressão de custo'
                          : ins.severity === 'positivo'
                            ? 'Alívio de custo'
                            : 'Informativo'}
                    </span>
                    <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {ins.metricLabel}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {ins.title}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {ins.detail}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate(ins.targetTab)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline self-start"
                >
                  Explorar dados
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bottom Data Tables: Categories + Top 12M Risers + Product CMV Snapshot */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Variação por Categoria
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('spreadsheet')}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              Abrir planilha
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500">
                  <th className="py-2 pr-2">Categoria</th>
                  <th className="py-2 px-2 text-right">Itens</th>
                  <th className="py-2 px-2 text-right">Mês</th>
                  <th className="py-2 pl-2 text-right">12M</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {byCategory.map((cat) => (
                  <tr key={cat.id}>
                    <td className="py-2 pr-2 font-medium text-slate-800 dark:text-slate-200">
                      {cat.name}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-500">
                      {cat.ingredientCount}
                    </td>
                    <td
                      className={`py-2 px-2 text-right font-mono tabular-nums font-medium ${
                        cat.avgMomPct > cat.thresholdPct
                          ? 'text-red-700 dark:text-red-400'
                          : cat.avgMomPct < 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {formatPercentSigned(cat.avgMomPct)}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatPercentSigned(cat.avg12mPct)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Maiores Altas (12 Meses)
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('cost-charts')}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              Comparar
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500">
                  <th className="py-2 pr-2">Ingrediente</th>
                  <th className="py-2 px-2 text-right">Atual</th>
                  <th className="py-2 pl-2 text-right">12M</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {top12mRisers.slice(0, 7).map((item) => (
                  <tr key={item.id}>
                    <td className="py-2 pr-2">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[165px]">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-slate-500">{item.category_name}</div>
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      {item.currentPrice !== null ? formatCurrencyBRL(item.currentPrice) : '—'}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono tabular-nums font-semibold text-red-700 dark:text-red-400 whitespace-nowrap">
                      {formatPercentSigned(item.trailing12mPct)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Margem dos Produtos
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('recipes')}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
            >
              Projeção CMV
            </button>
          </div>

          <div className="mt-2 mb-3 flex items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {effectiveSelectedProducts.length > 0
                ? `${effectiveSelectedProducts.length} selecionado(s)`
                : `Exibindo ${Math.min(6, pricedProducts.length)} de ${pricedProducts.length} cotados`}
            </p>
            {pricedProducts.length > 0 && (
              <div ref={cardPickerRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setActivePicker((prev) => (prev === 'card' ? null : 'card'))
                  }
                  aria-expanded={activePicker === 'card'}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    effectiveSelectedIds.length > 0
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span>
                    Selecionar ({effectiveSelectedIds.length}/{MAX_OVERVIEW_PRODUCTS})
                  </span>
                </button>

                {activePicker === 'card' && (
                  <div className="absolute right-0 mt-2 w-80 z-30 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl p-3">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        autoFocus
                        value={pickerQuery}
                        onChange={(e) => setPickerQuery(e.target.value)}
                        placeholder="Escreva o nome do produto..."
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-8 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white dark:focus:bg-slate-900 focus:outline-none"
                      />
                      {pickerQuery && (
                        <button
                          type="button"
                          onClick={() => setPickerQuery('')}
                          aria-label="Limpar busca"
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="mt-2 flex items-center justify-between px-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums">
                        Selecionados: {effectiveSelectedIds.length}/{MAX_OVERVIEW_PRODUCTS}
                      </span>
                      {effectiveSelectedIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedProductIds([])}
                          className="font-medium text-red-600 dark:text-red-400 hover:underline whitespace-nowrap"
                        >
                          Limpar
                        </button>
                      )}
                    </div>

                    <div className="mt-2 max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                      {filteredPickerProducts.length === 0 ? (
                        <div className="px-3 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                          Nenhum produto cotado encontrado para &ldquo;{pickerQuery}&rdquo;.
                        </div>
                      ) : (
                        filteredPickerProducts.map((p) => {
                          const isSelected = effectiveSelectedIds.includes(p.id);
                          const isLimitReached =
                            !isSelected && effectiveSelectedIds.length >= MAX_OVERVIEW_PRODUCTS;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              disabled={isLimitReached}
                              onClick={() => toggleSelectedProduct(p.id)}
                              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 text-left text-xs transition-colors ${
                                isSelected
                                  ? 'bg-emerald-50/70 dark:bg-emerald-950/30 text-slate-900 dark:text-slate-100'
                                  : isLimitReached
                                    ? 'opacity-45 cursor-not-allowed text-slate-400 dark:text-slate-500'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                    isSelected
                                      ? 'border-emerald-600 bg-emerald-600 text-white'
                                      : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                                  }`}
                                >
                                  {isSelected && <Check className="w-3 h-3" />}
                                </span>
                                <div className="min-w-0">
                                  <div className="font-medium truncate">{p.name}</div>
                                  <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                    {p.category}
                                  </div>
                                </div>
                              </div>
                              <span
                                className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 ${
                                  p.belowTarget
                                    ? 'text-red-700 dark:text-red-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {p.grossMarginPct.toFixed(1).replace('.', ',')}%
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>

                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {effectiveSelectedIds.length >= MAX_OVERVIEW_PRODUCTS
                          ? 'Limite de 10 produtos atingido.'
                          : 'Marque até 10 itens.'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActivePicker(null)}
                        className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 whitespace-nowrap"
                      >
                        Concluir
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {effectiveSelectedProducts.length > 0 && (
            <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>Mostrando apenas os produtos selecionados</span>
              <button
                type="button"
                onClick={() => setSelectedProductIds([])}
                className="font-medium text-red-600 dark:text-red-400 hover:underline whitespace-nowrap"
              >
                Limpar filtro
              </button>
            </div>
          )}

          {pricedProducts.length === 0 ? (
            <p className="text-xs text-slate-500 py-6">
              Nenhum produto com preço de venda cotado nesta loja ainda.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {marginCardProducts.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {p.name}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      CMV {p.cmvPct.toFixed(1).replace('.', ',')}% · Venda {formatCurrencyBRL(p.selling_price)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                        p.belowTarget
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {p.grossMarginPct.toFixed(1).replace('.', ',')}%
                    </span>
                    {effectiveSelectedIds.includes(p.id) && (
                      <button
                        type="button"
                        onClick={() => toggleSelectedProduct(p.id)}
                        aria-label={`Remover ${p.name} da seleção`}
                        title={`Remover ${p.name}`}
                        className="p-0.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
