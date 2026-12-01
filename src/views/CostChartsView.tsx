import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Cell,
  Legend,
} from 'recharts';
import { Search, Plus, X, ArrowRight } from 'lucide-react';
import { formatCurrencyBRL, formatMonthShort, formatPercentSigned } from '../lib/api';
import { getIngredientMovementsForMonth } from '../lib/analytics';
import type {
  ActiveTab,
  DashboardPayload,
  FsIngredientDoc,
  IngredientMatrixRow,
  StoreDoc,
} from '../types';

interface CostChartsViewProps {
  store: StoreDoc | null;
  dashboard: DashboardPayload | null;
  matrixRows: IngredientMatrixRow[];
  ingredients: FsIngredientDoc[];
  loading: boolean;
  onNavigate: (tab: ActiveTab) => void;
}

const SERIES_COLORS = ['#047857', '#2563eb', '#d97706', '#dc2626', '#7c3aed'];

export const CostChartsView: React.FC<CostChartsViewProps> = ({
  store,
  dashboard,
  matrixRows,
  loading,
  onNavigate,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pickerSearch, setPickerSearch] = useState('');
  const [compareMode, setCompareMode] = useState<'brl' | 'change'>('brl');
  const [selectedMovementMonth, setSelectedMovementMonth] = useState('');

  const quotedRows = useMemo(
    () => matrixRows.filter((r) => r.currentPrice !== null),
    [matrixRows],
  );

  const effectiveSelectedIds = useMemo(() => {
    if (selectedIds.length > 0) {
      return selectedIds.filter((id) => quotedRows.some((r) => r.id === id));
    }
    // Default to top 3 12M risers
    return [...quotedRows]
      .sort((a, b) => b.trailing12mPct - a.trailing12mPct)
      .slice(0, 3)
      .map((r) => r.id);
  }, [selectedIds, quotedRows]);

  const selectedItems = useMemo(
    () =>
      effectiveSelectedIds
        .map((id) => quotedRows.find((r) => r.id === id))
        .filter((x): x is IngredientMatrixRow => Boolean(x)),
    [effectiveSelectedIds, quotedRows],
  );

  const pickerCandidates = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return quotedRows
      .filter((r) => !effectiveSelectedIds.includes(r.id))
      .filter((r) =>
        !q
          ? true
          : r.name.toLowerCase().includes(q) || r.category_name.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [quotedRows, effectiveSelectedIds, pickerSearch]);

  const monthlyMovements = useMemo(() => {
    const months = dashboard?.months || [];
    const movementsByMonth: Record<
      string,
      Array<{ id: string; name: string; momPct: number }>
    > = {};

    months.forEach((month) => {
      const movements = getIngredientMovementsForMonth(matrixRows, months, month);

      const risers = movements
        .filter((item) => item.momPct > 0)
        .sort((a, b) => b.momPct - a.momPct)
        .slice(0, 5);
      const drops = movements
        .filter((item) => item.momPct < 0)
        .sort((a, b) => a.momPct - b.momPct)
        .slice(0, 5);

      movementsByMonth[month] = [...risers, ...drops]
        .sort((a, b) => b.momPct - a.momPct)
        .map((item) => ({
          ...item,
          name: item.name.length > 22 ? `${item.name.slice(0, 20)}…` : item.name,
        }));
    });

    return movementsByMonth;
  }, [dashboard?.months, matrixRows]);

  const latestMonthWithMovement = useMemo(
    () =>
      [...(dashboard?.months || [])]
        .reverse()
        .find((month) => (monthlyMovements[month]?.length || 0) > 0) || '',
    [dashboard?.months, monthlyMovements],
  );
  const movementMonth =
    selectedMovementMonth && dashboard?.months.includes(selectedMovementMonth)
      ? selectedMovementMonth
      : latestMonthWithMovement || dashboard?.months[dashboard.months.length - 1] || '';
  const moversChartData = monthlyMovements[movementMonth] || [];

  const comparisonData = useMemo(() => {
    const months = dashboard?.months || [];
    return months.map((ym) => {
      const point: Record<string, string | number> = {
        label: formatMonthShort(ym),
      };
      for (const item of selectedItems) {
        const val = item.prices[ym];
        if (typeof val === 'number' && val > 0) {
          if (compareMode === 'change') {
            const base = item.basePrice > 0 ? item.basePrice : val;
            point[item.id] = Number((((val / base) - 1) * 100).toFixed(2));
          } else {
            point[item.id] = Number(val.toFixed(2));
          }
        }
      }
      return point;
    });
  }, [dashboard?.months, selectedItems, compareMode]);

  const addComparisonItem = (id: string) => {
    if (effectiveSelectedIds.length >= 5) return;
    setSelectedIds([...effectiveSelectedIds, id]);
    setPickerSearch('');
  };

  const removeComparisonItem = (id: string) => {
    const next = effectiveSelectedIds.filter((x) => x !== id);
    if (next.length > 0) setSelectedIds(next);
  };

  if (loading || !dashboard) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-64 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  const categoryChartData = dashboard.byCategory.map((c) => ({
    name: c.name.length > 18 ? `${c.name.slice(0, 16)}…` : c.name,
    fullName: c.name,
    avg12mPct: c.avg12mPct,
    avgMomPct: c.avgMomPct,
  }));

  return (
    <div className="space-y-7">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {store?.name || 'Loja'} · Inteligência Visual da Planilha de Custos ({dashboard.months.length} meses)
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Gráficos da Planilha de Custos
          </h1>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('spreadsheet')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap self-start sm:self-auto"
        >
          Editar na Planilha de Custos
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Row 1: Cost index and month-over-month change */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Aumento médio dos preços dos insumos (%)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Média da variação dos insumos cotados em {dashboard.monthlySeries[0]?.label || 'no mês-base'}, com peso igual para cada um. Meses sem nova cotação mantêm o último preço registrado.
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dashboard.monthlySeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="costBasketGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#047857" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#047857" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis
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
                  formatter={(value: unknown) => [formatPercentSigned(Number(value)), 'Aumento desde o mês-base']}
                />
                <Area
                  type="monotone"
                  dataKey="accumPct"
                  stroke="#047857"
                  strokeWidth={2.2}
                  fill="url(#costBasketGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Variação mensal vs. mês anterior (%)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Média da mudança percentual dos preços em relação ao mês anterior; cada insumo tem o mesmo peso.
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dashboard.monthlySeries} margin={{ top: 8, right: 10, left: -16, bottom: 0 }}>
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
                  formatter={(value: unknown) => [formatPercentSigned(Number(value)), 'Variação Mês']}
                />
                <Bar dataKey="momPct" radius={[4, 4, 0, 0]}>
                  {dashboard.monthlySeries.map((entry, idx) => (
                    <Cell
                      key={idx}
                      fill={
                        entry.momPct > 3
                          ? '#dc2626'
                          : entry.momPct > 0
                            ? '#d97706'
                            : '#047857'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 2: Interactive Multi-Ingredient Comparator (up to 5 items) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Comparador Histórico de Insumos (até 5 itens)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Selecione insumos para ver o preço mês a mês em reais ou a variação desde a primeira cotação.
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-50 dark:bg-slate-950 self-start">
            <button
              type="button"
              onClick={() => setCompareMode('brl')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                compareMode === 'brl'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Preço em reais (R$)
            </button>
            <button
              type="button"
              onClick={() => setCompareMode('change')}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                compareMode === 'change'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Variação desde início (%)
            </button>
          </div>
        </div>

        {/* Selected Items + Search Picker */}
        <div className="flex flex-wrap items-center gap-2">
          {selectedItems.map((item, idx) => (
            <span
              key={item.id}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-slate-200"
            >
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
              />
              {item.name}
              {selectedItems.length > 1 && (
                <button
                  type="button"
                  onClick={() => removeComparisonItem(item.id)}
                  aria-label={`Remover ${item.name}`}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </span>
          ))}

          {selectedItems.length < 5 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder="Adicionar insumo..."
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-1 text-xs text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none w-52"
              />
              {pickerSearch.trim().length > 0 && pickerCandidates.length > 0 && (
                <div className="absolute left-0 top-full mt-1 z-20 w-64 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1 max-h-52 overflow-y-auto">
                  {pickerCandidates.map((cand) => (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => addComparisonItem(cand.id)}
                      className="w-full px-3 py-1.5 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2"
                    >
                      <span className="truncate text-slate-800 dark:text-slate-200">{cand.name}</span>
                      <Plus className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={comparisonData} margin={{ top: 8, right: 16, left: -8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
              <YAxis
                domain={['auto', 'auto']}
                tickFormatter={(v) =>
                  compareMode === 'brl' ? `R$${v}` : `${Number(v).toFixed(0)}%`
                }
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
              />
              {compareMode === 'change' && (
                <ReferenceLine y={0} stroke="#64748b" strokeDasharray="4 4" strokeOpacity={0.5} />
              )}
              <Tooltip
                contentStyle={{
                  borderRadius: '0.5rem',
                  border: '1px solid #cbd5e1',
                  fontSize: '12px',
                  backgroundColor: '#ffffff',
                  color: '#0f172a',
                }}
                formatter={(value: unknown, key: unknown) => {
                  const found = selectedItems.find((s) => s.id === String(key));
                  return [
                    compareMode === 'brl'
                      ? formatCurrencyBRL(Number(value))
                      : formatPercentSigned(Number(value)),
                    found?.name || String(key),
                  ];
                }}
              />
              <Legend
                formatter={(val) => selectedItems.find((s) => s.id === val)?.name || val}
                wrapperStyle={{ fontSize: '11px' }}
              />
              {selectedItems.map((item, idx) => (
                <Line
                  key={item.id}
                  type="monotone"
                  dataKey={item.id}
                  stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                  strokeWidth={2.2}
                  dot={{ r: 2.5 }}
                  connectNulls
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Row 3: Category Inflation + Top Movers (Risers vs Drops) */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Inflação por Categoria (12M vs Mês)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Comparação da variação acumulada em 12 meses e da cotação mais recente frente à anterior
            </p>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryChartData} margin={{ top: 8, right: 12, left: -12, bottom: 28 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
                <XAxis
                  dataKey="name"
                  angle={-25}
                  textAnchor="end"
                  interval={0}
                  tick={{ fontSize: 10, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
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
                  formatter={(value: unknown, key: unknown) => [
                    formatPercentSigned(Number(value)),
                    key === 'avg12mPct' ? 'Acumulado 12M' : 'Variação recente',
                  ]}
                />
                <Legend
                  formatter={(v) => (v === 'avg12mPct' ? 'Acumulado 12M' : 'Última cotação')}
                  wrapperStyle={{ fontSize: '11px' }}
                />
                <Bar dataKey="avg12mPct" fill="#047857" radius={[3, 3, 0, 0]} />
                <Bar dataKey="avgMomPct" fill="#d97706" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="mb-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Maiores altas e quedas — {movementMonth ? formatMonthShort(movementMonth) : 'sem competência'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Compara o preço do mês selecionado com a cotação anterior registrada de cada insumo.
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Competência
              <select
                aria-label="Competência das maiores altas e quedas"
                value={movementMonth}
                onChange={(event) => setSelectedMovementMonth(event.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
              >
                {dashboard.months.map((month) => (
                  <option key={month} value={month}>
                    {formatMonthShort(month)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {moversChartData.length === 0 ? (
            <div className="h-72 flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-6 text-center text-sm text-slate-500 dark:text-slate-400">
              Não houve mudança de preço registrada em {movementMonth ? formatMonthShort(movementMonth) : 'nenhuma competência'} em relação à cotação anterior.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={moversChartData}
                  layout="vertical"
                  margin={{ top: 4, right: 18, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.22} />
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
                    width={130}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <ReferenceLine x={0} stroke="#64748b" strokeOpacity={0.5} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '0.5rem',
                      border: '1px solid #cbd5e1',
                      fontSize: '12px',
                      backgroundColor: '#ffffff',
                      color: '#0f172a',
                    }}
                    formatter={(value: unknown) => [formatPercentSigned(Number(value)), 'Variação']}
                  />
                  <Bar dataKey="momPct" radius={[0, 4, 4, 0]}>
                    {moversChartData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.momPct > 0 ? '#dc2626' : '#047857'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
