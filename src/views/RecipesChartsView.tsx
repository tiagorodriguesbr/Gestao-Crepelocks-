import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { ArrowRight, Check, ChevronDown, Search, SlidersHorizontal, X } from 'lucide-react';
import { formatCurrencyBRL, formatMonthShort, formatPercentSigned } from '../lib/api';
import { MENU_CATEGORY_NAMES } from '../lib/menuCatalog';
import type {
  ActiveTab,
  CmvMonthlySeriesPoint,
  ProductDetail,
  StoreDoc,
} from '../types';

const MAX_COMPARE_PRODUCTS = 10;

interface RecipesChartsViewProps {
  store: StoreDoc | null;
  months: string[];
  products: ProductDetail[];
  cmvMonthlySeries: CmvMonthlySeriesPoint[];
  loading: boolean;
  onNavigate: (tab: ActiveTab) => void;
}

export const RecipesChartsView: React.FC<RecipesChartsViewProps> = ({
  store,
  months,
  products,
  cmvMonthlySeries,
  loading,
  onNavigate,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedProductId, setSelectedProductId] = useState<string>('all');
  const [selectedCompareIds, setSelectedCompareIds] = useState<string[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const pickerContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!pickerOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        pickerContainerRef.current &&
        !pickerContainerRef.current.contains(event.target as Node)
      ) {
        setPickerOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [pickerOpen]);

  const categoryProducts = useMemo(() => {
    if (selectedCategory === 'all') return products;
    return products.filter((p) => p.category === selectedCategory);
  }, [products, selectedCategory]);

  const costedCategoryProducts = useMemo(
    () => categoryProducts.filter((p) => Object.values(p.monthly).some((cell) => cell.hasCost)),
    [categoryProducts],
  );

  const pricedCategoryProducts = useMemo(
    () => categoryProducts.filter((p) => p.hasPrice && p.hasCost),
    [categoryProducts],
  );

  const selectedProduct = useMemo(
    () => categoryProducts.find((p) => p.id === selectedProductId) || null,
    [categoryProducts, selectedProductId],
  );

  const activeSeries = useMemo(() => {
    if (selectedProduct) {
      return months.map((ym) => {
        const cell = selectedProduct.monthly[ym];
        const cost = cell?.effectiveCost ?? 0;
        const price = cell?.sellingPrice ?? selectedProduct.selling_price;
        return {
          label: formatMonthShort(ym),
          cost,
          price,
          cmvPct: cell?.cmvPct ?? 0,
          marginPct: cell?.marginPct ?? 0,
        };
      });
    }

    if (selectedCategory === 'all') {
      return cmvMonthlySeries.map((pt) => ({
        label: pt.label,
        cost: pt.avgCost,
        price: pt.avgSellingPrice,
        cmvPct: pt.avgCmvPct,
        marginPct: pt.avgMarginPct,
      }));
    }

    // Category-scoped monthly average across costed and priced items
    return months.map((ym) => {
      let sumCost = 0;
      let sumPrice = 0;
      let sumCmv = 0;
      let sumMargin = 0;
      let costCount = 0;
      let priceCount = 0;
      let cmvCount = 0;

      for (const p of categoryProducts) {
        const cell = p.monthly[ym];
        if (!cell) continue;
        if (cell.hasCost) {
          costCount++;
          sumCost += cell.effectiveCost;
        }
        if (cell.hasPrice) {
          priceCount++;
          sumPrice += cell.sellingPrice;
        }
        if (cell.hasCost && cell.hasPrice) {
          cmvCount++;
          sumCmv += cell.cmvPct;
          sumMargin += cell.marginPct;
        }
      }

      if (costCount === 0 && priceCount === 0) {
        return {
          label: formatMonthShort(ym),
          cost: 0,
          price: 0,
          cmvPct: 0,
          marginPct: 0,
        };
      }

      return {
        label: formatMonthShort(ym),
        cost: costCount > 0 ? Number((sumCost / costCount).toFixed(2)) : 0,
        price: priceCount > 0 ? Number((sumPrice / priceCount).toFixed(2)) : 0,
        cmvPct: cmvCount > 0 ? Number((sumCmv / cmvCount).toFixed(2)) : 0,
        marginPct: cmvCount > 0 ? Number((sumMargin / cmvCount).toFixed(2)) : 0,
      };
    });
  }, [selectedProduct, selectedCategory, categoryProducts, cmvMonthlySeries, months]);

  const costVariationSeries = useMemo(
    () =>
      activeSeries.map((point, index) => {
        const previousCost = activeSeries[index - 1]?.cost ?? 0;
        const costChangePct =
          index > 0 && previousCost > 0 && point.cost > 0
            ? Number((((point.cost - previousCost) / previousCost) * 100).toFixed(2))
            : null;
        return { ...point, costChangePct };
      }),
    [activeSeries],
  );

  const effectiveCompareProducts = useMemo(() => {
    const validMap = new Map(pricedCategoryProducts.map((p) => [p.id, p]));
    return selectedCompareIds
      .map((id) => validMap.get(id))
      .filter((p): p is ProductDetail => Boolean(p))
      .slice(0, MAX_COMPARE_PRODUCTS);
  }, [pricedCategoryProducts, selectedCompareIds]);

  const effectiveCompareIds = useMemo(
    () => effectiveCompareProducts.map((p) => p.id),
    [effectiveCompareProducts],
  );

  const filteredPickerProducts = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    if (!q) return pricedCategoryProducts;
    return pricedCategoryProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.subcategory && p.subcategory.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q)),
    );
  }, [pricedCategoryProducts, pickerQuery]);

  const toggleCompareProduct = (id: string) => {
    setSelectedCompareIds((prev) => {
      const validSet = new Set(pricedCategoryProducts.map((p) => p.id));
      const cleanPrev = prev.filter((item) => validSet.has(item));
      if (cleanPrev.includes(id)) {
        return cleanPrev.filter((item) => item !== id);
      }
      if (cleanPrev.length >= MAX_COMPARE_PRODUCTS) {
        return cleanPrev;
      }
      return [...cleanPrev, id];
    });
  };

  const marginComparisonData = useMemo(() => {
    const source =
      effectiveCompareProducts.length > 0
        ? effectiveCompareProducts
        : pricedCategoryProducts.slice(0, 8);
    return source.map((p) => ({
      name: p.name.length > 19 ? `${p.name.slice(0, 17)}…` : p.name,
      fullName: p.name,
      marginPct: p.grossMarginPct,
      targetPct: p.target_margin_pct,
      cmvPct: p.cmvPct,
    }));
  }, [effectiveCompareProducts, pricedCategoryProducts]);

  const latestPoint = activeSeries[activeSeries.length - 1];
  const latestMonth = months[months.length - 1];
  const latestCmvPoint = cmvMonthlySeries[cmvMonthlySeries.length - 1];
  const hasPriceData = selectedProduct
    ? selectedProduct.hasPrice
    : selectedCategory === 'all'
      ? (latestCmvPoint?.priceCount ?? 0) > 0
      : categoryProducts.some((product) => product.monthly[latestMonth]?.hasPrice);
  const hasCostHistory = selectedProduct
    ? Object.values(selectedProduct.monthly).some((cell) => cell.hasCost)
    : costedCategoryProducts.length > 0;
  const hasCurrentCost = selectedProduct
    ? selectedProduct.hasCost
    : selectedCategory === 'all'
      ? (latestCmvPoint?.costedCount ?? 0) > 0
      : categoryProducts.some((product) => product.monthly[latestMonth]?.hasCost);
  const hasCmvData = selectedProduct
    ? Object.values(selectedProduct.monthly).some((cell) => cell.hasPrice && cell.hasCost)
    : selectedCategory === 'all'
      ? (latestCmvPoint?.cmvCount ?? 0) > 0
      : categoryProducts.some((product) => {
          const cell = product.monthly[latestMonth];
          return cell?.hasPrice && cell.hasCost;
        });

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-64 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-7">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {store?.name || 'Loja'} · Evolução mensal de custos e CMV ({costedCategoryProducts.length} com custo de {categoryProducts.length}) — preços cadastrados são referências, não vendas realizadas.
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Gráficos de Receitas &amp; CMV
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="Filtrar por categoria do cardápio"
            value={selectedCategory}
            onChange={(e) => {
              setSelectedCategory(e.target.value);
              setSelectedProductId('all');
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-emerald-600 focus:outline-none"
          >
            <option value="all">Todas as Abas ({products.length})</option>
            {MENU_CATEGORY_NAMES.map((cat) => {
              const cnt = products.filter((p) => p.category === cat).length;
              return (
                <option key={cat} value={cat}>
                  {cat} ({cnt})
                </option>
              );
            })}
          </select>
          <select
            aria-label="Selecionar produto para análise"
            value={selectedProductId}
            onChange={(e) => setSelectedProductId(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 focus:border-emerald-600 focus:outline-none max-w-[260px]"
          >
            <option value="all">
              Consolidado — {selectedCategory === 'all' ? 'Cardápio Cotado' : selectedCategory} ({pricedCategoryProducts.length})
            </option>
            {categoryProducts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} {p.hasPrice ? '' : '(sem preço)'}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onNavigate('recipes')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Editar Projeção CMV
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {costedCategoryProducts.length === 0 && !selectedProduct ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Nenhum item com custo calculado em{' '}
            <strong>{selectedCategory === 'all' ? 'toda a loja' : selectedCategory}</strong> ainda.
          </p>
          <p className="text-xs text-slate-500">
            Vincule uma ficha técnica ou informe um custo manual para liberar os gráficos de custo.
          </p>
        </div>
      ) : (
        <>
          {/* Focused KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {selectedProduct ? 'Custo Atual (un)' : 'Custo Médio (un)'}
              </p>
              <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {hasCurrentCost ? formatCurrencyBRL(latestPoint?.cost ?? 0) : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {selectedProduct ? 'Preço cadastrado (un)' : 'Preço médio cadastrado (un)'}
              </p>
              <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {hasPriceData ? formatCurrencyBRL(latestPoint?.price ?? 0) : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">CMV Atual (%)</p>
              <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {hasCmvData ? `${(latestPoint?.cmvPct ?? 0).toFixed(1).replace('.', ',')}%` : '—'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Margem calculada (%)
              </p>
              <p
                className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
                  selectedProduct && selectedProduct.belowTarget
                    ? 'text-red-700 dark:text-red-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {hasCmvData ? `${(latestPoint?.marginPct ?? 0).toFixed(1).replace('.', ',')}%` : '—'}
              </p>
            </div>
          </div>

          {/* Row 1: Monthly Cost vs Selling Price + Monthly CMV% vs Margin% */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Custo Efetivo vs Preço cadastrado (Mês a Mês)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {selectedProduct ? selectedProduct.name : 'Média unitária do cardápio'} — valores em R$
                </p>
              </div>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={activeSeries} margin={{ top: 8, right: 12, left: -6, bottom: 0 }}>
                    <defs>
                      <linearGradient id="priceGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#047857" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="#047857" stopOpacity={0.01} />
                      </linearGradient>
                      <linearGradient id="costGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#dc2626" stopOpacity={0.18} />
                        <stop offset="95%" stopColor="#dc2626" stopOpacity={0.01} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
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
                        key === 'price' ? 'Preço cadastrado' : 'Custo do Mês',
                      ]}
                    />
                    <Legend
                      formatter={(v) => (v === 'price' ? 'Preço cadastrado' : 'Custo Efetivo')}
                      wrapperStyle={{ fontSize: '11px' }}
                    />
                    {hasPriceData && (
                      <Area
                        type="monotone"
                        dataKey="price"
                        stroke="#047857"
                        strokeWidth={2.2}
                        fill="url(#priceGrad)"
                      />
                    )}
                    {hasCostHistory && (
                      <Area
                        type="monotone"
                        dataKey="cost"
                        stroke="#dc2626"
                        strokeWidth={2.2}
                        fill="url(#costGrad)"
                      />
                    )}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Evolução Percentual — CMV (%) vs margem calculada (%)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {selectedProduct
                    ? `Linha tracejada indica meta de margem (${selectedProduct.target_margin_pct.toFixed(0)}%)`
                    : 'Tendência consolidada; margem calculada com os preços cadastrados.'}
                </p>
              </div>
              {hasCmvData ? (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={activeSeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis
                        domain={[0, 100]}
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      {selectedProduct && (
                        <ReferenceLine
                          y={selectedProduct.target_margin_pct}
                          stroke="#047857"
                          strokeDasharray="4 4"
                          strokeOpacity={0.6}
                        />
                      )}
                      <Tooltip
                        contentStyle={{
                          borderRadius: '0.5rem',
                          border: '1px solid #cbd5e1',
                          fontSize: '12px',
                          backgroundColor: '#ffffff',
                          color: '#0f172a',
                        }}
                        formatter={(value: unknown, key: unknown) => [
                          `${Number(value).toFixed(1).replace('.', ',')}%`,
                          key === 'marginPct' ? 'Margem calculada' : 'CMV',
                        ]}
                      />
                      <Legend
                        formatter={(v) => (v === 'marginPct' ? 'Margem calculada (%)' : 'CMV (%)')}
                        wrapperStyle={{ fontSize: '11px' }}
                      />
                      <Line
                        type="monotone"
                        dataKey="marginPct"
                        stroke="#047857"
                        strokeWidth={2.4}
                        dot={{ r: 3 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="cmvPct"
                        stroke="#d97706"
                        strokeWidth={2.4}
                        dot={{ r: 3 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-72 flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-6 text-center text-sm text-slate-500 dark:text-slate-400">
                  Cadastre um preço para calcular o CMV e a margem deste produto.
                </div>
              )}
            </div>
          </div>

          {/* Row 2: Margin vs Target across Products + Monthly Cost Variation */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Margem calculada vs meta por produto (%)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Margem baseada no preço cadastrado e no custo; não representa lucro de vendas realizadas.
                  </p>
                </div>

                {pricedCategoryProducts.length > 0 && (
                  <div ref={pickerContainerRef} className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => setPickerOpen((open) => !open)}
                      aria-expanded={pickerOpen}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        effectiveCompareIds.length > 0
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>
                        Selecionar produtos ({effectiveCompareIds.length}/{MAX_COMPARE_PRODUCTS})
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                    </button>

                    {pickerOpen && (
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
                            Selecionados: {effectiveCompareIds.length}/{MAX_COMPARE_PRODUCTS}
                          </span>
                          {effectiveCompareIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setSelectedCompareIds([])}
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
                              const isSelected = effectiveCompareIds.includes(p.id);
                              const isLimitReached =
                                !isSelected && effectiveCompareIds.length >= MAX_COMPARE_PRODUCTS;
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  disabled={isLimitReached}
                                  onClick={() => toggleCompareProduct(p.id)}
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
                            {effectiveCompareIds.length >= MAX_COMPARE_PRODUCTS
                              ? 'Limite de 10 produtos atingido.'
                              : 'Marque até 10 itens para comparar.'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setPickerOpen(false)}
                            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
                          >
                            Concluir
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {pricedCategoryProducts.length > 0 && (
                <div className="mb-3 flex flex-wrap items-center gap-1.5">
                  {effectiveCompareProducts.length > 0 ? (
                    <>
                      {effectiveCompareProducts.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => toggleCompareProduct(p.id)}
                          title={`Remover ${p.name}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:hover:border-red-800 dark:hover:bg-red-950/40 dark:hover:text-red-300 transition-colors"
                        >
                          <span className="truncate max-w-[160px]">{p.name}</span>
                          <X className="w-3 h-3 shrink-0 opacity-70" />
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setSelectedCompareIds([])}
                        className="px-2 py-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 whitespace-nowrap"
                      >
                        Limpar
                      </button>
                    </>
                  ) : (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Exibindo os primeiros {Math.min(8, pricedCategoryProducts.length)} produtos cotados. Clique em{' '}
                      <span className="font-medium text-slate-700 dark:text-slate-300">Selecionar produtos</span> para escolher até 10 itens.
                    </p>
                  )}
                </div>
              )}

              {pricedCategoryProducts.length > 0 ? (
                <div className="h-80 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={marginComparisonData}
                      margin={{ top: 4, right: 14, left: 10, bottom: 8 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                      <Legend
                        verticalAlign="top"
                        align="right"
                        height={32}
                        iconType="square"
                        formatter={(v) => (v === 'marginPct' ? 'Margem Atual (%)' : 'Meta (%)')}
                        wrapperStyle={{ fontSize: '11px', paddingBottom: '6px' }}
                      />
                      <XAxis
                        dataKey="name"
                        angle={-24}
                        textAnchor="end"
                        interval={0}
                        height={76}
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
                <div className="h-72 flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-6 text-center text-sm text-slate-500 dark:text-slate-400">
                  Não há produtos com custo e preço cadastrados para comparar margens.
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
              <div className="mb-4">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Variação mensal do custo médio (%)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Mudança do custo unitário em relação ao mês anterior; não depende de vendas ou volume cadastrado.
                </p>
              </div>
              {hasCostHistory ? (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={costVariationSeries} margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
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
                        formatter={(value: unknown) => [formatPercentSigned(Number(value)), 'Variação do custo']}
                      />
                      <Bar dataKey="costChangePct" name="Variação do custo" radius={[4, 4, 0, 0]}>
                        {costVariationSeries.map((entry, idx) => (
                          <Cell
                            key={idx}
                            fill={entry.costChangePct !== null && entry.costChangePct > 0 ? '#dc2626' : '#047857'}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-72 flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-6 text-center text-sm text-slate-500 dark:text-slate-400">
                  Não há histórico de custo calculado para este item.
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
