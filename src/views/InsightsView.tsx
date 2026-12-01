import React, { useState } from 'react';
import {
  Sparkles,
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  SlidersHorizontal,
  Check,
} from 'lucide-react';
import { formatCurrencyBRL, formatMonthShort, formatPercentSigned } from '../lib/api';
import { updateCategoryThresholdFs } from '../lib/firestoreStore';
import type {
  ActiveTab,
  AuthUser,
  CategoryRow,
  DashboardPayload,
  FsIngredientDoc,
  StoreDoc,
} from '../types';

interface InsightsViewProps {
  user: AuthUser;
  store: StoreDoc | null;
  dashboard: DashboardPayload | null;
  categories: CategoryRow[];
  ingredients: FsIngredientDoc[];
  loading: boolean;
  onNavigate: (tab: ActiveTab) => void;
  onNotify: (msg: string, tone?: 'info' | 'warn' | 'error') => void;
}

export const InsightsView: React.FC<InsightsViewProps> = ({
  user,
  store,
  dashboard,
  categories,
  ingredients,
  loading,
  onNavigate,
  onNotify,
}) => {
  const [editingThreshold, setEditingThreshold] = useState<Record<string, string>>({});
  const [savingCatId, setSavingCatId] = useState<string | null>(null);

  const handleSaveThreshold = async (cat: CategoryRow) => {
    if (!store) return;
    const raw = editingThreshold[cat.id];
    const parsed = Number((raw ?? String(cat.alert_threshold_pct)).replace(',', '.'));
    if (!(parsed >= 0.5 && parsed <= 500)) {
      onNotify('Informe um limite percentual entre 0,5% e 500%.', 'error');
      return;
    }
    setSavingCatId(cat.id);
    try {
      const catIngs = ingredients.filter((i) => i.categoryId === cat.id);
      await updateCategoryThresholdFs(store, user, cat, catIngs, parsed);
      setEditingThreshold((prev) => {
        const next = { ...prev };
        delete next[cat.id];
        return next;
      });
      onNotify(`Referência de variação de "${cat.name}" atualizada para ${parsed.toFixed(1)}%.`, 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSavingCatId(null);
    }
  };

  if (loading || !dashboard) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-64 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  const { insights, outliers, topRisers, topDrops, latestMonth } = dashboard;

  return (
    <div className="space-y-7">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {store?.name || 'Loja'} · Leitura automática de tendências, variações fora da curva e oportunidades em {formatMonthShort(latestMonth)}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Insights &amp; Variações de Custo
          </h1>
        </div>
      </div>

      {/* Automatic Insights Cards */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Diagnóstico Automático ({insights.length})
          </h2>
        </div>

        {insights.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-sm text-slate-500">
            Custos e margens dentro do padrão esperado nesta competência.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {insights.map((ins) => (
              <div
                key={ins.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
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
                        ? 'Ponto crítico'
                        : ins.severity === 'atencao'
                          ? 'Pressão de alta'
                          : ins.severity === 'positivo'
                            ? 'Oportunidade'
                            : 'Informativo'}
                    </span>
                    <span className="font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100">
                      {ins.metricLabel}
                    </span>
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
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
                  Abrir tela correspondente
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Outliers Table (Purely Analytical — No Acknowledge/Resolve) */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Insumos Acima da Referência Mensal ({outliers.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Itens cuja variação desde a cotação anterior superou o teto configurado para a categoria
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('cost-charts')}
            className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
          >
            Analisar nos Gráficos de Custos
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] font-medium text-slate-500">
                <th className="py-3 pl-6 pr-3">Ingrediente</th>
                <th className="py-3 px-3">Categoria</th>
                <th className="py-3 px-3 text-right">Cotação anterior</th>
                <th className="py-3 px-3 text-right">Cotação mais recente</th>
                <th className="py-3 px-3 text-right">Variação</th>
                <th className="py-3 px-3 text-right">Ref. Categoria</th>
                <th className="py-3 pl-3 pr-6 text-right">Acum. 12M</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {outliers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    Nenhum insumo ultrapassou a variação de referência neste mês.
                  </td>
                </tr>
              ) : (
                outliers.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 pl-6 pr-3 font-medium text-slate-900 dark:text-slate-100">
                      {row.name}
                      <span className="ml-2 font-mono text-[11px] font-normal text-slate-400">
                        {row.unit}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                      {row.category_name}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                      {formatCurrencyBRL(row.previousPrice)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {row.currentPrice !== null ? formatCurrencyBRL(row.currentPrice) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-red-700 dark:text-red-400">
                      {formatPercentSigned(row.momPct)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                      {row.alert_threshold_pct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 pl-3 pr-6 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatPercentSigned(row.trailing12mPct)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Side-by-Side: Top Monthly Risers vs Top Drops */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp className="w-4 h-4 text-red-600 dark:text-red-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Maiores altas na última comparação
            </h2>
          </div>
          {topRisers.length === 0 ? (
            <p className="text-xs text-slate-500 py-6">
              Nenhuma alta de preço registrada na última comparação disponível.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {topRisers.slice(0, 6).map((item) => (
                <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {item.category_name} · {formatCurrencyBRL(item.previousPrice)} →{' '}
                      {item.currentPrice !== null ? formatCurrencyBRL(item.currentPrice) : '—'}
                    </div>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-red-700 dark:text-red-400 whitespace-nowrap">
                    {formatPercentSigned(item.momPct)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center gap-2 mb-4">
            <TrendingDown className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Maiores quedas na última comparação (redução de custo)
            </h2>
          </div>
          {topDrops.length === 0 ? (
            <p className="text-xs text-slate-500 py-6">
              Nenhuma redução de preço registrada na última comparação disponível.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {topDrops.slice(0, 6).map((item) => (
                <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {item.category_name} · {formatCurrencyBRL(item.previousPrice)} →{' '}
                      {item.currentPrice !== null ? formatCurrencyBRL(item.currentPrice) : '—'}
                    </div>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                    {formatPercentSigned(item.momPct)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Category Reference Thresholds Calibration */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex items-center gap-2 mb-1">
          <SlidersHorizontal className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Referência de Variação Mensal por Categoria (%)
          </h2>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
          Define o percentual a partir do qual um insumo entra no radar de variações acima do esperado.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {categories.map((cat) => {
            const val = editingThreshold[cat.id] ?? String(cat.alert_threshold_pct);
            const isDirty =
              editingThreshold[cat.id] !== undefined &&
              Number(editingThreshold[cat.id].replace(',', '.')) !== cat.alert_threshold_pct;
            return (
              <div
                key={cat.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    {cat.name}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Teto mensal de variação
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    max="500"
                    value={val}
                    onChange={(e) =>
                      setEditingThreshold((prev) => ({ ...prev, [cat.id]: e.target.value }))
                    }
                    className="w-16 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-right text-xs font-mono text-slate-900 dark:text-slate-100"
                  />
                  <span className="text-xs font-mono text-slate-400">%</span>
                  <button
                    type="button"
                    disabled={!isDirty || savingCatId === cat.id}
                    onClick={() => void handleSaveThreshold(cat)}
                    aria-label={`Salvar referência de ${cat.name}`}
                    className="p-1.5 rounded-md bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-30 transition-colors"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
