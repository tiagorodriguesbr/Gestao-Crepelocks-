import React, { useMemo, useState } from 'react';
import {
  Plus,
  Check,
  X,
  RotateCcw,
  PieChart,
  Trash2,
  ChevronDown,
  ChevronRight,
  Search,
  SlidersHorizontal,
  CopyCheck,
  LayoutList,
  CalendarRange,
  Pencil,
  BookOpenCheck,
} from 'lucide-react';
import { formatCurrencyBRL, formatMonthShort } from '../lib/api';
import {
  MENU_CATEGORY_NAMES,
  OFFICIAL_MENU_PRODUCTS,
  PRODUCT_MENU_TABS,
} from '../lib/menuCatalog';
import { OFFICIAL_TECHNICAL_SHEETS } from '../lib/technicalSheetsCatalog';
import {
  createProductFs,
  createRecipeFs,
  deleteProductFs,
  deleteRecipeFs,
  syncOfficialMenuCatalogFs,
  updateProductMetaFs,
  updateProductMonthCellFs,
  updateRecipeFs,
} from '../lib/firestoreStore';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { RecipeEditorModal, type RecipeEditorPayload } from '../components/RecipeEditorModal';
import type {
  ActiveTab,
  AuthUser,
  FsIngredientDoc,
  FsRecipeDoc,
  ProductDetail,
  RecipeDetail,
  StoreDoc,
} from '../types';

interface RecipesCmvViewProps {
  user: AuthUser;
  store: StoreDoc | null;
  months: string[];
  ingredients: FsIngredientDoc[];
  rawRecipes: FsRecipeDoc[];
  recipes: RecipeDetail[];
  products: ProductDetail[];
  loading: boolean;
  syncingOfficial?: boolean;
  onNavigate: (tab: ActiveTab) => void;
  onNotify: (msg: string, tone?: 'info' | 'warn' | 'error') => void;
}

type CellField = 'cost' | 'price';
type ProjectionLayout = 'table' | 'cards';

function formatItemUnitCost(unitCost: number, unit: string): string {
  const u = (unit || '').trim().toLowerCase();
  if (u === 'g') {
    return `${formatCurrencyBRL(unitCost * 1000)}/kg`;
  }
  if (u === 'ml') {
    return `${formatCurrencyBRL(unitCost * 1000)}/L`;
  }
  return `${formatCurrencyBRL(unitCost)}/${unit || 'un'}`;
}

export const RecipesCmvView: React.FC<RecipesCmvViewProps> = ({
  user,
  store,
  months,
  ingredients,
  rawRecipes,
  recipes,
  products,
  loading,
  syncingOfficial = false,
  onNavigate,
  onNotify,
}) => {
  const [subMode, setSubMode] = useState<'projection' | 'sheets'>('projection');
  const [activeCategory, setActiveCategory] = useState<string>(PRODUCT_MENU_TABS[0].label);
  const [layoutMode, setLayoutMode] = useState<ProjectionLayout>('table');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [search, setSearch] = useState('');
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [expandedProductIds, setExpandedProductIds] = useState<Record<string, boolean>>({});
  const [expandedRecipeIds, setExpandedRecipeIds] = useState<Record<string, boolean>>({});

  // Inline cell editing for Cost (auto -> manual) or Selling Price per product & month
  const [editingCell, setEditingCell] = useState<{
    productId: string;
    ym: string;
    field: CellField;
  } | null>(null);
  const [cellValue, setCellValue] = useState('');
  const [savingCell, setSavingCell] = useState(false);

  // Manual sync modal (only shown from empty state if store was explicitly created empty)
  const [syncingCatalog, setSyncingCatalog] = useState(false);

  // Edit product commercial params modal
  const [editMetaTarget, setEditMetaTarget] = useState<ProductDetail | null>(null);
  const [metaForm, setMetaForm] = useState({
    name: '',
    category: PRODUCT_MENU_TABS[0].label,
    subcategory: '',
    packagingCost: '0',
    targetMarginPct: '58',
    monthlyVolume: '0',
    recipeId: '',
  });

  // New product modal
  const [showNewModal, setShowNewModal] = useState(false);
  const [newForm, setNewForm] = useState({
    name: '',
    sku: '',
    category: PRODUCT_MENU_TABS[0].label,
    subcategory: '',
    recipeId: '',
    sellingPrice: '',
    initialManualCost: '',
    packagingCost: '1.74',
    targetMarginPct: '58',
    monthlyVolume: '0',
  });
  const [savingModal, setSavingModal] = useState(false);

  // Delete product dialog
  const [deleteTarget, setDeleteTarget] = useState<ProductDetail | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Recipe Create / Edit / Delete states
  const [recipeEditorState, setRecipeEditorState] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    recipe: RecipeDetail | null;
  }>({ open: false, mode: 'create', recipe: null });
  const [savingRecipe, setSavingRecipe] = useState(false);
  const [deleteRecipeTarget, setDeleteRecipeTarget] = useState<RecipeDetail | null>(null);
  const [deletingRecipe, setDeletingRecipe] = useState(false);

  const latestMonth = months[months.length - 1] || '2026-11';
  const focusMonth = selectedMonth && months.includes(selectedMonth) ? selectedMonth : latestMonth;

  const visibleMonths = useMemo(
    () => (showAllMonths ? months : months.slice(-6)),
    [months, showAllMonths],
  );

  // Count per category tab (Products)
  const productCountsByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    for (const tab of PRODUCT_MENU_TABS) map[tab.label] = 0;
    for (const p of products) {
      map[p.category] = (map[p.category] || 0) + 1;
    }
    return map;
  }, [products]);

  // Count per category tab (Technical Sheets)
  const recipeCountsByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    for (const tab of PRODUCT_MENU_TABS) map[tab.label] = 0;
    for (const r of recipes) {
      map[r.category] = (map[r.category] || 0) + 1;
    }
    return map;
  }, [recipes]);

  const activeCountsByCategory =
    subMode === 'projection' ? productCountsByCategory : recipeCountsByCategory;

  // Extra custom categories beyond the 12 official tabs
  const extraCategories = useMemo(() => {
    const officialSet = new Set(MENU_CATEGORY_NAMES);
    const extras = new Set<string>();
    for (const p of products) {
      if (p.category && !officialSet.has(p.category)) extras.add(p.category);
    }
    for (const r of recipes) {
      if (r.category && !officialSet.has(r.category)) extras.add(r.category);
    }
    return Array.from(extras).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [products, recipes]);

  // Filtered products in active tab
  const tabProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (activeCategory !== '__ALL__' && p.category !== activeCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.subcategory.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, activeCategory, search]);

  const globalProductSearchCount = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q || activeCategory === '__ALL__') return 0;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.subcategory.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q),
    ).length;
  }, [products, search, activeCategory]);

  // Group displayed products by subcategory (or by category when viewing "__ALL__")
  const groupedProducts = useMemo(() => {
    const groups: Array<{ key: string; label: string; items: ProductDetail[] }> = [];
    const byKey = new Map<string, { key: string; label: string; items: ProductDetail[] }>();

    for (const p of tabProducts) {
      const grpLabel =
        activeCategory === '__ALL__'
          ? p.subcategory
            ? `${p.category} · ${p.subcategory}`
            : p.category
          : p.subcategory || '';
      const grpKey = grpLabel || '__DEFAULT__';
      let bucket = byKey.get(grpKey);
      if (!bucket) {
        bucket = { key: grpKey, label: grpLabel, items: [] };
        byKey.set(grpKey, bucket);
        groups.push(bucket);
      }
      bucket.items.push(p);
    }
    return groups;
  }, [tabProducts, activeCategory]);

  // Filtered technical sheets in active tab (also searches inside ingredient names!)
  const tabRecipes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recipes.filter((r) => {
      if (activeCategory !== '__ALL__' && r.category !== activeCategory) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.subcategory.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.items.some((it) => it.ingredient_name.toLowerCase().includes(q))
      );
    });
  }, [recipes, activeCategory, search]);

  const globalRecipeSearchCount = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q || activeCategory === '__ALL__') return 0;
    return recipes.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.subcategory.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.items.some((it) => it.ingredient_name.toLowerCase().includes(q)),
    ).length;
  }, [recipes, search, activeCategory]);

  // Group displayed technical sheets by subcategory (exact same structure as Cardápio & Projeção CMV)
  const groupedRecipes = useMemo(() => {
    const groups: Array<{ key: string; label: string; items: RecipeDetail[] }> = [];
    const byKey = new Map<string, { key: string; label: string; items: RecipeDetail[] }>();

    for (const r of tabRecipes) {
      const grpLabel =
        activeCategory === '__ALL__'
          ? r.subcategory
            ? `${r.category} · ${r.subcategory}`
            : r.category
          : r.subcategory || '';
      const grpKey = grpLabel || '__DEFAULT__';
      let bucket = byKey.get(grpKey);
      if (!bucket) {
        bucket = { key: grpKey, label: grpLabel, items: [] };
        byKey.set(grpKey, bucket);
        groups.push(bucket);
      }
      bucket.items.push(r);
    }
    return groups;
  }, [tabRecipes, activeCategory]);

  // Map recipeId -> linked products count for quick context on technical sheet rows
  const linkedProductByRecipeId = useMemo(() => {
    const map = new Map<string, ProductDetail>();
    for (const p of products) {
      if (p.recipe_id && !map.has(p.recipe_id)) {
        map.set(p.recipe_id, p);
      }
    }
    return map;
  }, [products]);

  // KPIs scoped to active tab (Projection mode)
  const projectionStats = useMemo(() => {
    const scope =
      activeCategory === '__ALL__'
        ? products
        : products.filter((p) => p.category === activeCategory);
    const priced = scope.filter((p) => p.monthly[focusMonth]?.hasPrice);
    const pricedWithCost = priced.filter((p) => p.monthly[focusMonth]?.hasCost);
    const withAutoCost = scope.filter((p) => p.monthly[focusMonth]?.hasCost);

    const avgCmv =
      pricedWithCost.length > 0
        ? pricedWithCost.reduce((s, p) => s + (p.monthly[focusMonth]?.cmvPct ?? 0), 0) /
          pricedWithCost.length
        : 0;
    const avgMargin =
      priced.length > 0
        ? priced.reduce((s, p) => s + (p.monthly[focusMonth]?.marginPct ?? 0), 0) / priced.length
        : 0;
    const belowCount = priced.filter((p) => p.monthly[focusMonth]?.belowTarget).length;

    return {
      totalInTab: scope.length,
      pricedCount: priced.length,
      withCostCount: withAutoCost.length,
      avgCmv,
      avgMargin,
      belowCount,
    };
  }, [products, activeCategory, focusMonth]);

  // KPIs scoped to active tab (Technical Sheets mode)
  const sheetStats = useMemo(() => {
    const scope =
      activeCategory === '__ALL__'
        ? recipes
        : recipes.filter((r) => r.category === activeCategory);
    if (scope.length === 0) {
      return {
        countInTab: 0,
        avgCost: 0,
        minCost: 0,
        maxCost: 0,
        avgInflation: 0,
      };
    }
    const costs = scope.map((r) => r.costPerPortion);
    const avgCost = costs.reduce((s, v) => s + v, 0) / scope.length;
    const minCost = Math.min(...costs);
    const maxCost = Math.max(...costs);
    const avgInflation = scope.reduce((s, r) => s + r.inflation12mPct, 0) / scope.length;
    return {
      countInTab: scope.length,
      avgCost,
      minCost,
      maxCost,
      avgInflation,
    };
  }, [recipes, activeCategory]);

  const toggleProductExpand = (id: string) => {
    setExpandedProductIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleRecipeExpand = (id: string) => {
    setExpandedRecipeIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const allTabRecipesExpanded =
    tabRecipes.length > 0 && tabRecipes.every((r) => Boolean(expandedRecipeIds[r.id]));

  const toggleExpandAllTabRecipes = () => {
    if (allTabRecipesExpanded) {
      setExpandedRecipeIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const r of tabRecipes) next[r.id] = true;
      setExpandedRecipeIds(next);
    }
  };

  const startCellEdit = (productId: string, ym: string, field: CellField, currentVal: number) => {
    setEditingCell({ productId, ym, field });
    setCellValue(currentVal > 0 ? currentVal.toFixed(2) : '');
  };

  const commitCellEdit = async (product: ProductDetail, applyToAllMonths = false) => {
    if (!editingCell || !store) return;
    const num = Number(cellValue.replace(',', '.'));
    if (!(num > 0)) {
      onNotify('Informe um valor positivo em R$.', 'error');
      return;
    }
    setSavingCell(true);
    try {
      await updateProductMonthCellFs(
        store,
        user,
        product.rawDoc,
        editingCell.ym,
        latestMonth,
        editingCell.field === 'cost'
          ? { manualCost: num, applyToAllMonths, allMonths: months }
          : { sellingPrice: num, applyToAllMonths, allMonths: months },
      );
      setEditingCell(null);
      const scopeLabel = applyToAllMonths
        ? `todos os ${months.length} meses`
        : formatMonthShort(editingCell.ym);
      onNotify(
        editingCell.field === 'cost'
          ? `Custo manual de "${product.name}" salvo para ${scopeLabel} (CMV e margem recalculados).`
          : `Preço de venda de "${product.name}" salvo para ${scopeLabel}.`,
        'info',
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSavingCell(false);
    }
  };

  const resetManualCost = async (product: ProductDetail, ym: string) => {
    if (!store) return;
    try {
      await updateProductMonthCellFs(store, user, product.rawDoc, ym, latestMonth, {
        manualCost: null,
      });
      onNotify(
        `Custo de "${product.name}" em ${formatMonthShort(ym)} voltou para o cálculo automático da ficha técnica.`,
        'info',
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleOpenNewProductModal = () => {
    const defaultCat =
      activeCategory !== '__ALL__' ? activeCategory : PRODUCT_MENU_TABS[0].label;
    const tabMeta = PRODUCT_MENU_TABS.find((t) => t.label === defaultCat);
    setNewForm({
      name: '',
      sku: '',
      category: defaultCat,
      subcategory: '',
      recipeId: '',
      sellingPrice: '',
      initialManualCost: '',
      packagingCost: String(tabMeta?.defaultPackaging ?? 1.74),
      targetMarginPct: String(tabMeta?.defaultTargetMargin ?? 58),
      monthlyVolume: '0',
    });
    setShowNewModal(true);
  };

  const openEditMeta = (p: ProductDetail) => {
    setEditMetaTarget(p);
    setMetaForm({
      name: p.name,
      category: p.category || PRODUCT_MENU_TABS[0].label,
      subcategory: p.subcategory || '',
      packagingCost: String(p.packaging_cost),
      targetMarginPct: String(p.target_margin_pct),
      monthlyVolume: String(p.monthly_volume),
      recipeId: p.recipe_id || '',
    });
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editMetaTarget || !store) return;
    setSavingModal(true);
    try {
      await updateProductMetaFs(store, user, editMetaTarget.rawDoc, {
        name: metaForm.name,
        category: metaForm.category,
        subcategory: metaForm.subcategory,
        packagingCost: Number(metaForm.packagingCost.replace(',', '.')) || 0,
        targetMarginPct: Number(metaForm.targetMarginPct.replace(',', '.')) || 55,
        monthlyVolume: Number(metaForm.monthlyVolume) || 0,
        recipeId: metaForm.recipeId || null,
      });
      setEditMetaTarget(null);
      onNotify('Parâmetros do produto atualizados.', 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSavingModal(false);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!store) return;
    const rawSp = newForm.sellingPrice.trim();
    const sp = rawSp ? Number(rawSp.replace(',', '.')) : 0;
    if (Number.isNaN(sp) || sp < 0) {
      onNotify('Informe um preço de venda válido (ou deixe em branco para cotar depois).', 'error');
      return;
    }
    const mc = newForm.initialManualCost.trim()
      ? Number(newForm.initialManualCost.replace(',', '.'))
      : null;

    setSavingModal(true);
    try {
      await createProductFs(
        store,
        user,
        products.map((p) => p.rawDoc),
        months,
        {
          name: newForm.name,
          sku: newForm.sku || undefined,
          category: newForm.category,
          subcategory: newForm.subcategory,
          recipeId: newForm.recipeId || null,
          sellingPrice: sp,
          initialManualCost: mc && mc > 0 ? mc : null,
          packagingCost: Number(newForm.packagingCost.replace(',', '.')) || 0,
          targetMarginPct: Number(newForm.targetMarginPct.replace(',', '.')) || 58,
          monthlyVolume: Number(newForm.monthlyVolume) || 0,
        },
      );
      setShowNewModal(false);
      setActiveCategory(newForm.category);
      onNotify(`Produto "${newForm.name.trim()}" adicionado na aba ${newForm.category}.`, 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSavingModal(false);
    }
  };

  const handleDeleteProduct = async () => {
    if (!deleteTarget || !store) return;
    setDeleting(true);
    try {
      await deleteProductFs(store, user, deleteTarget.rawDoc);
      setDeleteTarget(null);
      onNotify(`Produto "${deleteTarget.name}" removido.`, 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  // Recipe CRUD Handlers
  const handleSaveRecipe = async (payload: RecipeEditorPayload) => {
    if (!store) return;
    setSavingRecipe(true);
    try {
      if (recipeEditorState.mode === 'create') {
        await createRecipeFs(store, user, rawRecipes, payload);
        setActiveCategory(payload.category);
        onNotify(
          `Ficha técnica "${payload.name}" criada na aba ${payload.category}.`,
          'info',
        );
      } else if (recipeEditorState.recipe) {
        await updateRecipeFs(store, user, recipeEditorState.recipe.rawDoc, payload);
        onNotify(`Ficha técnica "${payload.name}" atualizada.`, 'info');
      }
      setRecipeEditorState({ open: false, mode: 'create', recipe: null });
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSavingRecipe(false);
    }
  };

  const handleDeleteRecipe = async () => {
    if (!deleteRecipeTarget || !store) return;
    setDeletingRecipe(true);
    try {
      await deleteRecipeFs(
        store,
        user,
        deleteRecipeTarget.rawDoc,
        products.map((p) => p.rawDoc),
      );
      setDeleteRecipeTarget(null);
      onNotify(`Ficha técnica "${deleteRecipeTarget.name}" removida.`, 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setDeletingRecipe(false);
    }
  };

  // Fallback sync for a brand-new empty store (when Master creates a store in "Base Vazia" mode)
  const handlePopulateEmptyStore = async () => {
    if (!store) return;
    setSyncingCatalog(true);
    try {
      const res = await syncOfficialMenuCatalogFs(
        store,
        user,
        ingredients,
        rawRecipes,
        products.map((p) => p.rawDoc),
        'upgrade_official',
      );
      onNotify(
        `Base oficial populada em "${store.name}": ${res.updatedRecipes} fichas técnicas e ${res.totalProducts} produtos.`,
        'info',
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSyncingCatalog(false);
    }
  };

  // Reusable 4-row month-by-month projection grid for a single product
  const renderProductMonthlyMatrix = (p: ProductDetail, embedded = false) => {
    return (
      <div className={`overflow-x-auto ${embedded ? 'bg-slate-50/70 dark:bg-slate-950/50' : ''}`}>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <th className="py-2 pl-5 pr-3 min-w-[185px]">Indicador Mensal (1 un)</th>
              {visibleMonths.map((ym) => (
                <th key={ym} className="py-2 px-2.5 text-right font-mono whitespace-nowrap">
                  {formatMonthShort(ym)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {/* Row 1: Custo do Mês */}
            <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
              <td className="py-2 pl-5 pr-3 font-medium text-slate-800 dark:text-slate-200">
                Custo do Mês (R$)
                <span className="block text-[10px] font-normal text-slate-400">
                  {p.recipe_id ? 'Auto da ficha · clique p/ editar' : 'Clique para informar custo'}
                </span>
              </td>
              {visibleMonths.map((ym) => {
                const cell = p.monthly[ym];
                const isEditing =
                  editingCell?.productId === p.id &&
                  editingCell?.ym === ym &&
                  editingCell?.field === 'cost';
                return (
                  <td key={ym} className="py-1.5 px-2 text-right font-mono tabular-nums">
                    {isEditing ? (
                      <div className="inline-flex items-center gap-0.5 justify-end">
                        <input
                          type="text"
                          autoFocus
                          value={cellValue}
                          onChange={(e) => setCellValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitCellEdit(p, false);
                            if (e.key === 'Escape') setEditingCell(null);
                          }}
                          className="w-16 rounded border border-emerald-600 bg-white dark:bg-slate-950 px-1.5 py-0.5 text-right text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={savingCell}
                          onClick={() => void commitCellEdit(p, false)}
                          className="p-0.5 text-emerald-700 dark:text-emerald-400"
                          title="Salvar apenas neste mês"
                          aria-label="Salvar custo neste mês"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={savingCell}
                          onClick={() => void commitCellEdit(p, true)}
                          className="p-0.5 text-slate-500 hover:text-emerald-700 dark:hover:text-emerald-400"
                          title={`Aplicar em todos os ${months.length} meses`}
                          aria-label="Aplicar custo em todos os meses"
                        >
                          <CopyCheck className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCell(null)}
                          className="p-0.5 text-slate-400"
                          aria-label="Cancelar"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            startCellEdit(p.id, ym, 'cost', cell?.effectiveCost ?? 0)
                          }
                          title={
                            cell?.isManualCost
                              ? `Custo manual${cell.autoCost > 0 ? ` (automático: ${formatCurrencyBRL(cell.autoCost)})` : ''}. Clique para alterar.`
                              : cell?.hasCost
                                ? 'Custo automático da ficha técnica unitária. Clique para ajustar manualmente.'
                                : 'Sem custo lançado. Clique para informar o custo deste mês.'
                          }
                          className={`rounded px-1.5 py-0.5 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors ${
                            cell?.isManualCost
                              ? 'font-semibold text-amber-700 dark:text-amber-400'
                              : cell?.hasCost
                                ? 'text-slate-800 dark:text-slate-200'
                                : 'text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400'
                          }`}
                        >
                          {cell?.hasCost ? formatCurrencyBRL(cell.effectiveCost) : '—'}
                        </button>
                        {cell?.isManualCost && cell.autoCost > 0 && (
                          <button
                            type="button"
                            onClick={() => void resetManualCost(p, ym)}
                            title={`Voltar para custo automático (${formatCurrencyBRL(cell.autoCost)})`}
                            className="p-0.5 text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400"
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>

            {/* Row 2: Preço de Venda */}
            <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
              <td className="py-2 pl-5 pr-3 font-medium text-slate-800 dark:text-slate-200">
                Preço de Venda (R$)
                <span className="block text-[10px] font-normal text-slate-400">
                  Clique p/ informar mês ou replicar
                </span>
              </td>
              {visibleMonths.map((ym) => {
                const cell = p.monthly[ym];
                const isEditing =
                  editingCell?.productId === p.id &&
                  editingCell?.ym === ym &&
                  editingCell?.field === 'price';
                return (
                  <td key={ym} className="py-1.5 px-2 text-right font-mono tabular-nums">
                    {isEditing ? (
                      <div className="inline-flex items-center gap-0.5 justify-end">
                        <input
                          type="text"
                          autoFocus
                          value={cellValue}
                          onChange={(e) => setCellValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitCellEdit(p, false);
                            if (e.key === 'Escape') setEditingCell(null);
                          }}
                          className="w-16 rounded border border-emerald-600 bg-white dark:bg-slate-950 px-1.5 py-0.5 text-right text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={savingCell}
                          onClick={() => void commitCellEdit(p, false)}
                          className="p-0.5 text-emerald-700 dark:text-emerald-400"
                          title="Salvar apenas neste mês"
                          aria-label="Salvar preço neste mês"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={savingCell}
                          onClick={() => void commitCellEdit(p, true)}
                          className="p-0.5 text-slate-500 hover:text-emerald-700 dark:hover:text-emerald-400"
                          title={`Aplicar em todos os ${months.length} meses`}
                          aria-label="Aplicar preço em todos os meses"
                        >
                          <CopyCheck className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCell(null)}
                          className="p-0.5 text-slate-400"
                          aria-label="Cancelar"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          startCellEdit(p.id, ym, 'price', cell?.sellingPrice ?? 0)
                        }
                        title="Clique para editar o preço de venda neste mês"
                        className={`rounded px-1.5 py-0.5 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors ${
                          cell?.hasPrice
                            ? 'text-slate-900 dark:text-slate-100 font-medium'
                            : 'text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400'
                        }`}
                      >
                        {cell?.hasPrice ? formatCurrencyBRL(cell.sellingPrice) : '—'}
                      </button>
                    )}
                  </td>
                );
              })}
            </tr>

            {/* Row 3: CMV (%) */}
            <tr className="bg-slate-50/40 dark:bg-slate-950/20">
              <td className="py-1.5 pl-5 pr-3 font-medium text-slate-600 dark:text-slate-400">
                CMV Automático (%)
              </td>
              {visibleMonths.map((ym) => {
                const cell = p.monthly[ym];
                return (
                  <td
                    key={ym}
                    className={`py-1.5 px-2.5 text-right font-mono tabular-nums font-semibold ${
                      !cell?.hasPrice || !cell?.hasCost
                        ? 'text-slate-400 font-normal'
                        : cell.belowTarget
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {cell?.hasPrice && cell?.hasCost
                      ? `${cell.cmvPct.toFixed(1).replace('.', ',')}%`
                      : '—'}
                  </td>
                );
              })}
            </tr>

            {/* Row 4: Margem (% / R$) */}
            <tr className="bg-slate-50/40 dark:bg-slate-950/20">
              <td className="py-2 pl-5 pr-3 font-semibold text-slate-800 dark:text-slate-200">
                Margem Bruta (% / R$)
              </td>
              {visibleMonths.map((ym) => {
                const cell = p.monthly[ym];
                return (
                  <td key={ym} className="py-1.5 px-2.5 text-right font-mono tabular-nums">
                    {cell?.hasPrice && cell?.hasCost ? (
                      <>
                        <span
                          className={`block font-semibold ${
                            cell.belowTarget
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {cell.marginPct.toFixed(1).replace('.', ',')}%
                        </span>
                        <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                          {formatCurrencyBRL(cell.marginValue)}
                        </span>
                      </>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-72 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-12 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
        <div className="h-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {store?.name || 'Loja'} · 12 abas de cardápio · Custo unitário (1 un) integrado às fichas técnicas e à planilha de insumos
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Receitas, Projeção Mensal e CMV
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {syncingOfficial && (
            <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium whitespace-nowrap">
              Atualizando base de fichas...
            </span>
          )}
          <button
            type="button"
            onClick={() => onNavigate('recipes-charts')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <PieChart className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            Gráficos de CMV
          </button>
          {subMode === 'projection' ? (
            <button
              type="button"
              disabled={!store}
              onClick={handleOpenNewProductModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Novo Produto
            </button>
          ) : (
            <button
              type="button"
              disabled={!store}
              onClick={() =>
                setRecipeEditorState({ open: true, mode: 'create', recipe: null })
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Nova Ficha Técnica
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip (Adapts cleanly to Projection vs Technical Sheets mode & active tab) */}
      {subMode === 'projection' ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Itens na Aba ({formatMonthShort(focusMonth)})
            </p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {projectionStats.pricedCount}{' '}
              <span className="text-xs font-normal text-slate-400">
                / {projectionStats.totalInTab} precificados
              </span>
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              CMV Médio (cotados)
            </p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {projectionStats.avgCmv > 0
                ? `${projectionStats.avgCmv.toFixed(1).replace('.', ',')}%`
                : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Margem Bruta Média
            </p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {projectionStats.avgMargin > 0
                ? `${projectionStats.avgMargin.toFixed(1).replace('.', ',')}%`
                : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Abaixo da Meta
            </p>
            <p
              className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
                projectionStats.belowCount > 0
                  ? 'text-red-700 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {projectionStats.belowCount}{' '}
              <span className="text-xs font-normal text-slate-400">
                / {projectionStats.pricedCount}
              </span>
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Fichas na Aba
            </p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {sheetStats.countInTab}{' '}
              <span className="text-xs font-normal text-slate-400">
                / {recipes.length} total
              </span>
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Custo Unitário Médio (1 un)
            </p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {sheetStats.countInTab > 0 ? formatCurrencyBRL(sheetStats.avgCost) : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Faixa de Custo (Mín — Máx)
            </p>
            <p className="mt-1.5 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {sheetStats.countInTab > 0
                ? `${formatCurrencyBRL(sheetStats.minCost)} — ${formatCurrencyBRL(sheetStats.maxCost)}`
                : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Inflação Média 12M
            </p>
            <p
              className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
                sheetStats.avgInflation > 8
                  ? 'text-red-700 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {sheetStats.countInTab > 0
                ? `${sheetStats.avgInflation >= 0 ? '+' : ''}${sheetStats.avgInflation.toFixed(1).replace('.', ',')}%`
                : '—'}
            </p>
          </div>
        </div>
      )}

      {/* Unified Top Switch + Search/Controls + 12-Tab Strip (SHARED across BOTH modes) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          {/* Primary view switch: Cardápio & CMV vs Fichas Técnicas */}
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-1 bg-slate-50 dark:bg-slate-950 self-start">
            <button
              type="button"
              onClick={() => setSubMode('projection')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                subMode === 'projection'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Cardápio &amp; Projeção CMV ({products.length})
            </button>
            <button
              type="button"
              onClick={() => setSubMode('sheets')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                subMode === 'sheets'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Fichas Técnicas Unitárias ({recipes.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Shared Search Bar */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  subMode === 'projection'
                    ? 'Buscar produto ou grupo...'
                    : 'Buscar ficha, insumo ou grupo...'
                }
                className="w-56 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            {subMode === 'projection' ? (
              <>
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-slate-50 dark:bg-slate-950">
                  <button
                    type="button"
                    onClick={() => setLayoutMode('table')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                      layoutMode === 'table'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <LayoutList className="w-3.5 h-3.5" />
                    Tabela Rápida
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayoutMode('cards')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                      layoutMode === 'cards'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <CalendarRange className="w-3.5 h-3.5" />
                    Matriz Mês a Mês
                  </button>
                </div>

                {layoutMode === 'table' && (
                  <select
                    aria-label="Selecionar competência da tabela"
                    value={focusMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono font-medium text-slate-800 dark:text-slate-200 focus:border-emerald-600 focus:outline-none"
                  >
                    {[...months].reverse().map((ym) => (
                      <option key={ym} value={ym}>
                        Mês: {formatMonthShort(ym)}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={() => setShowAllMonths((v) => !v)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    showAllMonths
                      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {showAllMonths ? `${months.length} meses` : '6 meses'}
                </button>
              </>
            ) : (
              tabRecipes.length > 0 && (
                <button
                  type="button"
                  onClick={toggleExpandAllTabRecipes}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {allTabRecipesExpanded ? 'Recolher todas' : 'Expandir todas'}
                </button>
              )
            )}
          </div>
        </div>

        {/* 12 Official Category Sub-Tabs Strip (Unified for Cardápio & Projeção CMV + Fichas Técnicas) */}
        <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-slate-950/40 overflow-x-auto">
          <div
            className="flex items-center gap-1.5 min-w-max"
            role="tablist"
            aria-label="Abas de categorias do cardápio e fichas técnicas"
          >
            {PRODUCT_MENU_TABS.map((tab) => {
              const count = activeCountsByCategory[tab.label] || 0;
              const isActive = activeCategory === tab.label;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveCategory(tab.label)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap border ${
                    isActive
                      ? 'bg-emerald-700 border-emerald-700 text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.shortLabel}{' '}
                  <span
                    className={`font-mono text-[11px] ${
                      isActive ? 'text-emerald-100' : 'text-slate-400'
                    }`}
                  >
                    ({count})
                  </span>
                </button>
              );
            })}
            {extraCategories.map((catName) => {
              const count = activeCountsByCategory[catName] || 0;
              const isActive = activeCategory === catName;
              return (
                <button
                  key={catName}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveCategory(catName)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap border ${
                    isActive
                      ? 'bg-emerald-700 border-emerald-700 text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  {catName}{' '}
                  <span
                    className={`font-mono text-[11px] ${
                      isActive ? 'text-emerald-100' : 'text-slate-400'
                    }`}
                  >
                    ({count})
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              role="tab"
              aria-selected={activeCategory === '__ALL__'}
              onClick={() => setActiveCategory('__ALL__')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap border ${
                activeCategory === '__ALL__'
                  ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300'
              }`}
            >
              Todos{' '}
              <span className="font-mono text-[11px] opacity-75">
                ({subMode === 'projection' ? products.length : recipes.length})
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* ====================================================================
          MODE 1A: HIGH-DENSITY SPREADSHEET TABLE + INLINE 12-MONTH EXPANSION
          ==================================================================== */}
      {subMode === 'projection' && layoutMode === 'table' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {tabProducts.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {search.trim()
                  ? `Nenhum produto encontrado em "${activeCategory === '__ALL__' ? 'Todos' : activeCategory}" para "${search}".`
                  : `Nenhum produto cadastrado na aba "${activeCategory}" ainda.`}
              </p>
              <div className="flex items-center justify-center gap-2.5 flex-wrap">
                {search.trim() && globalProductSearchCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveCategory('__ALL__')}
                    className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300"
                  >
                    Ver {globalProductSearchCount} resultado(s) em Todas as Abas
                  </button>
                )}
                {!search.trim() && products.length === 0 && store && (
                  <button
                    type="button"
                    disabled={syncingCatalog}
                    onClick={() => void handlePopulateEmptyStore()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <BookOpenCheck className="w-3.5 h-3.5" />
                    {syncingCatalog
                      ? 'Populando base...'
                      : `Popular Base Oficial (${OFFICIAL_MENU_PRODUCTS.length} produtos e ${OFFICIAL_TECHNICAL_SHEETS.length} fichas)`}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pl-4 pr-2 w-8" aria-label="Expandir meses" />
                    <th className="py-2.5 px-2 min-w-[230px]">
                      {activeCategory === '__ALL__' ? 'Produto' : activeCategory}
                    </th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                      Custo ({formatMonthShort(focusMonth)})
                    </th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                      Venda ({formatMonthShort(focusMonth)})
                    </th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">CMV (%)</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Margem (% / R$)</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap hidden md:table-cell">
                      Meta / Sugerido
                    </th>
                    <th className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {groupedProducts.map((group) => (
                    <React.Fragment key={group.key}>
                      {group.label && (
                        <tr className="bg-slate-50 dark:bg-slate-950/70 border-y border-slate-200/80 dark:border-slate-800">
                          <td
                            colSpan={8}
                            className="py-2 px-4 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400"
                          >
                            {group.label}{' '}
                            <span className="font-mono font-normal text-slate-400">
                              ({group.items.length})
                            </span>
                          </td>
                        </tr>
                      )}
                      {group.items.map((p) => {
                        const cell = p.monthly[focusMonth];
                        const isExpanded = Boolean(expandedProductIds[p.id]);
                        const isEditingCost =
                          editingCell?.productId === p.id &&
                          editingCell?.ym === focusMonth &&
                          editingCell?.field === 'cost';
                        const isEditingPrice =
                          editingCell?.productId === p.id &&
                          editingCell?.ym === focusMonth &&
                          editingCell?.field === 'price';
                        const suggested = cell?.hasCost
                          ? cell.effectiveCost / Math.max(0.05, 1 - p.target_margin_pct / 100)
                          : 0;

                        return (
                          <React.Fragment key={p.id}>
                            <tr className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors">
                              <td className="py-2.5 pl-3 pr-1">
                                <button
                                  type="button"
                                  onClick={() => toggleProductExpand(p.id)}
                                  title="Expandir projeção mês a mês"
                                  aria-label={`Expandir projeção mensal de ${p.name}`}
                                  className="p-1 rounded text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400"
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </td>

                              <td className="py-2.5 px-2">
                                <div className="font-medium text-slate-900 dark:text-slate-100 leading-snug">
                                  {p.name}
                                </div>
                                <div className="mt-0.5 flex items-center gap-2 text-[10px] text-slate-400 font-mono">
                                  <span>{p.sku}</span>
                                  <span>·</span>
                                  <span className="font-sans">
                                    {p.recipe_id ? 'Ficha técnica (1 un)' : 'Custo manual'}
                                  </span>
                                </div>
                              </td>

                              {/* Inline Custo Cell */}
                              <td className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                {isEditingCost ? (
                                  <div className="inline-flex items-center gap-0.5 justify-end">
                                    <input
                                      type="text"
                                      autoFocus
                                      value={cellValue}
                                      onChange={(e) => setCellValue(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') void commitCellEdit(p, false);
                                        if (e.key === 'Escape') setEditingCell(null);
                                      }}
                                      placeholder="0,00"
                                      className="w-18 rounded border border-emerald-600 bg-white dark:bg-slate-950 px-1.5 py-1 text-right text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      disabled={savingCell}
                                      onClick={() => void commitCellEdit(p, false)}
                                      title="Salvar apenas neste mês"
                                      className="p-0.5 text-emerald-700 dark:text-emerald-400"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={savingCell}
                                      onClick={() => void commitCellEdit(p, true)}
                                      title={`Aplicar em todos os ${months.length} meses`}
                                      className="p-0.5 text-slate-500 hover:text-emerald-700 dark:hover:text-emerald-400"
                                    >
                                      <CopyCheck className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingCell(null)}
                                      className="p-0.5 text-slate-400"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center justify-end gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        startCellEdit(p.id, focusMonth, 'cost', cell?.effectiveCost ?? 0)
                                      }
                                      className={`rounded px-2 py-1 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors ${
                                        cell?.isManualCost
                                          ? 'font-semibold text-amber-700 dark:text-amber-400'
                                          : cell?.hasCost
                                            ? 'text-slate-800 dark:text-slate-200'
                                            : 'text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400'
                                      }`}
                                      title="Clique para lançar ou editar o custo unitário neste mês"
                                    >
                                      {cell?.hasCost ? formatCurrencyBRL(cell.effectiveCost) : '—'}
                                    </button>
                                    {cell?.isManualCost && cell.autoCost > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => void resetManualCost(p, focusMonth)}
                                        title={`Voltar p/ ficha automática (${formatCurrencyBRL(cell.autoCost)})`}
                                        className="p-0.5 text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </td>

                              {/* Inline Preço de Venda Cell */}
                              <td className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                {isEditingPrice ? (
                                  <div className="inline-flex items-center gap-0.5 justify-end">
                                    <input
                                      type="text"
                                      autoFocus
                                      value={cellValue}
                                      onChange={(e) => setCellValue(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') void commitCellEdit(p, false);
                                        if (e.key === 'Escape') setEditingCell(null);
                                      }}
                                      placeholder="0,00"
                                      className="w-18 rounded border border-emerald-600 bg-white dark:bg-slate-950 px-1.5 py-1 text-right text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      disabled={savingCell}
                                      onClick={() => void commitCellEdit(p, false)}
                                      title="Salvar apenas neste mês"
                                      className="p-0.5 text-emerald-700 dark:text-emerald-400"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={savingCell}
                                      onClick={() => void commitCellEdit(p, true)}
                                      title={`Aplicar em todos os ${months.length} meses`}
                                      className="p-0.5 text-slate-500 hover:text-emerald-700 dark:hover:text-emerald-400"
                                    >
                                      <CopyCheck className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingCell(null)}
                                      className="p-0.5 text-slate-400"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      startCellEdit(p.id, focusMonth, 'price', cell?.sellingPrice ?? 0)
                                    }
                                    className={`rounded px-2 py-1 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors ${
                                      cell?.hasPrice
                                        ? 'font-semibold text-slate-900 dark:text-slate-100'
                                        : 'text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400'
                                    }`}
                                    title="Clique para lançar ou editar o preço de venda neste mês"
                                  >
                                    {cell?.hasPrice ? formatCurrencyBRL(cell.sellingPrice) : '—'}
                                  </button>
                                )}
                              </td>

                              {/* Auto CMV (%) */}
                              <td
                                className={`py-2.5 px-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                                  !cell?.hasPrice || !cell?.hasCost
                                    ? 'text-slate-400'
                                    : cell.belowTarget
                                      ? 'font-semibold text-amber-700 dark:text-amber-400'
                                      : 'font-semibold text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {cell?.hasPrice && cell?.hasCost
                                  ? `${cell.cmvPct.toFixed(1).replace('.', ',')}%`
                                  : '—'}
                              </td>

                              {/* Auto Margin (% + R$) */}
                              <td className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                {cell?.hasPrice && cell?.hasCost ? (
                                  <div>
                                    <span
                                      className={`font-semibold ${
                                        cell.belowTarget
                                          ? 'text-red-700 dark:text-red-400'
                                          : 'text-emerald-700 dark:text-emerald-400'
                                      }`}
                                    >
                                      {cell.marginPct.toFixed(1).replace('.', ',')}%
                                    </span>
                                    <span className="ml-1.5 text-[10px] text-slate-500">
                                      ({formatCurrencyBRL(cell.marginValue)})
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-slate-400">—</span>
                                )}
                              </td>

                              {/* Meta & Suggested Price */}
                              <td className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap hidden md:table-cell text-slate-500 dark:text-slate-400">
                                <span>{p.target_margin_pct.toFixed(0)}%</span>
                                <span className="mx-1 text-slate-300 dark:text-slate-700">/</span>
                                <span className="text-slate-700 dark:text-slate-300">
                                  {suggested > 0 ? formatCurrencyBRL(suggested) : '—'}
                                </span>
                              </td>

                              {/* Row Actions */}
                              <td className="py-2 pl-2 pr-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openEditMeta(p)}
                                    title="Editar parâmetros e ficha técnica"
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  >
                                    <SlidersHorizontal className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(p)}
                                    title="Excluir produto"
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>

                            {/* Expandable 6/12-Month Full Projection Row */}
                            {isExpanded && (
                              <tr>
                                <td
                                  colSpan={8}
                                  className="p-0 border-b border-slate-200 dark:border-slate-800"
                                >
                                  {renderProductMonthlyMatrix(p, true)}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          MODE 1B: EXPANDED MONTH-BY-MONTH CARDS MATRIX
          ==================================================================== */}
      {subMode === 'projection' && layoutMode === 'cards' && (
        <div className="space-y-5">
          {groupedProducts.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
              Nenhum produto encontrado nesta aba.
            </div>
          ) : (
            groupedProducts.map((group) => (
              <div key={group.key} className="space-y-3">
                {group.label && (
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 px-1">
                    {group.label} ({group.items.length})
                  </h2>
                )}
                {group.items.map((p) => {
                  const linkedRecipe = recipes.find((r) => r.id === p.recipe_id);
                  return (
                    <div
                      key={p.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {p.name}
                            </h3>
                            <span className="font-mono text-[11px] text-slate-500">{p.sku}</span>
                            <span className="text-[11px] text-slate-500">
                              · {linkedRecipe ? `Ficha (1 un): ${linkedRecipe.name}` : 'Custo manual'}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                            <span>Meta Margem: {p.target_margin_pct.toFixed(0)}%</span>
                            {p.packaging_cost > 0 && (
                              <span>Embalagem extra: {formatCurrencyBRL(p.packaging_cost)}</span>
                            )}
                            <span>Volume/mês: {p.monthly_volume} un</span>
                            <span>
                              Sugerido:{' '}
                              <strong className="text-slate-800 dark:text-slate-200">
                                {p.suggestedPrice > 0 ? formatCurrencyBRL(p.suggestedPrice) : '—'}
                              </strong>
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditMeta(p)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                            Parâmetros
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(p)}
                            title="Excluir produto"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      {renderProductMonthlyMatrix(p, false)}
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>
      )}

      {/* ====================================================================
          MODE 2: FICHAS TÉCNICAS UNITÁRIAS (SAME 12-TAB + SUBGROUP STRUCTURE)
          ==================================================================== */}
      {subMode === 'sheets' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {tabRecipes.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {search.trim()
                  ? `Nenhuma ficha técnica encontrada em "${activeCategory === '__ALL__' ? 'Todos' : activeCategory}" para "${search}".`
                  : `Nenhuma ficha técnica cadastrada na aba "${activeCategory === '__ALL__' ? 'Todos' : activeCategory}" ainda.`}
              </p>
              <div className="flex items-center justify-center gap-2.5 flex-wrap">
                {search.trim() && globalRecipeSearchCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveCategory('__ALL__')}
                    className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300"
                  >
                    Ver {globalRecipeSearchCount} ficha(s) em Todas as Abas
                  </button>
                )}
                {!search.trim() && store && (
                  <button
                    type="button"
                    onClick={() =>
                      setRecipeEditorState({ open: true, mode: 'create', recipe: null })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Criar Ficha em {activeCategory === '__ALL__' ? 'Cardápio' : activeCategory}
                  </button>
                )}
                {!search.trim() && recipes.length === 0 && store && (
                  <button
                    type="button"
                    disabled={syncingCatalog}
                    onClick={() => void handlePopulateEmptyStore()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <BookOpenCheck className="w-3.5 h-3.5" />
                    {syncingCatalog
                      ? 'Populando base...'
                      : `Popular ${OFFICIAL_TECHNICAL_SHEETS.length} Fichas Oficiais`}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pl-4 pr-2 w-8" aria-label="Expandir ingredientes" />
                    <th className="py-2.5 px-2 min-w-[240px]">
                      {activeCategory === '__ALL__' ? 'Ficha Técnica (1 un)' : activeCategory}
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Peso / Qtd.</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Custo Unitário (1 un)</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap hidden sm:table-cell">
                      Inflação 12M
                    </th>
                    <th className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {groupedRecipes.map((group) => (
                    <React.Fragment key={group.key}>
                      {group.label && (
                        <tr className="bg-slate-50 dark:bg-slate-950/70 border-y border-slate-200/80 dark:border-slate-800">
                          <td
                            colSpan={6}
                            className="py-2 px-4 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400"
                          >
                            {group.label}{' '}
                            <span className="font-mono font-normal text-slate-400">
                              ({group.items.length})
                            </span>
                          </td>
                        </tr>
                      )}
                      {group.items.map((r) => {
                        const isOpen = Boolean(expandedRecipeIds[r.id]);
                        const linkedProd = linkedProductByRecipeId.get(r.id);

                        return (
                          <React.Fragment key={r.id}>
                            <tr
                              className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors cursor-pointer"
                              onClick={() => toggleRecipeExpand(r.id)}
                            >
                              <td className="py-2.5 pl-3 pr-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleRecipeExpand(r.id);
                                  }}
                                  aria-label={`Expandir ficha técnica de ${r.name}`}
                                  className="p-1 rounded text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400"
                                >
                                  {isOpen ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </td>

                              <td className="py-2.5 px-2">
                                <div className="font-medium text-slate-900 dark:text-slate-100 leading-snug">
                                  {r.name}
                                </div>
                                <div className="mt-0.5 flex items-center gap-2 text-[10px] text-slate-400">
                                  <span>{r.items.length} itens</span>
                                  <span>·</span>
                                  <span>
                                    {r.yield_portions === 1
                                      ? '1 unidade'
                                      : `${r.yield_portions} unidades`}
                                  </span>
                                  {linkedProd && (
                                    <>
                                      <span>·</span>
                                      <span className="font-mono text-emerald-700 dark:text-emerald-400">
                                        {linkedProd.sku}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </td>

                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                {r.totalWeightGrams} g/un
                              </td>

                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {formatCurrencyBRL(r.costPerPortion)}
                              </td>

                              <td
                                className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap hidden sm:table-cell ${
                                  r.inflation12mPct > 8
                                    ? 'text-red-700 dark:text-red-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {r.inflation12mPct >= 0 ? '+' : ''}
                                {r.inflation12mPct.toFixed(1).replace('.', ',')}%
                              </td>

                              <td
                                className="py-2 pl-2 pr-4 text-right whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRecipeEditorState({
                                        open: true,
                                        mode: 'edit',
                                        recipe: r,
                                      })
                                    }
                                    title="Editar ficha técnica"
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteRecipeTarget(r)}
                                    title="Excluir ficha técnica"
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>

                            {/* Expanded Ingredient Composition Breakdown */}
                            {isOpen && (
                              <tr>
                                <td
                                  colSpan={6}
                                  className="p-0 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50"
                                >
                                  <div className="px-6 py-4 overflow-x-auto">
                                    <table className="w-full text-left text-xs border-collapse">
                                      <thead>
                                        <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                          <th className="py-1.5 pr-3">Ingrediente / Embalagem</th>
                                          <th className="py-1.5 px-3 hidden md:table-cell">
                                            Vínculo Planilha de Custos
                                          </th>
                                          <th className="py-1.5 px-3 text-right">Qtd.</th>
                                          <th className="py-1.5 px-3 text-right hidden sm:table-cell">
                                            Custo Base Ref.
                                          </th>
                                          <th className="py-1.5 pl-3 text-right">Custo na Ficha</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/70">
                                        {r.items.map((it) => (
                                          <tr key={it.id}>
                                            <td className="py-1.5 pr-3 font-medium text-slate-800 dark:text-slate-200">
                                              {it.ingredient_name}
                                            </td>
                                            <td className="py-1.5 px-3 text-slate-500 dark:text-slate-400 hidden md:table-cell">
                                              {it.linked_ingredient_name || 'Item preparado / fixo'}
                                            </td>
                                            <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                                              {it.quantity} {it.unit}
                                            </td>
                                            <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 hidden sm:table-cell">
                                              {it.currentUnitPrice > 0
                                                ? formatItemUnitCost(it.currentUnitPrice, it.unit)
                                                : '—'}
                                            </td>
                                            <td className="py-1.5 pl-3 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                                              {formatCurrencyBRL(it.currentCost)}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                      <tfoot>
                                        <tr className="border-t border-slate-300 dark:border-slate-700 font-semibold text-slate-900 dark:text-slate-100">
                                          <td className="pt-2.5 pr-3">
                                            Total da Ficha ({r.yield_portions === 1 ? '1 un' : `${r.yield_portions} un`})
                                          </td>
                                          <td className="pt-2.5 px-3 hidden md:table-cell">
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setRecipeEditorState({
                                                  open: true,
                                                  mode: 'edit',
                                                  recipe: r,
                                                })
                                              }
                                              className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                                            >
                                              <Pencil className="w-3 h-3" />
                                              Editar ingredientes ou custos
                                            </button>
                                          </td>
                                          <td className="pt-2.5 px-3 text-right font-mono tabular-nums">
                                            {r.totalWeightGrams}
                                          </td>
                                          <td className="pt-2.5 px-3 hidden sm:table-cell" />
                                          <td className="pt-2.5 pl-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                                            {formatCurrencyBRL(r.costPerPortion)}
                                          </td>
                                        </tr>
                                      </tfoot>
                                    </table>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Modal: Create / Edit Technical Sheet */}
      {recipeEditorState.open && store && (
        <RecipeEditorModal
          mode={recipeEditorState.mode}
          initialCategory={activeCategory}
          recipe={recipeEditorState.recipe}
          ingredients={ingredients}
          products={products}
          saving={savingRecipe}
          onSave={handleSaveRecipe}
          onClose={() =>
            setRecipeEditorState({ open: false, mode: 'create', recipe: null })
          }
        />
      )}

      {/* Modal: New Product */}
      {showNewModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Novo Produto na Projeção de CMV
              </h2>
              <button
                type="button"
                onClick={() => setShowNewModal(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateProduct(e)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nome do Produto
                  </label>
                  <input
                    type="text"
                    required
                    value={newForm.name}
                    onChange={(e) => setNewForm({ ...newForm, name: e.target.value })}
                    placeholder="Ex: Crepe Mega Especial"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    SKU (opcional)
                  </label>
                  <input
                    type="text"
                    value={newForm.sku}
                    onChange={(e) => setNewForm({ ...newForm, sku: e.target.value })}
                    placeholder="CMS-35"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Aba / Categoria
                  </label>
                  <select
                    value={newForm.category}
                    onChange={(e) => setNewForm({ ...newForm, category: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {MENU_CATEGORY_NAMES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Subgrupo (opcional)
                  </label>
                  <input
                    type="text"
                    value={newForm.subcategory}
                    onChange={(e) => setNewForm({ ...newForm, subcategory: e.target.value })}
                    placeholder="Ex: Na vibe do Frango"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ficha Técnica Vinculada (opcional — puxa custo automático de 1 un)
                </label>
                <select
                  value={newForm.recipeId}
                  onChange={(e) => {
                    const rid = e.target.value;
                    setNewForm({
                      ...newForm,
                      recipeId: rid,
                      packagingCost: rid ? '0' : newForm.packagingCost,
                    });
                  }}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="">Sem ficha (informar custo manual mês a mês)</option>
                  {recipes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({formatCurrencyBRL(r.costPerPortion)}/un)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Preço Venda
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={newForm.sellingPrice}
                    onChange={(e) => setNewForm({ ...newForm, sellingPrice: e.target.value })}
                    placeholder="Opcional"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Custo Manual
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={newForm.initialManualCost}
                    onChange={(e) =>
                      setNewForm({ ...newForm, initialManualCost: e.target.value })
                    }
                    placeholder="Auto"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Embalagem
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={newForm.packagingCost}
                    onChange={(e) => setNewForm({ ...newForm, packagingCost: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Meta Margem (%)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    max="95"
                    required
                    value={newForm.targetMarginPct}
                    onChange={(e) => setNewForm({ ...newForm, targetMarginPct: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Volume Mensal Estimado (unidades)
                </label>
                <input
                  type="number"
                  min="0"
                  value={newForm.monthlyVolume}
                  onChange={(e) => setNewForm({ ...newForm, monthlyVolume: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingModal}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {savingModal ? 'Salvando...' : 'Criar Produto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Product Commercial Parameters */}
      {editMetaTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Parâmetros — {editMetaTarget.sku}
              </h2>
              <button
                type="button"
                onClick={() => setEditMetaTarget(null)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveMeta(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nome do Produto
                </label>
                <input
                  type="text"
                  required
                  value={metaForm.name}
                  onChange={(e) => setMetaForm({ ...metaForm, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Aba / Categoria
                  </label>
                  <select
                    value={metaForm.category}
                    onChange={(e) => setMetaForm({ ...metaForm, category: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {MENU_CATEGORY_NAMES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Subgrupo
                  </label>
                  <input
                    type="text"
                    value={metaForm.subcategory}
                    onChange={(e) => setMetaForm({ ...metaForm, subcategory: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ficha Técnica Vinculada (1 unidade)
                </label>
                <select
                  value={metaForm.recipeId}
                  onChange={(e) => {
                    const rid = e.target.value;
                    setMetaForm({
                      ...metaForm,
                      recipeId: rid,
                      packagingCost: rid ? '0' : metaForm.packagingCost,
                    });
                  }}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="">Sem ficha (apenas custo manual)</option>
                  {recipes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({formatCurrencyBRL(r.costPerPortion)}/un)
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Emb. Extra (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={metaForm.packagingCost}
                    onChange={(e) => setMetaForm({ ...metaForm, packagingCost: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Meta (%)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    max="95"
                    value={metaForm.targetMarginPct}
                    onChange={(e) =>
                      setMetaForm({ ...metaForm, targetMarginPct: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Vol./mês
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={metaForm.monthlyVolume}
                    onChange={(e) => setMetaForm({ ...metaForm, monthlyVolume: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditMetaTarget(null)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingModal}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {savingModal ? 'Salvando...' : 'Salvar Parâmetros'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Product Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Excluir "${deleteTarget?.name || ''}"?`}
        description="Este produto e seu histórico mensal de CMV serão removidos desta loja."
        confirmLabel="Excluir produto"
        danger
        loading={deleting}
        onConfirm={() => void handleDeleteProduct()}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Delete Recipe Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteRecipeTarget)}
        title={`Excluir ficha técnica "${deleteRecipeTarget?.name || ''}"?`}
        description="A ficha será removida desta loja. Produtos vinculados passarão a aceitar apenas custo manual até nova vinculação."
        confirmLabel="Excluir ficha"
        danger
        loading={deletingRecipe}
        onConfirm={() => void handleDeleteRecipe()}
        onCancel={() => setDeleteRecipeTarget(null)}
      />
    </div>
  );
};
