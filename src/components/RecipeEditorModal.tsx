import React, { useMemo, useState } from 'react';
import { Plus, Trash2, X, Link2 } from 'lucide-react';
import { formatCurrencyBRL } from '../lib/api';
import { MENU_CATEGORY_NAMES } from '../lib/menuCatalog';
import type { FsIngredientDoc, FsRecipeItem, ProductDetail, RecipeDetail } from '../types';

interface EditableRow {
  rowKey: string;
  ingredientId: string;
  ingredientName: string;
  quantity: string;
  unit: string;
  lossFactorPct: string;
  itemCost: string; // total R$ for this row; empty = auto from linked raw ingredient
  manualCostTouched: boolean;
}

export interface RecipeEditorPayload {
  name: string;
  category: string;
  subcategory: string;
  yieldPortions: number;
  prepMinutes: number;
  laborOverhead: number;
  notes: string;
  items: FsRecipeItem[];
  linkProductId?: string | null;
}

interface RecipeEditorModalProps {
  mode: 'create' | 'edit';
  initialCategory: string;
  recipe?: RecipeDetail | null;
  ingredients: FsIngredientDoc[];
  products: ProductDetail[];
  saving: boolean;
  onSave: (payload: RecipeEditorPayload) => Promise<void>;
  onClose: () => void;
}

function getLatestIngredientPrice(ing: FsIngredientDoc | undefined): number {
  if (!ing) return 0;
  const keys = Object.keys(ing.prices || {}).sort();
  if (keys.length > 0) {
    const last = ing.prices[keys[keys.length - 1]];
    if (typeof last === 'number' && last > 0) return last;
  }
  return ing.baseCost && ing.baseCost > 0 ? ing.baseCost : 0;
}

function computeRawAutoCost(
  ing: FsIngredientDoc | undefined,
  qty: number,
  unit: string,
  lossPct: number,
): number {
  if (!ing || qty <= 0) return 0;
  const rawPrice = getLatestIngredientPrice(ing);
  if (rawPrice <= 0) return 0;
  const ingUnit = (ing.unit || '').trim().toLowerCase();
  const itemUnit = (unit || '').trim().toLowerCase();
  let unitPrice = rawPrice;
  if ((ingUnit === 'kg' && itemUnit === 'g') || (ingUnit === 'l' && itemUnit === 'ml')) {
    unitPrice = rawPrice / 1000;
  } else if ((ingUnit === 'g' && itemUnit === 'kg') || (ingUnit === 'ml' && itemUnit === 'l')) {
    unitPrice = rawPrice * 1000;
  }
  const effQty = qty / Math.max(0.01, 1 - lossPct / 100);
  return Number((effQty * unitPrice).toFixed(2));
}

function makeEmptyRow(): EditableRow {
  return {
    rowKey: `row_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    ingredientId: '',
    ingredientName: '',
    quantity: '',
    unit: 'g',
    lossFactorPct: '0',
    itemCost: '',
    manualCostTouched: false,
  };
}

export const RecipeEditorModal: React.FC<RecipeEditorModalProps> = ({
  mode,
  initialCategory,
  recipe,
  ingredients,
  products,
  saving,
  onSave,
  onClose,
}) => {
  const ingById = useMemo(() => {
    const map = new Map<string, FsIngredientDoc>();
    for (const ing of ingredients) map.set(ing.id, ing);
    return map;
  }, [ingredients]);

  const sortedIngredients = useMemo(
    () =>
      [...ingredients]
        .filter((i) => i.active !== false)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [ingredients],
  );

  const [name, setName] = useState(recipe?.name || '');
  const [category, setCategory] = useState(
    recipe?.category ||
      (initialCategory && initialCategory !== '__ALL__' ? initialCategory : MENU_CATEGORY_NAMES[0]),
  );
  const [subcategory, setSubcategory] = useState(recipe?.subcategory || '');
  const [yieldPortions, setYieldPortions] = useState(String(recipe?.yield_portions ?? 1));
  const [prepMinutes, setPrepMinutes] = useState(String(recipe?.prep_minutes ?? 5));
  const [laborOverhead, setLaborOverhead] = useState(String(recipe?.labor_overhead ?? 0));
  const [notes, setNotes] = useState(recipe?.notes || '');
  const [linkProductId, setLinkProductId] = useState('');

  const [rows, setRows] = useState<EditableRow[]>(() => {
    if (recipe && recipe.items.length > 0) {
      return recipe.items.map((it, idx) => ({
        rowKey: `${it.id}_${idx}`,
        ingredientId: it.ingredient_id || '',
        ingredientName: it.ingredient_name,
        quantity: String(it.quantity),
        unit: it.unit || 'g',
        lossFactorPct: String(it.loss_factor_pct || 0),
        itemCost: it.unit_cost_ref !== null ? it.currentCost.toFixed(2) : '',
        manualCostTouched: it.unit_cost_ref !== null,
      }));
    }
    return [makeEmptyRow()];
  });

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Unlinked products in the selected category for optional direct linking on creation
  const linkableProducts = useMemo(() => {
    if (mode !== 'create') return [];
    return products
      .filter((p) => p.category === category && !p.recipe_id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [mode, products, category]);

  const updateRow = (rowKey: string, updater: (prev: EditableRow) => EditableRow) => {
    setRows((prev) => prev.map((r) => (r.rowKey === rowKey ? updater(r) : r)));
  };

  const handleSelectIngredient = (rowKey: string, ingId: string) => {
    const ing = ingById.get(ingId);
    updateRow(rowKey, (prev) => {
      if (!ing) {
        return { ...prev, ingredientId: '' };
      }
      const nextUnit =
        prev.unit ||
        (ing.unit.toLowerCase() === 'kg' ? 'g' : ing.unit.toLowerCase() === 'l' ? 'ml' : 'un');
      return {
        ...prev,
        ingredientId: ing.id,
        ingredientName: prev.ingredientName.trim() ? prev.ingredientName : ing.name,
        unit: nextUnit,
      };
    });
  };

  const handleQuantityChange = (rowKey: string, nextQtyStr: string) => {
    updateRow(rowKey, (prev) => {
      const oldQty = Number(prev.quantity.replace(',', '.'));
      const newQty = Number(nextQtyStr.replace(',', '.'));
      let nextCost = prev.itemCost;
      if (
        prev.manualCostTouched &&
        prev.itemCost.trim() !== '' &&
        Number.isFinite(oldQty) &&
        oldQty > 0 &&
        Number.isFinite(newQty) &&
        newQty >= 0
      ) {
        const oldCost = Number(prev.itemCost.replace(',', '.'));
        if (Number.isFinite(oldCost) && oldCost >= 0) {
          nextCost = ((oldCost / oldQty) * newQty).toFixed(2);
        }
      }
      return { ...prev, quantity: nextQtyStr, itemCost: nextCost };
    });
  };

  const computedSummary = useMemo(() => {
    let totalWeight = 0;
    let totalCost = 0;

    for (const r of rows) {
      const qty = Math.max(0, Number(r.quantity.replace(',', '.')) || 0);
      const loss = Math.min(95, Math.max(0, Number(r.lossFactorPct.replace(',', '.')) || 0));
      totalWeight += qty;
      const manualNum = r.itemCost.trim() !== '' ? Number(r.itemCost.replace(',', '.')) : NaN;
      if (r.manualCostTouched && Number.isFinite(manualNum) && manualNum >= 0) {
        totalCost += manualNum;
      } else {
        const ing = r.ingredientId ? ingById.get(r.ingredientId) : undefined;
        totalCost += computeRawAutoCost(ing, qty, r.unit, loss);
      }
    }

    const yieldP = Math.max(1, Number(yieldPortions.replace(',', '.')) || 1);
    const overhead = Math.max(0, Number(laborOverhead.replace(',', '.')) || 0);
    const perPortion = (totalCost + overhead) / yieldP;

    return {
      totalWeight: Number(totalWeight.toFixed(1)),
      totalCost: Number(totalCost.toFixed(2)),
      perPortion: Number(perPortion.toFixed(2)),
    };
  }, [rows, ingById, yieldPortions, laborOverhead]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!name.trim()) {
      setErrorMsg('Informe o nome da ficha técnica.');
      return;
    }

    const parsedItems: FsRecipeItem[] = [];
    for (const r of rows) {
      const cleanName = r.ingredientName.trim();
      if (!cleanName) continue;
      const qty = Math.max(0, Number(r.quantity.replace(',', '.')) || 0);
      const loss = Math.min(95, Math.max(0, Number(r.lossFactorPct.replace(',', '.')) || 0));
      const ing = r.ingredientId ? ingById.get(r.ingredientId) : undefined;
      const latestIngPrice = getLatestIngredientPrice(ing);
      const effQty = qty / Math.max(0.01, 1 - loss / 100);

      let unitCostRef: number | null = null;
      let refBasePrice: number | null = null;

      const manualNum = r.itemCost.trim() !== '' ? Number(r.itemCost.replace(',', '.')) : NaN;
      if (r.manualCostTouched && Number.isFinite(manualNum) && manualNum >= 0) {
        unitCostRef = effQty > 0 ? Number((manualNum / effQty).toFixed(6)) : 0;
        refBasePrice = ing && latestIngPrice > 0 ? latestIngPrice : null;
      } else if (!ing && Number.isFinite(manualNum) && manualNum >= 0) {
        unitCostRef = effQty > 0 ? Number((manualNum / effQty).toFixed(6)) : 0;
      }

      parsedItems.push({
        ingredientId: ing?.id || '',
        ingredientName: cleanName,
        unit: r.unit || 'g',
        quantity: qty,
        lossFactorPct: loss,
        unitCostRef,
        refBasePrice,
      });
    }

    if (parsedItems.length === 0) {
      setErrorMsg('Adicione pelo menos um ingrediente ou embalagem na ficha técnica.');
      return;
    }

    await onSave({
      name: name.trim(),
      category,
      subcategory: subcategory.trim(),
      yieldPortions: Math.max(1, Number(yieldPortions.replace(',', '.')) || 1),
      prepMinutes: Math.max(0, Number(prepMinutes.replace(',', '.')) || 0),
      laborOverhead: Math.max(0, Number(laborOverhead.replace(',', '.')) || 0),
      notes: notes.trim(),
      items: parsedItems,
      linkProductId: mode === 'create' && linkProductId ? linkProductId : null,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'create' ? 'Nova Ficha Técnica' : 'Editar Ficha Técnica'}
    >
      <div className="w-full max-w-4xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl my-auto max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {mode === 'create' ? 'Nova Ficha Técnica Unitária (1 un)' : `Editar Ficha — ${recipe?.name}`}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Vincule insumos da Planilha de Custos para correção mensal automática ou informe o custo exato do item.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="flex-1 overflow-y-auto p-6 space-y-5"
        >
          {errorMsg && (
            <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {/* Basic Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nome da Ficha Técnica
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Wrap Frango Caesar"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Aba / Categoria
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
              >
                {MENU_CATEGORY_NAMES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Subgrupo (opcional)
              </label>
              <input
                type="text"
                value={subcategory}
                onChange={(e) => setSubcategory(e.target.value)}
                placeholder="Ex: Clássicos, Na vibe do Frango, Meia Salada"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Rendimento (un)
              </label>
              <input
                type="number"
                min="1"
                step="1"
                value={yieldPortions}
                onChange={(e) => setYieldPortions(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Preparo (min)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={prepMinutes}
                onChange={(e) => setPrepMinutes(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          {mode === 'create' && linkableProducts.length > 0 && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 shrink-0">
                <Link2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                Vincular automaticamente ao produto:
              </div>
              <select
                value={linkProductId}
                onChange={(e) => {
                  const pid = e.target.value;
                  setLinkProductId(pid);
                  const found = linkableProducts.find((p) => p.id === pid);
                  if (found && !name.trim()) {
                    setName(found.name);
                    if (found.subcategory) setSubcategory(found.subcategory);
                  }
                }}
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
              >
                <option value="">Não vincular agora (apenas salvar ficha)</option>
                {linkableProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Ingredients Composition Table */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                Composição da Ficha ({rows.length}/30 itens)
              </h3>
              <button
                type="button"
                disabled={rows.length >= 30}
                onClick={() => setRows((prev) => [...prev, makeEmptyRow()])}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950 disabled:opacity-40 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar Item
              </button>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] font-medium text-slate-500">
                    <th className="py-2 pl-3 pr-2 min-w-[160px]">Item na Ficha</th>
                    <th className="py-2 px-2 min-w-[180px]">Vínculo Planilha (opcional)</th>
                    <th className="py-2 px-2 w-24 text-right">Qtd.</th>
                    <th className="py-2 px-2 w-20">Un.</th>
                    <th className="py-2 px-2 w-28 text-right">Custo (R$)</th>
                    <th className="py-2 pl-1 pr-2 w-9" aria-label="Remover" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {rows.map((r) => {
                    const ing = r.ingredientId ? ingById.get(r.ingredientId) : undefined;
                    const qtyNum = Math.max(0, Number(r.quantity.replace(',', '.')) || 0);
                    const lossNum = Math.min(95, Math.max(0, Number(r.lossFactorPct.replace(',', '.')) || 0));
                    const autoPreview = computeRawAutoCost(ing, qtyNum, r.unit, lossNum);

                    return (
                      <tr key={r.rowKey}>
                        <td className="py-1.5 pl-3 pr-1.5">
                          <input
                            type="text"
                            value={r.ingredientName}
                            onChange={(e) =>
                              updateRow(r.rowKey, (prev) => ({
                                ...prev,
                                ingredientName: e.target.value,
                              }))
                            }
                            placeholder="Ex: frango, guardanapo..."
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
                          />
                        </td>
                        <td className="py-1.5 px-1.5">
                          <select
                            value={r.ingredientId}
                            onChange={(e) => handleSelectIngredient(r.rowKey, e.target.value)}
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs text-slate-700 dark:text-slate-300 focus:border-emerald-600 focus:outline-none"
                          >
                            <option value="">Sem vínculo (custo fixo)</option>
                            {sortedIngredients.map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.name} ({i.unit})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-1.5 px-1.5">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={r.quantity}
                            onChange={(e) => handleQuantityChange(r.rowKey, e.target.value)}
                            placeholder="100"
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-right text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
                          />
                        </td>
                        <td className="py-1.5 px-1.5">
                          <select
                            value={r.unit}
                            onChange={(e) =>
                              updateRow(r.rowKey, (prev) => ({ ...prev, unit: e.target.value }))
                            }
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1 text-xs font-mono text-slate-800 dark:text-slate-200 focus:border-emerald-600 focus:outline-none"
                          >
                            <option value="g">g</option>
                            <option value="un">un</option>
                            <option value="kg">kg</option>
                            <option value="ml">ml</option>
                            <option value="L">L</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-1.5">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={r.itemCost}
                            onChange={(e) => {
                              const val = e.target.value;
                              updateRow(r.rowKey, (prev) => ({
                                ...prev,
                                itemCost: val,
                                manualCostTouched: val.trim() !== '',
                              }));
                            }}
                            placeholder={
                              autoPreview > 0 ? autoPreview.toFixed(2) : '0,00'
                            }
                            title={
                              r.manualCostTouched
                                ? 'Custo calibrado do item (apague para usar cálculo bruto da planilha)'
                                : ing
                                  ? `Calculado automaticamente pela planilha: ${formatCurrencyBRL(autoPreview)}`
                                  : 'Informe o custo deste item em R$'
                            }
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-right text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
                          />
                        </td>
                        <td className="py-1.5 pl-1 pr-2 text-right">
                          <button
                            type="button"
                            disabled={rows.length === 1}
                            onClick={() =>
                              setRows((prev) => prev.filter((x) => x.rowKey !== r.rowKey))
                            }
                            className="p-1 rounded text-slate-400 hover:text-red-700 disabled:opacity-30"
                            aria-label="Remover linha"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Optional Overhead & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Custo Extra / Mão de Obra (R$)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={laborOverhead}
                onChange={(e) => setLaborOverhead(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Observações (opcional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: Montagem padrão delivery com embalagem inclusa"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
              />
            </div>
          </div>

          {/* Live Cost Summary Bar + Actions */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-5 text-xs font-mono tabular-nums">
              <div>
                <span className="block text-[10px] font-sans text-slate-400">Peso / Qtd. Total</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {computedSummary.totalWeight} g/un
                </span>
              </div>
              <div>
                <span className="block text-[10px] font-sans text-slate-400">Custo Unitário (1 un)</span>
                <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                  {formatCurrencyBRL(computedSummary.perPortion)}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
              >
                {saving
                  ? 'Salvando...'
                  : mode === 'create'
                    ? 'Criar Ficha Técnica'
                    : 'Salvar Alterações'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
