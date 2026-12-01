/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  LayoutDashboard,
  Table2,
  TrendingUp,
  ChefHat,
  PieChart,
  Sparkles,
  Cloud,
  ScrollText,
  Building2,
  Shield,
  Moon,
  Sun,
  Menu,
  X,
  Plus,
  LogOut,
  Clock,
  BadgeDollarSign,
} from 'lucide-react';
import { auth } from './lib/firebase';
import { signOutFirebase } from './lib/googleWorkspace';
import {
  ensureUserAndBootstrapStores,
  seedInitialRevenueDataFs,
  subscribeNetworkMeta,
  subscribeRevenueData,
  subscribeStoreData,
  syncOfficialMenuCatalogFs,
  upsertIngredientPriceFs,
} from './lib/firestoreStore';
import {
  computeDashboardPayload,
  computeIngredientMatrix,
  computeRecipesAndProducts,
} from './lib/analytics';
import { formatCurrencyBRL } from './lib/api';
import { exportComparativePdf, exportFinancialExcel } from './lib/exporters';
import { OverviewView } from './views/OverviewView';
import { RevenueView } from './views/RevenueView';
import { SpreadsheetView } from './views/SpreadsheetView';
import { CostChartsView } from './views/CostChartsView';
import { RecipesCmvView } from './views/RecipesCmvView';
import { RecipesChartsView } from './views/RecipesChartsView';
import { InsightsView } from './views/InsightsView';
import { SyncBackupView } from './views/SyncBackupView';
import { ActivityLogsView } from './views/ActivityLogsView';
import { StoresManagementView } from './views/StoresManagementView';
import { AccessMfaView } from './views/AccessMfaView';
import { LoginScreen } from './components/LoginScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ROLE_LABELS, STORE_TYPE_LABELS } from './types';
import type {
  ActiveTab,
  AuthUser,
  FsRevenueEntryDoc,
  FsRevenueStoreDoc,
  StoreCollections,
  StoreDoc,
} from './types';

interface NavDef {
  id: ActiveTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  masterOnly?: boolean;
}

const NAV_ITEMS: NavDef[] = [
  { id: 'overview', label: 'Visão Geral', icon: LayoutDashboard },
  { id: 'revenue', label: 'Faturamento', icon: BadgeDollarSign, masterOnly: true },
  { id: 'spreadsheet', label: 'Planilha de Custos', icon: Table2 },
  { id: 'cost-charts', label: 'Gráficos de Custos', icon: TrendingUp },
  { id: 'recipes', label: 'Receitas e CMV', icon: ChefHat },
  { id: 'recipes-charts', label: 'Gráficos de CMV', icon: PieChart },
  { id: 'insights', label: 'Insights & Variações', icon: Sparkles },
  { id: 'sync', label: 'Sheets & Backup', icon: Cloud },
  { id: 'logs', label: 'Logs de Atividade', icon: ScrollText },
  { id: 'stores', label: 'Lojas & Replicação', icon: Building2, masterOnly: true },
  { id: 'access', label: 'Acessos e Equipe', icon: Shield },
];

const EMPTY_STORE_DATA: StoreCollections = {
  store: null,
  categories: [],
  ingredients: [],
  pricingCostOverrides: {},
  recipes: [],
  products: [],
  auditLogs: [],
  backupHistory: [],
  coreReady: false,
};

function CustoBaseApp() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dark, setDark] = useState(false);

  // Firebase Auth & Network State
  const [authReady, setAuthReady] = useState(false);
  const [firebaseEmail, setFirebaseEmail] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [unprovisioned, setUnprovisioned] = useState(false);
  const [seeding, setSeeding] = useState(false);

  // Multi-Store State
  const [stores, setStores] = useState<StoreDoc[]>([]);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [networkReady, setNetworkReady] = useState(false);
  const [selectedStoreId, setSelectedStoreId] = useState<string>(() => {
    try {
      return localStorage.getItem('custobase_active_store') || 'matriz';
    } catch {
      return 'matriz';
    }
  });
  const [storeData, setStoreData] = useState<StoreCollections>(EMPTY_STORE_DATA);
  const [storeLoading, setStoreLoading] = useState(true);
  const [syncingOfficialSheets, setSyncingOfficialSheets] = useState(false);
  const autoSyncedStoresRef = useRef<Set<string>>(new Set());

  // Master-Only Faturamento Module State
  const [revenueStores, setRevenueStores] = useState<FsRevenueStoreDoc[]>([]);
  const [revenueEntries, setRevenueEntries] = useState<FsRevenueEntryDoc[]>([]);
  const [revenueLoading, setRevenueLoading] = useState(false);
  const revenueSeedAttemptedRef = useRef(false);

  // Toast Notification
  const [toast, setToast] = useState<{ msg: string; tone: 'info' | 'warn' | 'error' } | null>(null);

  // Quick Quotation Modal
  const [showQuickQuote, setShowQuickQuote] = useState(false);
  const [quickIngId, setQuickIngId] = useState('');
  const [quickMonth, setQuickMonth] = useState('2026-11');
  const [quickPrice, setQuickPrice] = useState('');
  const [savingQuick, setSavingQuick] = useState(false);

  const notify = useCallback((msg: string, tone: 'info' | 'warn' | 'error' = 'info') => {
    setToast({ msg, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5500);
    return () => clearTimeout(t);
  }, [toast]);

  // Theme initialization
  useEffect(() => {
    try {
      const saved = localStorage.getItem('custobase_theme');
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const useDark = saved ? saved === 'dark' : prefersDark;
      setDark(useDark);
      document.documentElement.classList.toggle('dark', useDark);
    } catch {
      // ignore
    }
  }, []);

  const toggleDark = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('custobase_theme', next ? 'dark' : 'light');
    } catch {
      // ignore
    }
  };

  // Auth listener & bootstrap
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUser(null);
        setFirebaseEmail(null);
        setUnprovisioned(false);
        setStores([]);
        setUsers([]);
        setStoreData(EMPTY_STORE_DATA);
        setRevenueStores([]);
        setRevenueEntries([]);
        setRevenueLoading(false);
        revenueSeedAttemptedRef.current = false;
        setNetworkReady(false);
        setStoreLoading(false);
        setAuthReady(true);
        return;
      }

      setFirebaseEmail(fbUser.email);
      setSeeding(true);
      try {
        const res = await ensureUserAndBootstrapStores(fbUser);
        if (!res.profile) {
          setUser(null);
          setUnprovisioned(true);
        } else {
          setUnprovisioned(false);
          setUser(res.profile);
          if (res.migratedFromLegacy) {
            notify('Seus dados anteriores foram migrados automaticamente para a Loja Matriz.', 'info');
          } else if (res.justSeeded) {
            notify('Loja Matriz inicializada com os 114 ingredientes oficiais e receitas.', 'info');
          }
        }
      } catch (err) {
        notify((err as Error).message || 'Erro ao inicializar sua conta.', 'error');
      } finally {
        setSeeding(false);
        setAuthReady(true);
      }
    });

    return () => unsubAuth();
  }, [notify]);

  // Subscribe to accessible stores & users
  useEffect(() => {
    if (!user || !user.active) {
      setStores([]);
      setUsers([]);
      setNetworkReady(false);
      return;
    }

    const unsub = subscribeNetworkMeta(
      user,
      ({ stores: nextStores, users: nextUsers }) => {
        setStores(nextStores);
        setUsers(nextUsers);
        setNetworkReady(true);
      },
      (err) => {
        notify(`Erro de sincronização de rede: ${err.message}`, 'error');
      },
    );

    return () => unsub();
  }, [user, notify]);

  // Subscribe to Master-only Faturamento collections and seed initial 2025-2026 data once
  useEffect(() => {
    if (!user || !user.active || user.role !== 'admin_master') {
      setRevenueStores([]);
      setRevenueEntries([]);
      setRevenueLoading(false);
      return;
    }

    setRevenueLoading(true);
    const unsub = subscribeRevenueData(
      user,
      ({ stores: revStores, entries: revEntries, ready }) => {
        setRevenueStores(revStores);
        setRevenueEntries(revEntries);
        if (ready) {
          setRevenueLoading(false);
          if (
            revStores.length === 0 &&
            revEntries.length === 0 &&
            !revenueSeedAttemptedRef.current
          ) {
            revenueSeedAttemptedRef.current = true;
            void seedInitialRevenueDataFs(user)
              .then((res) => {
                if (res.seeded) {
                  notify(
                    `Base de Faturamento inicializada com ${res.storeCount} lojas e ${res.entryCount} lançamentos reais (2025–2026).`,
                    'info',
                  );
                }
              })
              .catch((err) => {
                revenueSeedAttemptedRef.current = false;
                notify(`Falha ao inicializar Base de Faturamento: ${(err as Error).message}`, 'warn');
              });
          }
        }
      },
      (err) => {
        setRevenueLoading(false);
        notify(`Erro ao sincronizar Faturamento: ${err.message}`, 'error');
      },
    );

    return () => unsub();
  }, [user, notify]);

  // Resolve active store safely
  const activeStore = useMemo(() => {
    if (stores.length === 0) return null;
    return stores.find((s) => s.id === selectedStoreId) || stores[0];
  }, [stores, selectedStoreId]);

  const handleSelectStore = useCallback((storeId: string) => {
    setSelectedStoreId(storeId);
    try {
      localStorage.setItem('custobase_active_store', storeId);
    } catch {
      // ignore
    }
  }, []);

  // Subscribe to the active store's isolated collections
  useEffect(() => {
    if (!user || !user.active || !activeStore) {
      setStoreData(EMPTY_STORE_DATA);
      setStoreLoading(false);
      return;
    }

    setStoreLoading(true);
    const unsub = subscribeStoreData(
      activeStore,
      user,
      (data) => {
        setStoreData(data);
        if (data.coreReady) {
          setStoreLoading(false);
        }
      },
      (err) => {
        notify(`Erro ao carregar dados da loja "${activeStore.name}": ${err.message}`, 'error');
        setStoreLoading(false);
      },
    );

    return () => unsub();
  }, [user, activeStore, notify]);

  // One-time transparent upgrade: embed all 149 official technical sheets + 206 linked products
  // into existing live stores (like Loja Matriz) automatically without requiring any manual button
  useEffect(() => {
    if (!storeData.coreReady || !activeStore || !user || !user.active) return;
    if (storeData.ingredients.length === 0) return;

    const hasOfficialSheets = storeData.recipes.some((r) => r.id.startsWith('rec_cms_'));
    if (hasOfficialSheets) return;

    const storageKey = `custobase_official_sheets_v2_${activeStore.id}`;
    if (autoSyncedStoresRef.current.has(activeStore.id)) return;
    try {
      if (localStorage.getItem(storageKey) === 'done') return;
    } catch {
      // ignore storage restrictions
    }

    autoSyncedStoresRef.current.add(activeStore.id);
    setSyncingOfficialSheets(true);

    void syncOfficialMenuCatalogFs(
      activeStore,
      user,
      storeData.ingredients,
      storeData.recipes,
      storeData.products,
      'upgrade_official',
    )
      .then((res) => {
        try {
          localStorage.setItem(storageKey, 'done');
        } catch {
          // ignore
        }
        notify(
          `${res.updatedRecipes} fichas técnicas unitárias integradas automaticamente em "${activeStore.name}".`,
          'info',
        );
      })
      .catch((err) => {
        autoSyncedStoresRef.current.delete(activeStore.id);
        notify(
          `Falha ao atualizar as fichas técnicas em "${activeStore.name}": ${(err as Error).message}`,
          'warn',
        );
      })
      .finally(() => {
        setSyncingOfficialSheets(false);
      });
  }, [
    storeData.coreReady,
    storeData.ingredients,
    storeData.recipes,
    storeData.products,
    activeStore,
    user,
    notify,
  ]);

  // Guard master-only tabs
  useEffect(() => {
    if (
      user &&
      user.role !== 'admin_master' &&
      (activeTab === 'stores' || activeTab === 'revenue')
    ) {
      setActiveTab('overview');
    }
  }, [user, activeTab]);

  // Computed Analytics for Active Store
  const dashboard = useMemo(() => {
    if (!activeStore) return null;
    return computeDashboardPayload({
      categories: storeData.categories,
      ingredients: storeData.ingredients,
      pricingCostOverrides: storeData.pricingCostOverrides,
      recipes: storeData.recipes,
      products: storeData.products,
    });
  }, [activeStore, storeData.categories, storeData.ingredients, storeData.pricingCostOverrides, storeData.recipes, storeData.products]);

  const matrix = useMemo(
    () => computeIngredientMatrix(storeData.ingredients),
    [storeData.ingredients],
  );

  const recipesComputed = useMemo(
    () =>
      computeRecipesAndProducts(
        storeData.recipes,
        storeData.products,
        storeData.ingredients,
        storeData.pricingCostOverrides,
      ),
    [storeData.recipes, storeData.products, storeData.ingredients, storeData.pricingCostOverrides],
  );

  // Sync quick quotation defaults
  useEffect(() => {
    if (storeData.ingredients.length > 0 && !storeData.ingredients.some((i) => i.id === quickIngId)) {
      setQuickIngId(storeData.ingredients[0].id);
    }
    if (matrix.allMonths.length > 0) {
      setQuickMonth(matrix.allMonths[matrix.allMonths.length - 1]);
    }
  }, [storeData.ingredients, matrix.allMonths, quickIngId]);

  const handleQuickQuoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeStore) return;
    const ing = storeData.ingredients.find((i) => i.id === quickIngId);
    if (!ing) return;
    const val = Number(quickPrice.replace(',', '.'));
    if (!(val > 0)) {
      notify('Informe um preço válido maior que zero.', 'error');
      return;
    }
    setSavingQuick(true);
    try {
      await upsertIngredientPriceFs(activeStore, user, ing, quickMonth, val);
      setShowQuickQuote(false);
      setQuickPrice('');
      notify(`Cotação de "${ing.name}" (${quickMonth}) salva em ${activeStore.name}.`, 'info');
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSavingQuick(false);
    }
  };

  const handleExportPdf = (customMonths?: string[], customRows?: typeof matrix.rows) => {
    exportComparativePdf({
      storeName: activeStore?.name || 'Loja',
      months: customMonths || matrix.months,
      rows: customRows || matrix.rows,
      dashboard,
      products: recipesComputed.products,
    });
    notify('Relatório PDF gerado.', 'info');
  };

  const handleExportExcel = (customMonths?: string[], customRows?: typeof matrix.rows) => {
    exportFinancialExcel({
      storeName: activeStore?.name || 'Loja',
      months: customMonths || matrix.months,
      rows: customRows || matrix.rows,
      dashboard,
      recipes: recipesComputed.recipes,
      products: recipesComputed.products,
    });
    notify('Planilha Excel (.xlsx) exportada com projeção de custos e CMV.', 'info');
  };

  const handleLogout = async () => {
    await signOutFirebase();
    setActiveTab('overview');
  };

  // Loading Splash
  if (!authReady || seeding) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="w-9 h-9 rounded-full border-2 border-emerald-700 border-t-transparent animate-spin" />
        <p className="mt-4 text-sm font-medium text-slate-700 dark:text-slate-300">
          {seeding ? 'Preparando estrutura multi-loja...' : 'Conectando ao CustoBase...'}
        </p>
      </div>
    );
  }

  // Signed in via Google/Auth, but not provisioned by Master yet
  if (unprovisioned) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 space-y-4">
          <div className="w-10 h-10 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 flex items-center justify-center text-amber-700 dark:text-amber-400">
            <Clock className="w-5 h-5" />
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Acesso Não Provisionado
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            A conta <strong className="font-mono text-slate-900 dark:text-slate-200">{firebaseEmail}</strong> ainda não foi liberada no CustoBase. Solicite ao <strong>Administrador Master</strong> a criação do seu acesso por e-mail e senha.
          </p>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <LogOut className="w-4 h-4" />
            Voltar para o Login
          </button>
        </div>
      </div>
    );
  }

  // Not Signed In
  if (!user) {
    return <LoginScreen />;
  }

  // Account Deactivated
  if (!user.active) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 space-y-4">
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Conta Desativada
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Seu acesso ({user.email}) está temporariamente suspenso. Entre em contato com o Administrador Master.
          </p>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-semibold text-white dark:text-slate-900"
          >
            <LogOut className="w-4 h-4" />
            Sair da conta
          </button>
        </div>
      </div>
    );
  }

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.masterOnly || user.role === 'admin_master',
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col transition-transform duration-200 lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
              CustoBase
            </span>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Custos, Receitas &amp; CMV
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 lg:hidden"
            aria-label="Fechar menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Active Store Switcher */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40">
          <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
            Loja Ativa
          </label>
          {stores.length > 1 ? (
            <select
              aria-label="Selecionar loja ativa"
              value={activeStore?.id || ''}
              onChange={(e) => handleSelectStore(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          ) : activeStore ? (
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <span className="truncate">{activeStore.name}</span>
              <span className="font-mono text-[10px] text-slate-500 shrink-0">
                {activeStore.code}
              </span>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {networkReady ? 'Nenhuma loja vinculada' : 'Carregando lojas...'}
            </p>
          )}
          {activeStore && (
            <p className="mt-1 text-[10px] text-slate-500 truncate">
              {STORE_TYPE_LABELS[activeStore.type]}
              {activeStore.city ? ` · ${activeStore.city}` : ''}
            </p>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const label =
              item.id === 'access' && user.role !== 'admin_master' ? 'Meu Acesso' : item.label;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </nav>

        {/* User Footer */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {user.name}
            </p>
            <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 truncate">
              {ROLE_LABELS[user.role]}
            </p>
            <p className="text-[10px] font-mono text-slate-500 truncate">{user.email}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleDark}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {dark ? 'Claro' : 'Escuro'}
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-700 hover:border-red-200 dark:hover:border-red-900 whitespace-nowrap"
              title="Sair"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Utility Bar */}
        <header className="sticky top-0 z-20 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 truncate">
              <Building2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                {activeStore?.name || 'Sem loja selecionada'}
              </span>
              {activeStore && (
                <span className="font-mono text-[11px] text-slate-400">({activeStore.code})</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <OfflineIndicator />
            <div className="hidden md:block">
              <PWAInstallButton />
            </div>
            {activeStore && storeData.ingredients.length > 0 && (
              <button
                type="button"
                onClick={() => setShowQuickQuote(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Lançar Cotação
              </button>
            )}
          </div>
        </header>

        {/* Main Workspace */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {networkReady &&
          !activeStore &&
          activeTab !== 'stores' &&
          activeTab !== 'access' &&
          activeTab !== 'revenue' ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
              <Building2 className="w-8 h-8 text-slate-400 mx-auto" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Nenhuma loja atribuída ao seu perfil
              </h2>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Solicite ao Administrador Master a vinculação de uma ou mais lojas ao seu usuário.
              </p>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  store={activeStore}
                  dashboard={dashboard}
                  products={recipesComputed.products}
                  loading={storeLoading}
                  onNavigate={setActiveTab}
                  onExportPdf={() => handleExportPdf()}
                  onExportExcel={() => handleExportExcel()}
                />
              )}

              {activeTab === 'revenue' && user.role === 'admin_master' && (
                <RevenueView
                  user={user}
                  stores={revenueStores}
                  entries={revenueEntries}
                  loading={revenueLoading}
                  onNotify={notify}
                />
              )}

              {activeTab === 'spreadsheet' && (
                <SpreadsheetView
                  user={user}
                  store={activeStore}
                  categories={storeData.categories}
                  ingredients={storeData.ingredients}
                  pricingCostOverrides={storeData.pricingCostOverrides}
                  loading={storeLoading}
                  onNavigate={setActiveTab}
                  onExportPdf={(m, r) => handleExportPdf(m, r)}
                  onExportExcel={(m, r) => handleExportExcel(m, r)}
                  onNotify={notify}
                />
              )}

              {activeTab === 'cost-charts' && (
                <CostChartsView
                  store={activeStore}
                  dashboard={dashboard}
                  matrixRows={matrix.rows}
                  ingredients={storeData.ingredients}
                  loading={storeLoading}
                  onNavigate={setActiveTab}
                />
              )}

              {activeTab === 'recipes' && (
                <RecipesCmvView
                  user={user}
                  store={activeStore}
                  months={recipesComputed.months}
                  ingredients={storeData.ingredients}
                  rawRecipes={storeData.recipes}
                  recipes={recipesComputed.recipes}
                  products={recipesComputed.products}
                  loading={storeLoading}
                  syncingOfficial={syncingOfficialSheets}
                  onNavigate={setActiveTab}
                  onNotify={notify}
                />
              )}

              {activeTab === 'recipes-charts' && (
                <RecipesChartsView
                  store={activeStore}
                  months={recipesComputed.months}
                  products={recipesComputed.products}
                  cmvMonthlySeries={recipesComputed.cmvMonthlySeries}
                  loading={storeLoading}
                  onNavigate={setActiveTab}
                />
              )}

              {activeTab === 'insights' && (
                <InsightsView
                  user={user}
                  store={activeStore}
                  dashboard={dashboard}
                  categories={storeData.categories}
                  ingredients={storeData.ingredients}
                  loading={storeLoading}
                  onNavigate={setActiveTab}
                  onNotify={notify}
                />
              )}

              {activeTab === 'sync' && (
                <SyncBackupView user={user} storeData={storeData} onNotify={notify} />
              )}

              {activeTab === 'logs' && (
                <ActivityLogsView
                  user={user}
                  store={activeStore}
                  logs={storeData.auditLogs}
                  loading={storeLoading}
                  onNotify={notify}
                />
              )}

              {activeTab === 'stores' && user.role === 'admin_master' && (
                <StoresManagementView
                  user={user}
                  stores={stores}
                  users={users}
                  activeStoreId={activeStore?.id || ''}
                  onSelectStore={handleSelectStore}
                  onNotify={notify}
                />
              )}

              {activeTab === 'access' && (
                <AccessMfaView user={user} users={users} stores={stores} onNotify={notify} />
              )}
            </>
          )}
        </main>
      </div>

      {/* Quick Quotation Modal */}
      {showQuickQuote && activeStore && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Lançamento Rápido de Cotação
                </h2>
                <p className="text-xs text-slate-500">Loja: {activeStore.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowQuickQuote(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleQuickQuoteSubmit(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ingrediente
                </label>
                <select
                  value={quickIngId}
                  onChange={(e) => setQuickIngId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  {storeData.ingredients.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} ({i.categoryName})
                      {i.baseCost !== null ? ` — ${formatCurrencyBRL(i.baseCost)}` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Competência (AAAA-MM)
                  </label>
                  <input
                    type="month"
                    required
                    value={quickMonth}
                    onChange={(e) => setQuickMonth(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Preço Unitário (R$)
                  </label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0.0001"
                    required
                    value={quickPrice}
                    onChange={(e) => setQuickPrice(e.target.value)}
                    placeholder="25.90"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowQuickQuote(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingQuick}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {savingQuick ? 'Salvando...' : 'Gravar Cotação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Floating Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 max-w-md rounded-xl border px-4 py-3 text-xs font-medium shadow-lg flex items-center gap-3 ${
            toast.tone === 'error'
              ? 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950 text-red-800 dark:text-red-200'
              : toast.tone === 'warn'
                ? 'border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950 text-amber-800 dark:text-amber-200'
                : 'border-emerald-200 dark:border-emerald-900 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100'
          }`}
        >
          <span className="leading-relaxed">{toast.msg}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
            aria-label="Fechar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CustoBaseApp />
    </ErrorBoundary>
  );
}
