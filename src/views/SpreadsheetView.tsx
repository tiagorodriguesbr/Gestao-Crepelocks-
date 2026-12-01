import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Plus,
  FileSpreadsheet,
  FileText,
  Trash2,
  Check,
  X,
  AlertTriangle,
  Layers,
  CalendarPlus,
  BarChart3,
  Pencil,
  RotateCcw,
} from 'lucide-react';
import { formatCurrencyBRL, formatMonthShort, formatPercentSigned } from '../lib/api';
import { computeIngredientMatrix } from '../lib/analytics';
import {
  addMonthColumnFs,
  clearIngredientPricingCostOverrideFs,
  createIngredientFs,
  deleteIngredientFs,
  saveIngredientPricingCostOverrideFs,
  upsertIngredientPriceFs,
} from '../lib/firestoreStore';
import { ConfirmDialog } from '../components/ConfirmDialog';
import type {
  ActiveTab,
  AuthUser,
  CategoryRow,
  FsIngredientDoc,
  IngredientMatrixRow,
  StoreDoc,
} from '../types';

interface SpreadsheetViewProps {
  user: AuthUser;
  store: StoreDoc | null;
  categories: CategoryRow[];
  ingredients: FsIngredientDoc[];
  pricingCostOverrides: Record<string, number>;
  loading: boolean;
  onNavigate: (tab: ActiveTab) => void;
  onExportPdf: (months: string[], rows: IngredientMatrixRow[]) => void;
  onExportExcel: (months: string[], rows: IngredientMatrixRow[]) => void;
  onNotify: (msg: string, tone?: 'info' | 'warn' | 'error') => void;
}

function nextYearMonth(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (m >= 12) return `${y + 1}-01`;
  return `${y}-${String(m + 1).padStart(2, '0')}`;
}

export const SpreadsheetView: React.FC<SpreadsheetViewProps> = ({
  user,
  store,
  categories,
  ingredients,
  pricingCostOverrides,
  loading,
  onNavigate,
  onExportPdf,
  onExportExcel,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [startMonth, setStartMonth] = useState('2025-12');
  const [endMonth, setEndMonth] = useState('2026-11');
  const [groupByCategory, setGroupByCategory] = useState(true);
  const [showAllMonths, setShowAllMonths] = useState(false);

  const [editingCell, setEditingCell] = useState<{ ingId: string; ym: string } | null>(null);
  const [editValue, setEditValue] = useState('');
  const [savingCell, setSavingCell] = useState(false);
  const [editingPricingCostId, setEditingPricingCostId] = useState<string | null>(null);
  const [pricingCostDraft, setPricingCostDraft] = useState('');
  const [savingPricingCost, setSavingPricingCost] = useState(false);

  const [showNewIng, setShowNewIng] = useState(false);
  const [newIng, setNewIng] = useState({
    name: '',
    categoryId: '',
    unit: 'kg',
    supplier: '',
    packageSize: '1',
    alertThresholdPct: '5',
    initialPrice: '',
  });
  const [deleteTarget, setDeleteTarget] = useState<IngredientMatrixRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [addingMonth, setAddingMonth] = useState(false);

  const { months, allMonths, rows } = useMemo(
    () =>
      computeIngredientMatrix(ingredients, {
        search,
        categoryId: categoryId || undefined,
        startMonth,
        endMonth,
      }),
    [ingredients, search, categoryId, startMonth, endMonth],
  );

  useEffect(() => {
    if (allMonths.length > 0 && endMonth < allMonths[allMonths.length - 1]) {
      setEndMonth(allMonths[allMonths.length - 1]);
    }
  }, [allMonths, endMonth]);

  useEffect(() => {
    if (!newIng.categoryId && categories.length > 0) {
      setNewIng((prev) => ({ ...prev, categoryId: categories[0].id }));
    }
  }, [categories, newIng.categoryId]);

  const ingDocMap = useMemo(() => {
    const m = new Map<string, FsIngredientDoc>();
    for (const i of ingredients) m.set(i.id, i);
    return m;
  }, [ingredients]);

  const startEdit = (ingId: string, ym: string, currentVal?: number) => {
    setEditingCell({ ingId, ym });
    setEditValue(currentVal !== undefined ? String(currentVal) : '');
  };

  const commitEdit = async () => {
    if (!editingCell || !store) return;
    const ingDoc = ingDocMap.get(editingCell.ingId);
    if (!ingDoc) return;
    const numeric = Number(editValue.replace(',', '.'));
    if (!(numeric > 0)) {
      onNotify('Informe um valor monetário positivo.', 'error');
      return;
    }
    setSavingCell(true);
    try {
      await upsertIngredientPriceFs(store, user, ingDoc, editingCell.ym, numeric);
      setEditingCell(null);
      onNotify(`Cotação de ${ingDoc.name} (${formatMonthShort(editingCell.ym)}) atualizada.`, 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSavingCell(false);
    }
  };

  const startPricingCostEdit = (row: IngredientMatrixRow) => {
    setEditingPricingCostId(row.id);
    const value = pricingCostOverrides[row.id] ?? row.latestQuotedPrice;
    setPricingCostDraft(value === null ? '' : String(value));
  };

  const commitPricingCostEdit = async () => {
    if (!editingPricingCostId || !store) return;
    const ingredient = ingDocMap.get(editingPricingCostId);
    if (!ingredient) return;
    const numeric = Number(pricingCostDraft.replace(',', '.'));
    if (!(numeric > 0) || !Number.isFinite(numeric)) {
      onNotify('Informe um custo positivo para precificação.', 'error');
      return;
    }

    setSavingPricingCost(true);
    try {
      await saveIngredientPricingCostOverrideFs(store, user, ingredient, numeric);
      setEditingPricingCostId(null);
      onNotify('Custo usado na precificação salvo sem alterar as cotações mensais.', 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSavingPricingCost(false);
    }
  };

  const handleClearPricingCostOverride = async (ingredientId: string) => {
    if (!store) return;
    const ingredient = ingDocMap.get(ingredientId);
    if (!ingredient) return;

    setSavingPricingCost(true);
    try {
      await clearIngredientPricingCostOverrideFs(store, user, ingredient);
      onNotify('Override removido. A precificação voltou à cotação automática mais recente.', 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSavingPricingCost(false);
    }
  };

  const handleOpenNextMonth = async () => {
    if (!store || allMonths.length === 0) return;
    const lastYm = allMonths[allMonths.length - 1];
    const targetYm = nextYearMonth(lastYm);
    setAddingMonth(true);
    try {
      await addMonthColumnFs(store, user, ingredients, targetYm, lastYm);
      setEndMonth(targetYm);
      onNotify(`Competência ${formatMonthShort(targetYm)} aberta com base em ${formatMonthShort(lastYm)}.`, 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setAddingMonth(false);
    }
  };

  const handleCreateIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!store) return;
    const parsedInitial = newIng.initialPrice.trim()
      ? Number(newIng.initialPrice.replace(',', '.'))
      : null;
    if (parsedInitial !== null && !(parsedInitial > 0)) {
      onNotify('Informe um custo inicial positivo ou deixe em branco.', 'error');
      return;
    }
    try {
      await createIngredientFs(store, user, categories, ingredients, {
        name: newIng.name,
        categoryId: newIng.categoryId,
        unit: newIng.unit,
        supplier: newIng.supplier || 'Planilha Oficial',
        packageSize: Number(newIng.packageSize) || 1,
        alertThresholdPct: Number(newIng.alertThresholdPct) || 5,
        initialPrice: parsedInitial,
        yearMonth: endMonth || allMonths[allMonths.length - 1] || '2026-11',
      });
      setShowNewIng(false);
      setNewIng({
        name: '',
        categoryId: categories[0]?.id || '',
        unit: 'kg',
        supplier: '',
        packageSize: '1',
        alertThresholdPct: '5',
        initialPrice: '',
      });
      onNotify('Ingrediente adicionado à planilha da loja.', 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !store) return;
    const ingDoc = ingDocMap.get(deleteTarget.id);
    if (!ingDoc) return;
    setDeleting(true);
    try {
      await deleteIngredientFs(store, user, ingDoc);
      onNotify(`Ingrediente "${deleteTarget.name}" removido da loja ${store.name}.`, 'info');
      setDeleteTarget(null);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  const visibleColumns = showAllMonths ? months : months.slice(-6);
  const totalCols = visibleColumns.length + 6;

  const groupedRows = useMemo(() => {
    const groups: Array<{ categoryId: string; categoryName: string; items: IngredientMatrixRow[] }> = [];
    const map = new Map<string, { categoryId: string; categoryName: string; items: IngredientMatrixRow[] }>();
    for (const row of rows) {
      let group = map.get(row.category_id);
      if (!group) {
        group = { categoryId: row.category_id, categoryName: row.category_name, items: [] };
        map.set(row.category_id, group);
        groups.push(group);
      }
      group.items.push(row);
    }
    return groups;
  }, [rows]);

  const unpricedCount = useMemo(
    () => rows.filter((r) => r.status === 'sem_cotacao').length,
    [rows],
  );

  const renderIngredientRow = (row: IngredientMatrixRow) => (
    <tr key={row.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
      <td className="py-2.5 pl-5 pr-3">
        <div className="font-medium text-slate-900 dark:text-slate-100">{row.name}</div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400">
          {row.sku} · {!groupByCategory ? `${row.category_name} · ` : ''}Limite {row.alert_threshold_pct.toFixed(1)}%
        </div>
      </td>
      <td className="py-2.5 px-2.5 font-mono text-slate-500 dark:text-slate-400">{row.unit}</td>
      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
        {editingPricingCostId === row.id ? (
          <div className="inline-flex items-center gap-1 justify-end">
            <input
              type="text"
              autoFocus
              value={pricingCostDraft}
              onChange={(e) => setPricingCostDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void commitPricingCostEdit();
                if (e.key === 'Escape') setEditingPricingCostId(null);
              }}
              aria-label={`Custo usado na precificação para ${row.name}`}
              className="w-24 rounded border border-emerald-600 bg-white dark:bg-slate-950 px-1.5 py-1 text-right text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none"
            />
            <button
              type="button"
              disabled={savingPricingCost}
              onClick={() => void commitPricingCostEdit()}
              aria-label="Salvar custo de precificação"
              className="p-1 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950 rounded"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setEditingPricingCostId(null)}
              aria-label="Cancelar edição do custo"
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="inline-flex items-center justify-end gap-1">
            <span className={pricingCostOverrides[row.id] !== undefined ? 'text-emerald-800 dark:text-emerald-300' : ''}>
              {pricingCostOverrides[row.id] !== undefined || row.latestQuotedPrice !== null
                ? formatCurrencyBRL(pricingCostOverrides[row.id] ?? row.latestQuotedPrice ?? 0)
                : '—'}
            </span>
            <button
              type="button"
              disabled={!store || loading || savingPricingCost}
              onClick={() => startPricingCostEdit(row)}
              title={
                pricingCostOverrides[row.id] !== undefined
                  ? 'Editar custo manual de precificação'
                  : 'Definir custo manual; por padrão é usada a cotação mais recente'
              }
              aria-label={`Editar custo usado na precificação de ${row.name}`}
              className="p-1 text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Pencil className="w-3 h-3" />
            </button>
            {pricingCostOverrides[row.id] !== undefined && (
              <button
                type="button"
                disabled={!store || loading || savingPricingCost}
                onClick={() => void handleClearPricingCostOverride(row.id)}
                title="Limpar override e voltar à cotação automática mais recente"
                aria-label={`Limpar custo manual de ${row.name}`}
                className="p-1 text-slate-400 hover:text-amber-700 dark:hover:text-amber-400 disabled:opacity-40"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
          </div>
        )}
      </td>
      {visibleColumns.map((ym) => {
        const isEditing = editingCell?.ingId === row.id && editingCell?.ym === ym;
        const price = row.prices[ym];
        return (
          <td key={ym} className="py-2 px-2 text-right font-mono tabular-nums">
            {isEditing ? (
              <div className="inline-flex items-center gap-1 justify-end">
                <input
                  type="text"
                  autoFocus
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void commitEdit();
                    if (e.key === 'Escape') setEditingCell(null);
                  }}
                  className="w-20 rounded border border-emerald-600 bg-white dark:bg-slate-950 px-1.5 py-1 text-right text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={savingCell}
                  onClick={() => void commitEdit()}
                  aria-label="Salvar preço"
                  className="p-1 text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950 rounded"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingCell(null)}
                  aria-label="Cancelar edição"
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => startEdit(row.id, ym, price)}
                title={
                  price !== undefined
                    ? 'Clique para editar cotação mensal'
                    : 'Clique para lançar a primeira cotação'
                }
                className={`rounded px-1.5 py-1 text-right hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors ${
                  price !== undefined
                    ? 'text-slate-800 dark:text-slate-200'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {price !== undefined ? formatCurrencyBRL(price) : '—'}
              </button>
            )}
          </td>
        );
      })}
      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
        {row.status === 'sem_cotacao' ? (
          <span className="font-sans text-[11px] text-slate-400 dark:text-slate-500">
            Sem cotação
          </span>
        ) : (
          <span
            className={`inline-flex items-center gap-1 font-medium ${
              row.status === 'critico' || row.status === 'atencao'
                ? 'text-red-700 dark:text-red-400'
                : row.status === 'queda'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-700 dark:text-slate-300'
            }`}
          >
            {(row.status === 'critico' || row.status === 'atencao') && (
              <AlertTriangle className="w-3 h-3" />
            )}
            {formatPercentSigned(row.momPct)}
          </span>
        )}
      </td>
      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
        {row.status === 'sem_cotacao' ? (
          <span className="text-slate-400 dark:text-slate-500">—</span>
        ) : (
          <span
            className={
              row.trailing12mPct > 10
                ? 'font-semibold text-red-700 dark:text-red-400'
                : row.trailing12mPct < 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-700 dark:text-slate-300'
            }
          >
            {formatPercentSigned(row.trailing12mPct)}
          </span>
        )}
      </td>
      <td className="py-2.5 pl-2 pr-5 text-right">
        <button
          type="button"
          onClick={() => setDeleteTarget(row)}
          title="Excluir ingrediente desta loja"
          className="p-1.5 rounded text-slate-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </td>
    </tr>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {store?.name || 'Loja'} · Clique em qualquer célula mensal para editar a cotação
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Planilha de Custos e Cotações Mensais
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('cost-charts')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <BarChart3 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            Ver Gráficos
          </button>
          <button
            type="button"
            disabled={!store || addingMonth}
            onClick={() => void handleOpenNextMonth()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <CalendarPlus className="w-4 h-4 text-slate-600 dark:text-slate-300" />
            {addingMonth ? 'Abrindo...' : '+ Próximo Mês'}
          </button>
          <button
            type="button"
            onClick={() => onExportExcel(months, rows)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            Excel
          </button>
          <button
            type="button"
            onClick={() => onExportPdf(months, rows)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <FileText className="w-4 h-4 text-slate-600 dark:text-slate-300" />
            PDF
          </button>
          <button
            type="button"
            disabled={!store || categories.length === 0}
            onClick={() => setShowNewIng(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Novo Ingrediente
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Busca rápida por nome, SKU ou fornecedor..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <select
              aria-label="Filtrar por categoria"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
            >
              <option value="">Todas as categorias ({categories.length})</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-5 flex items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">Período:</span>
            <select
              aria-label="Mês inicial"
              value={startMonth}
              onChange={(e) => setStartMonth(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
            >
              {allMonths.map((m) => (
                <option key={m} value={m}>
                  {formatMonthShort(m)}
                </option>
              ))}
            </select>
            <span className="text-xs text-slate-400">até</span>
            <select
              aria-label="Mês final"
              value={endMonth}
              onChange={(e) => setEndMonth(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
            >
              {allMonths.map((m) => (
                <option key={m} value={m}>
                  {formatMonthShort(m)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Spreadsheet Grid */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          <span>
            Exibindo <strong className="text-slate-800 dark:text-slate-200">{rows.length}</strong> insumos em{' '}
            <strong className="text-slate-800 dark:text-slate-200">{groupedRows.length}</strong> categorias
            {unpricedCount > 0 ? ` · ${unpricedCount} sem cotação` : ''} · {visibleColumns.length} colunas mensais
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAllMonths((v) => !v)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                showAllMonths
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {showAllMonths ? `Todos (${months.length}m)` : 'Últimos 6m'}
            </button>
            <button
              type="button"
              onClick={() => setGroupByCategory((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                groupByCategory
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Agrupar por categoria
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 pl-5 pr-3 min-w-[220px]">Ingrediente</th>
                <th className="py-3 px-2.5">Un.</th>
                <th className="py-3 px-2.5 text-right whitespace-nowrap">Custo usado na precificação</th>
                {visibleColumns.map((ym) => (
                  <th key={ym} className="py-3 px-2.5 text-right font-mono whitespace-nowrap">
                    {formatMonthShort(ym)}
                  </th>
                ))}
                <th className="py-3 px-3 text-right whitespace-nowrap">Var. Mês</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Acum. Período</th>
                <th className="py-3 pl-2 pr-5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {loading ? (
                [0, 1, 2, 3, 4].map((idx) => (
                  <tr key={idx}>
                    <td colSpan={totalCols} className="py-3.5 px-5">
                      <div className="h-5 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={totalCols} className="py-12 text-center text-slate-500">
                    Nenhum ingrediente encontrado nesta loja para os filtros selecionados.
                  </td>
                </tr>
              ) : groupByCategory ? (
                groupedRows.map((group) => {
                  const groupUnpriced = group.items.filter((i) => i.status === 'sem_cotacao').length;
                  return (
                    <React.Fragment key={group.categoryId}>
                      <tr className="bg-slate-100/80 dark:bg-slate-800/70 border-y border-slate-200/80 dark:border-slate-700/70">
                        <td
                          colSpan={totalCols}
                          className="py-2 px-5 text-xs font-semibold text-slate-900 dark:text-slate-100"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span>{group.categoryName}</span>
                            <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400">
                              {group.items.length} {group.items.length === 1 ? 'item' : 'itens'}
                              {groupUnpriced > 0 ? ` · ${groupUnpriced} sem cotação` : ''}
                            </span>
                          </div>
                        </td>
                      </tr>
                      {group.items.map(renderIngredientRow)}
                    </React.Fragment>
                  );
                })
              ) : (
                rows.map(renderIngredientRow)
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: New Ingredient */}
      {showNewIng && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Cadastrar Ingrediente ({store?.name})
              </h2>
              <button
                type="button"
                onClick={() => setShowNewIng(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateIngredient(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nome do Ingrediente
                </label>
                <input
                  type="text"
                  required
                  value={newIng.name}
                  onChange={(e) => setNewIng({ ...newIng, name: e.target.value })}
                  placeholder="Ex: Farinha de Amêndoas"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Categoria
                  </label>
                  <select
                    required
                    value={newIng.categoryId}
                    onChange={(e) => setNewIng({ ...newIng, categoryId: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Fornecedor
                  </label>
                  <input
                    type="text"
                    value={newIng.supplier}
                    onChange={(e) => setNewIng({ ...newIng, supplier: e.target.value })}
                    placeholder="Ex: Atacado Sul"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Unidade
                  </label>
                  <select
                    value={newIng.unit}
                    onChange={(e) => setNewIng({ ...newIng, unit: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="kg">kg</option>
                    <option value="L">L</option>
                    <option value="ml">ml</option>
                    <option value="dz">dz</option>
                    <option value="un">un</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Cotação inicial (opcional)
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0.0001"
                    value={newIng.initialPrice}
                    onChange={(e) => setNewIng({ ...newIng, initialPrice: e.target.value })}
                    placeholder="24.90"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Limite Variação (%)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    required
                    value={newIng.alertThresholdPct}
                    onChange={(e) => setNewIng({ ...newIng, alertThresholdPct: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3">
                <button
                  type="button"
                  onClick={() => setShowNewIng(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
                >
                  Salvar Ingrediente
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Excluir ingrediente desta loja?"
        description={`A remoção de "${deleteTarget?.name || ''}" eliminará o insumo e suas cotações históricas na loja ${store?.name || ''}.`}
        confirmLabel="Excluir definitivamente"
        danger
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
