import React, { useMemo, useRef, useState } from 'react';
import {
  BadgeDollarSign,
  BarChart3,
  Building2,
  Check,
  Download,
  FileSpreadsheet,
  Filter,
  LayoutDashboard,
  Pencil,
  Plus,
  Search,
  Store as StoreIcon,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCurrencyBRL } from '../lib/api';
import {
  REVENUE_MONTH_LABELS,
  STORE_CHART_COLORS,
  YEAR_CHART_COLORS,
  calcTicket,
  computeRevenueAnalytics,
  exportRevenueWorkbook,
  formatYearMonthLabel,
  parseRevenueExcelFile,
  type ParsedRevenueImportResult,
  type RevenueFilterState,
  type RevenueMatrixOrder,
} from '../lib/revenueAnalytics';
import {
  createRevenueStoreFs,
  deleteRevenueEntryFs,
  deleteRevenueStoreFs,
  importRevenueBatchFs,
  updateRevenueStoreFs,
  upsertRevenueEntryFs,
} from '../lib/firestoreStore';
import { ConfirmDialog } from '../components/ConfirmDialog';
import {
  REVENUE_CLASSIFICATION_LABELS,
  REVENUE_STATUS_LABELS,
  type AuthUser,
  type FsRevenueEntryDoc,
  type FsRevenueStoreDoc,
  type RevenueChannel,
  type RevenueMatrixMetric,
  type RevenueStoreClassification,
  type RevenueStoreStatus,
} from '../types';

interface RevenueViewProps {
  user: AuthUser;
  stores: FsRevenueStoreDoc[];
  entries: FsRevenueEntryDoc[];
  loading: boolean;
  onNotify: (msg: string, tone?: 'info' | 'warn' | 'error') => void;
}

type RevenueSubTab = 'dashboard' | 'charts' | 'matrix' | 'base';

interface ConfirmState {
  title: string;
  description: string;
  details: string[];
  confirmLabel: string;
  danger?: boolean;
  action: () => Promise<void>;
}

const CHANNEL_OPTIONS: Array<{ id: RevenueChannel; label: string }> = [
  { id: 'geral', label: 'Geral (Loja + iFood)' },
  { id: 'ifood', label: 'iFood' },
  { id: 'loja', label: 'Loja' },
];

const METRIC_OPTIONS: Array<{ id: RevenueMatrixMetric; label: string }> = [
  { id: 'revenue', label: 'Faturamento (R$)' },
  { id: 'orders', label: 'Pedidos' },
  { id: 'ticket', label: 'Ticket Médio (R$)' },
];

function formatInt(n: number): string {
  return Math.round(n).toLocaleString('pt-BR');
}

function formatCompactBRL(n: number): string {
  if (n >= 1_000_000) return `R$ ${(n / 1_000_000).toFixed(1).replace('.', ',')}M`;
  if (n >= 1_000) return `R$ ${(n / 1_000).toFixed(0)}k`;
  return `R$ ${n.toFixed(0)}`;
}

function formatMatrixCell(
  stat: { revenue: number; orders: number; ticket: number } | undefined,
  metric: RevenueMatrixMetric,
): string {
  if (!stat) return '—';
  if (metric === 'revenue') {
    return stat.revenue > 0 ? formatCurrencyBRL(stat.revenue) : '—';
  }
  if (metric === 'orders') {
    return stat.orders > 0 ? formatInt(stat.orders) : '—';
  }
  return stat.ticket > 0 ? formatCurrencyBRL(stat.ticket) : '—';
}

export const RevenueView: React.FC<RevenueViewProps> = ({
  user,
  stores,
  entries,
  loading,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<RevenueSubTab>('dashboard');

  // Shared analytics filters
  const [channel, setChannel] = useState<RevenueChannel>('geral');
  const [selectedYears, setSelectedYears] = useState<number[]>([]);
  const [selectedMonths, setSelectedMonths] = useState<number[]>([]);
  const [classification, setClassification] = useState<'all' | RevenueStoreClassification>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | RevenueStoreStatus>('all');
  const [selectedStoreIds, setSelectedStoreIds] = useState<string[] | null>(null);

  // Matrix & YoY metric selectors
  const [matrixMetric, setMatrixMetric] = useState<RevenueMatrixMetric>('revenue');
  const [matrixOrder, setMatrixOrder] = useState<RevenueMatrixOrder>('chronological');
  const [yoyMetric, setYoyMetric] = useState<RevenueMatrixMetric>('revenue');

  // Base table filters
  const [baseYearFilter, setBaseYearFilter] = useState<number | 'all'>('all');
  const [baseMonthFilter, setBaseMonthFilter] = useState<number | 'all'>('all');
  const [baseStoreFilter, setBaseStoreFilter] = useState<string>('all');
  const [baseSearch, setBaseSearch] = useState('');

  // Inline edit state for Base table
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState({
    ifoodRevenue: '',
    ifoodOrders: '',
    storeRevenue: '',
    storeOrders: '',
  });

  // New / Upsert Entry modal
  const [showEntryModal, setShowEntryModal] = useState(false);
  const [entryForm, setEntryForm] = useState({
    year: new Date().getFullYear(),
    monthNum: new Date().getMonth() + 1,
    storeId: '',
    ifoodRevenue: '',
    ifoodOrders: '',
    storeRevenue: '',
    storeOrders: '',
  });

  // Store Management modal
  const [showStoresModal, setShowStoresModal] = useState(false);
  const [editingStore, setEditingStore] = useState<FsRevenueStoreDoc | null>(null);
  const [storeForm, setStoreForm] = useState<{
    name: string;
    classification: RevenueStoreClassification;
    status: RevenueStoreStatus;
    closedYear: string;
    notes: string;
  }>({
    name: '',
    classification: 'filial',
    status: 'ativa',
    closedYear: String(new Date().getFullYear()),
    notes: '',
  });

  // Excel Import modal
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importPreview, setImportPreview] = useState<ParsedRevenueImportResult | null>(null);
  const [newImportStoresConfig, setNewImportStoresConfig] = useState<
    Array<{
      name: string;
      classification: RevenueStoreClassification;
      status: RevenueStoreStatus;
    }>
  >([]);
  const [parsingExcel, setParsingExcel] = useState(false);

  // Shared confirmation dialog
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const filterState: RevenueFilterState = useMemo(
    () => ({
      channel,
      years: selectedYears,
      months: selectedMonths,
      classification,
      status: statusFilter,
      storeIds: selectedStoreIds,
      matrixOrder,
    }),
    [channel, selectedYears, selectedMonths, classification, statusFilter, selectedStoreIds, matrixOrder],
  );

  const analytics = useMemo(
    () => computeRevenueAnalytics(stores, entries, filterState),
    [stores, entries, filterState],
  );

  const storeById = useMemo(() => new Map(stores.map((s) => [s.id, s])), [stores]);

  // Base table filtered rows
  const filteredBaseEntries = useMemo(() => {
    const q = baseSearch.trim().toLowerCase();
    return entries.filter((e) => {
      if (baseYearFilter !== 'all' && e.year !== baseYearFilter) return false;
      if (baseMonthFilter !== 'all' && e.monthNum !== baseMonthFilter) return false;
      if (baseStoreFilter !== 'all' && e.storeId !== baseStoreFilter) return false;
      if (q) {
        const st = storeById.get(e.storeId);
        const hay = `${e.storeName} ${formatYearMonthLabel(e.year, e.monthNum)} ${e.yearMonth} ${
          st ? REVENUE_CLASSIFICATION_LABELS[st.classification] : ''
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, baseYearFilter, baseMonthFilter, baseStoreFilter, baseSearch, storeById]);

  const baseTotals = useMemo(() => {
    let ifoodRev = 0;
    let ifoodOrd = 0;
    let storeRev = 0;
    let storeOrd = 0;
    for (const e of filteredBaseEntries) {
      ifoodRev += e.ifoodRevenue;
      ifoodOrd += e.ifoodOrders;
      storeRev += e.storeRevenue;
      storeOrd += e.storeOrders;
    }
    const totalRev = ifoodRev + storeRev;
    const totalOrd = ifoodOrd + storeOrd;
    return {
      ifoodRev,
      ifoodOrd,
      storeRev,
      storeOrd,
      totalRev,
      totalOrd,
      avgTicket: calcTicket(totalRev, totalOrd),
    };
  }, [filteredBaseEntries]);

  // Helper to toggle years
  const toggleYear = (y: number) => {
    setSelectedYears((prev) => {
      if (prev.length === 0) {
        return [y];
      }
      if (prev.includes(y)) {
        const next = prev.filter((item) => item !== y);
        return next;
      }
      return [...prev, y].sort((a, b) => a - b);
    });
  };

  // Helper to toggle months
  const toggleMonth = (m: number) => {
    setSelectedMonths((prev) => {
      if (prev.includes(m)) {
        return prev.filter((item) => item !== m);
      }
      const next = [...prev, m].sort((a, b) => a - b);
      return next.length === 12 ? [] : next;
    });
  };

  // Helper to toggle store chip
  const toggleStoreChip = (storeId: string) => {
    const allIds = analytics.eligibleStores.map((s) => s.id);
    const current = selectedStoreIds === null ? allIds : selectedStoreIds;
    if (current.includes(storeId)) {
      const next = current.filter((id) => id !== storeId);
      setSelectedStoreIds(next);
    } else {
      const next = [...current, storeId];
      setSelectedStoreIds(next.length === allIds.length ? null : next);
    }
  };

  const executeConfirm = async () => {
    if (!confirmState) return;
    setConfirmLoading(true);
    try {
      await confirmState.action();
      setConfirmState(null);
    } catch (err) {
      onNotify((err as Error).message || 'Erro ao executar alteração.', 'error');
    } finally {
      setConfirmLoading(false);
    }
  };

  // Inline row edit handlers
  const startInlineEdit = (entry: FsRevenueEntryDoc) => {
    setEditingEntryId(entry.id);
    setEditDraft({
      ifoodRevenue: entry.ifoodRevenue.toFixed(2),
      ifoodOrders: String(entry.ifoodOrders),
      storeRevenue: entry.storeRevenue.toFixed(2),
      storeOrders: String(entry.storeOrders),
    });
  };

  const parseInputNum = (raw: string): number => {
    const clean = raw.replace(/\s+/g, '').replace(',', '.');
    const n = Number(clean);
    return Number.isFinite(n) && n >= 0 ? n : NaN;
  };

  const requestSaveInlineEdit = (entry: FsRevenueEntryDoc) => {
    const nextIfoodRev = parseInputNum(editDraft.ifoodRevenue);
    const nextIfoodOrd = parseInputNum(editDraft.ifoodOrders);
    const nextStoreRev = parseInputNum(editDraft.storeRevenue);
    const nextStoreOrd = parseInputNum(editDraft.storeOrders);

    if (
      Number.isNaN(nextIfoodRev) ||
      Number.isNaN(nextIfoodOrd) ||
      Number.isNaN(nextStoreRev) ||
      Number.isNaN(nextStoreOrd)
    ) {
      onNotify('Preencha valores numéricos válidos maiores ou iguais a zero.', 'error');
      return;
    }

    const rIfoodRev = Number(nextIfoodRev.toFixed(2));
    const rIfoodOrd = Math.round(nextIfoodOrd);
    const rStoreRev = Number(nextStoreRev.toFixed(2));
    const rStoreOrd = Math.round(nextStoreOrd);

    const oldTotal = entry.ifoodRevenue + entry.storeRevenue;
    const newTotal = rIfoodRev + rStoreRev;

    const details: string[] = [
      `Loja: ${entry.storeName} · Competência: ${formatYearMonthLabel(entry.year, entry.monthNum)}`,
    ];
    if (rIfoodRev !== entry.ifoodRevenue) {
      details.push(
        `Fat. iFood: ${formatCurrencyBRL(entry.ifoodRevenue)} → ${formatCurrencyBRL(rIfoodRev)}`,
      );
    }
    if (rIfoodOrd !== entry.ifoodOrders) {
      details.push(`Ped. iFood: ${formatInt(entry.ifoodOrders)} → ${formatInt(rIfoodOrd)}`);
    }
    if (rStoreRev !== entry.storeRevenue) {
      details.push(
        `Fat. Loja: ${formatCurrencyBRL(entry.storeRevenue)} → ${formatCurrencyBRL(rStoreRev)}`,
      );
    }
    if (rStoreOrd !== entry.storeOrders) {
      details.push(`Ped. Loja: ${formatInt(entry.storeOrders)} → ${formatInt(rStoreOrd)}`);
    }
    details.push(`Total Geral: ${formatCurrencyBRL(oldTotal)} → ${formatCurrencyBRL(newTotal)}`);

    setConfirmState({
      title: 'Confirmar alteração na Base de Faturamento',
      description: 'Revise os valores antes e depois da edição antes de gravar no banco.',
      details,
      confirmLabel: 'Confirmar Alteração',
      action: async () => {
        await upsertRevenueEntryFs(user, stores, {
          year: entry.year,
          monthNum: entry.monthNum,
          storeId: entry.storeId,
          ifoodRevenue: rIfoodRev,
          ifoodOrders: rIfoodOrd,
          storeRevenue: rStoreRev,
          storeOrders: rStoreOrd,
          existingEntries: entries,
        });
        setEditingEntryId(null);
        onNotify(
          `Lançamento de ${entry.storeName} (${formatYearMonthLabel(entry.year, entry.monthNum)}) atualizado.`,
          'info',
        );
      },
    });
  };

  const requestDeleteEntry = (entry: FsRevenueEntryDoc) => {
    const total = entry.ifoodRevenue + entry.storeRevenue;
    setConfirmState({
      title: 'Excluir lançamento de faturamento?',
      description: 'Esta ação removerá o registro mensal selecionado dos dashboards e da matriz.',
      details: [
        `Loja: ${entry.storeName}`,
        `Competência: ${formatYearMonthLabel(entry.year, entry.monthNum)}`,
        `Faturamento Total: ${formatCurrencyBRL(total)} (${formatInt(
          entry.ifoodOrders + entry.storeOrders,
        )} pedidos)`,
      ],
      confirmLabel: 'Excluir Lançamento',
      danger: true,
      action: async () => {
        await deleteRevenueEntryFs(entry.id);
        onNotify(
          `Registro de ${entry.storeName} (${formatYearMonthLabel(entry.year, entry.monthNum)}) excluído.`,
          'info',
        );
      },
    });
  };

  // Manual new entry modal submission -> goes through ConfirmDialog
  const handleEntryModalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetStore = stores.find((s) => s.id === entryForm.storeId);
    if (!targetStore) {
      onNotify('Selecione uma loja válida.', 'error');
      return;
    }
    const ifRev = parseInputNum(entryForm.ifoodRevenue || '0');
    const ifOrd = parseInputNum(entryForm.ifoodOrders || '0');
    const stRev = parseInputNum(entryForm.storeRevenue || '0');
    const stOrd = parseInputNum(entryForm.storeOrders || '0');

    if (Number.isNaN(ifRev) || Number.isNaN(ifOrd) || Number.isNaN(stRev) || Number.isNaN(stOrd)) {
      onNotify('Informe apenas valores numéricos válidos maiores ou iguais a zero.', 'error');
      return;
    }

    const rIfRev = Number(ifRev.toFixed(2));
    const rIfOrd = Math.round(ifOrd);
    const rStRev = Number(stRev.toFixed(2));
    const rStOrd = Math.round(stOrd);
    const existing = entries.find(
      (item) =>
        item.year === entryForm.year &&
        item.monthNum === entryForm.monthNum &&
        item.storeId === targetStore.id,
    );

    const details: string[] = [
      `Loja: ${targetStore.name} (${REVENUE_CLASSIFICATION_LABELS[targetStore.classification]})`,
      `Competência: ${formatYearMonthLabel(entryForm.year, entryForm.monthNum)}`,
      existing
        ? `iFood: ${formatCurrencyBRL(existing.ifoodRevenue)} (${formatInt(existing.ifoodOrders)} ped.) → ${formatCurrencyBRL(rIfRev)} (${formatInt(rIfOrd)} ped.)`
        : `iFood: ${formatCurrencyBRL(rIfRev)} (${formatInt(rIfOrd)} pedidos)`,
      existing
        ? `Loja: ${formatCurrencyBRL(existing.storeRevenue)} (${formatInt(existing.storeOrders)} ped.) → ${formatCurrencyBRL(rStRev)} (${formatInt(rStOrd)} ped.)`
        : `Loja: ${formatCurrencyBRL(rStRev)} (${formatInt(rStOrd)} pedidos)`,
      `Total do Lançamento: ${formatCurrencyBRL(rIfRev + rStRev)} (${formatInt(rIfOrd + rStOrd)} pedidos)`,
    ];

    setConfirmState({
      title: existing
        ? 'Confirmar substituição de competência existente'
        : 'Confirmar novo lançamento de faturamento',
      description: existing
        ? 'Já existe um registro para esta loja e mês. Confirme para atualizar os valores.'
        : 'Confirme os dados abaixo para incluir o lançamento na Base de Faturamento.',
      details,
      confirmLabel: existing ? 'Confirmar Atualização' : 'Confirmar Lançamento',
      action: async () => {
        await upsertRevenueEntryFs(user, stores, {
          year: entryForm.year,
          monthNum: entryForm.monthNum,
          storeId: targetStore.id,
          ifoodRevenue: rIfRev,
          ifoodOrders: rIfOrd,
          storeRevenue: rStRev,
          storeOrders: rStOrd,
          existingEntries: entries,
        });
        setShowEntryModal(false);
        onNotify(
          `Lançamento de ${targetStore.name} (${formatYearMonthLabel(
            entryForm.year,
            entryForm.monthNum,
          )}) salvo.`,
          'info',
        );
      },
    });
  };

  // Store CRUD modal submission
  const resetStoreForm = () => {
    setEditingStore(null);
    setStoreForm({
      name: '',
      classification: 'filial',
      status: 'ativa',
      closedYear: String(new Date().getFullYear()),
      notes: '',
    });
  };

  const handleStoreFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = storeForm.name.trim();
    if (!cleanName) {
      onNotify('Informe o nome da loja.', 'error');
      return;
    }
    const parsedClosedYear =
      storeForm.status === 'encerrada' && storeForm.closedYear
        ? Number(storeForm.closedYear)
        : null;

    if (editingStore) {
      setConfirmState({
        title: 'Confirmar edição da loja de faturamento',
        description: 'As alterações de classificação e status serão refletidas em todos os filtros e gráficos.',
        details: [
          `Nome: ${editingStore.name} → ${cleanName}`,
          `Classificação: ${REVENUE_CLASSIFICATION_LABELS[editingStore.classification]} → ${
            REVENUE_CLASSIFICATION_LABELS[storeForm.classification]
          }`,
          `Status: ${REVENUE_STATUS_LABELS[editingStore.status]} → ${
            REVENUE_STATUS_LABELS[storeForm.status]
          }`,
        ],
        confirmLabel: 'Salvar Loja',
        action: async () => {
          await updateRevenueStoreFs(editingStore, entries, {
            name: cleanName,
            classification: storeForm.classification,
            status: storeForm.status,
            closedYear: parsedClosedYear,
            notes: storeForm.notes,
          });
          resetStoreForm();
          onNotify(`Loja "${cleanName}" atualizada.`, 'info');
        },
      });
    } else {
      setConfirmState({
        title: 'Criar nova loja no Faturamento',
        description:
          'Esta loja ficará disponível exclusivamente no módulo de Faturamento (sem alterar as lojas de Custos/CMV).',
        details: [
          `Nome: ${cleanName}`,
          `Classificação: ${REVENUE_CLASSIFICATION_LABELS[storeForm.classification]}`,
          `Status: ${REVENUE_STATUS_LABELS[storeForm.status]}`,
        ],
        confirmLabel: 'Criar Loja',
        action: async () => {
          await createRevenueStoreFs(user, stores, {
            name: cleanName,
            classification: storeForm.classification,
            status: storeForm.status,
            closedYear: parsedClosedYear,
            notes: storeForm.notes,
          });
          resetStoreForm();
          onNotify(`Loja "${cleanName}" criada no Faturamento.`, 'info');
        },
      });
    }
  };

  const requestDeleteStore = (store: FsRevenueStoreDoc) => {
    const count = entries.filter((e) => e.storeId === store.id).length;
    setConfirmState({
      title: `Excluir loja "${store.name}"?`,
      description:
        'A loja e todos os seus lançamentos mensais no módulo de Faturamento serão removidos permanentemente.',
      details: [
        `Classificação: ${REVENUE_CLASSIFICATION_LABELS[store.classification]}`,
        `Lançamentos vinculados que serão excluídos: ${count}`,
      ],
      confirmLabel: 'Excluir Loja e Dados',
      danger: true,
      action: async () => {
        await deleteRevenueStoreFs(store, entries);
        if (editingStore?.id === store.id) resetStoreForm();
        onNotify(`Loja "${store.name}" removida do Faturamento.`, 'info');
      },
    });
  };

  // Excel upload handler
  const handleExcelFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setParsingExcel(true);
    try {
      const parsed = await parseRevenueExcelFile(file, stores);
      setImportPreview(parsed);
      setNewImportStoresConfig(parsed.newStoresDetected);
    } catch (err) {
      onNotify((err as Error).message || 'Não foi possível ler a planilha.', 'error');
    } finally {
      setParsingExcel(false);
    }
  };

  const requestConfirmImport = () => {
    if (!importPreview) return;
    const existingKeys = new Set(entries.map((e) => `${e.year}::${e.monthNum}::${e.storeId}`));
    let willUpdate = 0;
    let willCreate = 0;
    for (const r of importPreview.rows) {
      if (r.matchedStoreId && existingKeys.has(`${r.year}::${r.monthNum}::${r.matchedStoreId}`)) {
        willUpdate++;
      } else {
        willCreate++;
      }
    }

    setConfirmState({
      title: 'Confirmar importação de planilha de faturamento',
      description:
        'Os registros importados serão gravados na Base de Faturamento e refletidos imediatamente nos dashboards e na matriz.',
      details: [
        `Total de linhas lidas: ${importPreview.rows.length}`,
        `Novos lançamentos a criar: ${willCreate}`,
        `Competências existentes a atualizar: ${willUpdate}`,
        `Novas lojas a cadastrar automaticamente: ${newImportStoresConfig.length}`,
      ],
      confirmLabel: 'Confirmar Importação',
      action: async () => {
        const res = await importRevenueBatchFs(
          user,
          stores,
          entries,
          importPreview.rows,
          newImportStoresConfig,
        );
        setImportPreview(null);
        setNewImportStoresConfig([]);
        onNotify(
          `Importação concluída: ${res.entriesCreated} lançamentos criados, ${res.entriesUpdated} atualizados e ${res.storesCreated} loja(s) criada(s).`,
          'info',
        );
      },
    });
  };

  const openNewEntryModal = () => {
    const defaultStoreId =
      stores.find((s) => s.status === 'ativa')?.id || stores[0]?.id || '';
    const latestEntry = entries[0];
    setEntryForm({
      year: latestEntry?.year || new Date().getFullYear(),
      monthNum: latestEntry?.monthNum || new Date().getMonth() + 1,
      storeId: defaultStoreId,
      ifoodRevenue: '',
      ifoodOrders: '',
      storeRevenue: '',
      storeOrders: '',
    });
    setShowEntryModal(true);
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  const channelLabel =
    CHANNEL_OPTIONS.find((c) => c.id === channel)?.label || 'Geral (Loja + iFood)';

  const activeMonthsSummary =
    selectedMonths.length === 0
      ? 'Todos (Jan–Dez)'
      : selectedMonths
          .slice()
          .sort((a, b) => a - b)
          .map((m) => REVENUE_MONTH_LABELS[m - 1])
          .join(', ');

  const existingDuplicateForEntryForm = entries.find(
    (e) =>
      e.year === entryForm.year &&
      e.monthNum === entryForm.monthNum &&
      e.storeId === entryForm.storeId,
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <BadgeDollarSign className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Faturamento &amp; Canais (Loja + iFood)
            </h1>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Consolidado exclusivo do Administrador Master · {stores.length} loja(s) de faturamento e{' '}
            {entries.length} lançamento(s) mensais sincronizados.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              resetStoreForm();
              setShowStoresModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Building2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            Lojas de Faturamento ({stores.length})
          </button>
          <button
            type="button"
            onClick={() => {
              exportRevenueWorkbook({
                stores,
                entries,
                analytics,
                metric: matrixMetric,
                channel,
              });
              onNotify('Planilha Excel de Faturamento exportada.', 'info');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar Excel
          </button>
        </div>
      </div>

      {/* Internal Sub-Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 dark:border-slate-800 pb-2">
        {(
          [
            { id: 'dashboard', label: 'Dashboard Dinâmico', icon: LayoutDashboard },
            { id: 'charts', label: 'Gráficos Multi-Lojas', icon: BarChart3 },
            { id: 'matrix', label: 'Matriz Geral', icon: Table2 },
            { id: 'base', label: 'Base de Faturamento', icon: FileSpreadsheet },
          ] as Array<{ id: RevenueSubTab; label: string; icon: React.ComponentType<{ className?: string }> }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Shared Analytics Filter Bar (shown on Dashboard, Charts, Matrix) */}
      {subTab !== 'base' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Channel Switcher */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500 mr-1">
                <Filter className="w-3 h-3" />
                Canal:
              </span>
              {CHANNEL_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setChannel(opt.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    channel === opt.id
                      ? 'bg-slate-900 text-white dark:bg-emerald-700'
                      : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Years Multi-Toggle */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mr-1">
                Anos:
              </span>
              <button
                type="button"
                onClick={() => setSelectedYears([])}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
                  selectedYears.length === 0
                    ? 'bg-emerald-700 text-white'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                Todos ({analytics.availableYears.join(', ') || '—'})
              </button>
              {analytics.availableYears.map((y) => {
                const active = selectedYears.includes(y);
                return (
                  <button
                    key={y}
                    type="button"
                    onClick={() => toggleYear(y)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-mono font-semibold whitespace-nowrap ${
                      active
                        ? 'bg-emerald-700 text-white'
                        : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {y}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Months Multi-Toggle */}
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mr-1">
              Meses:
            </span>
            <button
              type="button"
              onClick={() => setSelectedMonths([])}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${
                selectedMonths.length === 0
                  ? 'bg-emerald-700 text-white'
                  : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              Todos (Jan–Dez)
            </button>
            {REVENUE_MONTH_LABELS.map((lbl, idx) => {
              const mNum = idx + 1;
              const active = selectedMonths.includes(mNum);
              return (
                <button
                  key={lbl}
                  type="button"
                  onClick={() => toggleMonth(mNum)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-emerald-700 text-white'
                      : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {lbl}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                Classificação da Loja
              </label>
              <select
                value={classification}
                onChange={(e) => {
                  setClassification(e.target.value as 'all' | RevenueStoreClassification);
                  setSelectedStoreIds(null);
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100"
              >
                <option value="all">Todas (Matriz + Próprias + Franquias)</option>
                <option value="matriz">Matriz</option>
                <option value="filial">Filial Própria</option>
                <option value="franquia">Franquia</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                Status Operacional
              </label>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'all' | RevenueStoreStatus);
                  setSelectedStoreIds(null);
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100"
              >
                <option value="all">Todas (Ativas + Encerradas)</option>
                <option value="ativa">Somente Ativas</option>
                <option value="encerrada">Somente Encerradas</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                Recorte Ativo
              </label>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 truncate">
                <strong className="font-mono">{analytics.effectiveYears.join(', ') || '—'}</strong> ·{' '}
                {activeMonthsSummary} · {analytics.activeStores.length} loja(s)
              </div>
            </div>
          </div>

          {/* Store Multi-Selector */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mr-1">
              Lojas:
            </span>
            <button
              type="button"
              onClick={() => setSelectedStoreIds(null)}
              className="rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Todas
            </button>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                setSelectedStoreIds(
                  analytics.eligibleStores
                    .filter((s) => s.status === 'ativa')
                    .map((s) => s.id),
                );
              }}
              className="rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Somente Ativas
            </button>
            <button
              type="button"
              onClick={() => setSelectedStoreIds([])}
              className="rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap mr-1"
            >
              Limpar
            </button>

            {analytics.eligibleStores.map((s) => {
              const checked =
                selectedStoreIds === null || selectedStoreIds.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => toggleStoreChip(s.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    checked
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                      : 'border border-slate-200 dark:border-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                  }`}
                >
                  <span>{s.name}</span>
                  {s.status === 'encerrada' && (
                    <span className="text-[10px] text-amber-600 dark:text-amber-400">
                      (Enc.{s.closedYear ? ` ${s.closedYear}` : ''})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* ==================================================================== */}
      {/* TAB 1: DASHBOARD DINÂMICO                                            */}
      {/* ==================================================================== */}
      {subTab === 'dashboard' && (
        <div className="space-y-6">
          {/* 4 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Faturamento ({channelLabel})
              </p>
              <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatCurrencyBRL(analytics.kpis.totalRevenue)}
              </p>
              <p className="mt-1.5 text-[11px] text-slate-500">
                iFood: {formatCurrencyBRL(analytics.kpis.ifoodRevenue)} · Loja:{' '}
                {formatCurrencyBRL(analytics.kpis.storeRevenue)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Pedidos Totais
              </p>
              <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatInt(analytics.kpis.totalOrders)}
              </p>
              <p className="mt-1.5 text-[11px] text-slate-500">
                iFood: {formatInt(analytics.kpis.ifoodOrders)} · Loja:{' '}
                {formatInt(analytics.kpis.storeOrders)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Ticket Médio (TM)
              </p>
              <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatCurrencyBRL(analytics.kpis.avgTicket)}
              </p>
              <p className="mt-1.5 text-[11px] text-slate-500">
                Base: {analytics.kpis.entriesCount} competência(s) no recorte
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Participação iFood %
              </p>
              <p className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {analytics.kpis.ifoodSharePct.toFixed(1).replace('.', ',')}%
              </p>
              <p className="mt-1.5 text-[11px] text-slate-500">
                Loja física: {analytics.kpis.storeSharePct.toFixed(1).replace('.', ',')}% do total
              </p>
            </div>
          </div>

          {/* Charts Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Monthly Channel Stacked/Bar Chart */}
            <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="mb-4">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Evolução Mensal Consolidada ({channelLabel})
                </h2>
                <p className="text-xs text-slate-500">
                  Comparativo mensal entre iFood e Loja ({analytics.effectiveYears.join(', ') || 'Todos os anos'})
                </p>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.monthlyConsolidated}
                    margin={{ top: 8, right: 12, left: 4, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="monthLabel" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis
                      tickFormatter={formatCompactBRL}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      width={66}
                    />
                    <Tooltip
                      formatter={(val, name) => [
                        formatCurrencyBRL(Number(val || 0)),
                        String(name || ''),
                      ]}
                      contentStyle={{
                        borderRadius: 10,
                        borderColor: '#cbd5e1',
                        fontSize: 12,
                      }}
                    />
                    <Legend verticalAlign="top" height={34} wrapperStyle={{ fontSize: 12 }} />
                    {channel !== 'loja' && (
                      <Bar
                        dataKey="ifoodRevenue"
                        name="iFood"
                        stackId="rev"
                        fill="#047857"
                        radius={channel === 'ifood' ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                      />
                    )}
                    {channel !== 'ifood' && (
                      <Bar
                        dataKey="storeRevenue"
                        name="Loja"
                        stackId="rev"
                        fill="#2563eb"
                        radius={[4, 4, 0, 0]}
                      />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Ranking por Loja Chart */}
            <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="mb-4">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Ranking de Faturamento por Loja
                </h2>
                <p className="text-xs text-slate-500">
                  Ordenado do maior para o menor volume ({channelLabel})
                </p>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.byStore.map((r) => ({
                      name: r.store.name,
                      revenue: Number(r.filteredRevenue.toFixed(2)),
                    }))}
                    layout="vertical"
                    margin={{ top: 8, right: 16, left: 8, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                    <XAxis
                      type="number"
                      tickFormatter={formatCompactBRL}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={92}
                      tick={{ fontSize: 11, fill: '#475569' }}
                    />
                    <Tooltip
                      formatter={(val) => [formatCurrencyBRL(Number(val || 0)), 'Faturamento']}
                      contentStyle={{ borderRadius: 10, borderColor: '#cbd5e1', fontSize: 12 }}
                    />
                    <Bar dataKey="revenue" name="Faturamento" radius={[0, 4, 4, 0]}>
                      {analytics.byStore.map((entry, idx) => (
                        <Cell
                          key={entry.store.id}
                          fill={STORE_CHART_COLORS[idx % STORE_CHART_COLORS.length]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {/* Consolidado Mensal Table */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Consolidado Mensal da Rede
                </h2>
                <p className="text-xs text-slate-500">
                  Detalhamento de faturamento, pedidos, ticket médio e share iFood por mês
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400">
                    <th className="px-4 py-2.5 text-left font-semibold">Mês / Ano</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Fat. iFood</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Ped. iFood</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Fat. Loja</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Ped. Loja</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Fat. Total</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Pedidos</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Ticket Médio</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Share iFood</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {analytics.monthlyConsolidated.map((row) => (
                    <tr
                      key={row.yearMonth}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-2 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        <span>{REVENUE_MONTH_LABELS[row.monthNum - 1]}</span>
                        <span className="ml-1.5 rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-600 dark:text-slate-300">
                          {row.year}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums">
                        {formatCurrencyBRL(row.ifoodRevenue)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {formatInt(row.ifoodOrders)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums">
                        {formatCurrencyBRL(row.storeRevenue)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {formatInt(row.storeOrders)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {formatCurrencyBRL(row.totalRevenue)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums">
                        {formatInt(row.totalOrders)}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
                        {row.totalOrders > 0 ? formatCurrencyBRL(row.avgTicket) : '—'}
                      </td>
                      <td className="px-4 py-2 text-right font-mono tabular-nums">
                        {row.totalRevenue > 0
                          ? `${row.ifoodSharePct.toFixed(1).replace('.', ',')}%`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Desempenho Comparativo por Loja */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Desempenho Comparativo por Loja
              </h2>
              <p className="text-xs text-slate-500">
                Ranking com classificação (Matriz, Filial Própria ou Franquia), status e participação na rede
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400">
                    <th className="px-4 py-2.5 text-left font-semibold">Loja</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Classificação</th>
                    <th className="px-4 py-2.5 text-left font-semibold">Status</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Fat. iFood</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Fat. Loja</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Faturamento ({channelLabel})</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Pedidos</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Ticket Médio</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Share iFood</th>
                    <th className="px-4 py-2.5 text-right font-semibold">% Rede</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {analytics.byStore.map((row) => (
                    <tr
                      key={row.store.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                        {row.store.name}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                        {REVENUE_CLASSIFICATION_LABELS[row.store.classification]}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                            row.store.status === 'ativa'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                        >
                          {REVENUE_STATUS_LABELS[row.store.status]}
                          {row.store.status === 'encerrada' && row.store.closedYear
                            ? ` (${row.store.closedYear})`
                            : ''}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {formatCurrencyBRL(row.ifoodRevenue)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {formatCurrencyBRL(row.storeRevenue)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {formatCurrencyBRL(row.filteredRevenue)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {formatInt(row.filteredOrders)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
                        {row.filteredOrders > 0 ? formatCurrencyBRL(row.avgTicket) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {row.totalRevenue > 0
                          ? `${row.ifoodSharePct.toFixed(1).replace('.', ',')}%`
                          : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium">
                        {row.shareOfNetworkPct.toFixed(1).replace('.', ',')}%
                      </td>
                    </tr>
                  ))}
                  {analytics.byStore.length === 0 && (
                    <tr>
                      <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                        Nenhuma loja selecionada nos filtros acima.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: GRÁFICOS MULTI-LOJAS                                          */}
      {/* ==================================================================== */}
      {subTab === 'charts' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Chart 1: Faturamento Mensal por Loja */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                1. Faturamento Mensal por Loja ({channelLabel})
              </h2>
              <p className="text-xs text-slate-500">
                Curva de receita mensal comparando as lojas selecionadas
              </p>
            </div>
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={analytics.multiStoreMonthly}
                  margin={{ top: 8, right: 14, left: 4, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="monthLabel" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis
                    tickFormatter={formatCompactBRL}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    width={64}
                  />
                  <Tooltip
                    formatter={(val, name) => [
                      formatCurrencyBRL(Number(val || 0)),
                      String(name || ''),
                    ]}
                    contentStyle={{ borderRadius: 10, borderColor: '#cbd5e1', fontSize: 12 }}
                  />
                  <Legend verticalAlign="top" height={36} wrapperStyle={{ fontSize: 11 }} />
                  {analytics.activeStores.map((s, idx) => (
                    <Line
                      key={s.id}
                      type="monotone"
                      dataKey={`${s.id}__rev`}
                      name={s.name}
                      stroke={STORE_CHART_COLORS[idx % STORE_CHART_COLORS.length]}
                      strokeWidth={2}
                      dot={{ r: 2.5 }}
                      activeDot={{ r: 5 }}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Chart 2: Pedidos Mensais por Loja */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                2. Pedidos Mensais por Loja ({channelLabel})
              </h2>
              <p className="text-xs text-slate-500">
                Volume mensal de pedidos atendidos por unidade
              </p>
            </div>
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={analytics.multiStoreMonthly}
                  margin={{ top: 8, right: 14, left: 4, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="monthLabel" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis
                    tickFormatter={(v: number) => formatInt(v)}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    width={52}
                  />
                  <Tooltip
                    formatter={(val, name) => [formatInt(Number(val || 0)), String(name || '')]}
                    contentStyle={{ borderRadius: 10, borderColor: '#cbd5e1', fontSize: 12 }}
                  />
                  <Legend verticalAlign="top" height={36} wrapperStyle={{ fontSize: 11 }} />
                  {analytics.activeStores.map((s, idx) => (
                    <Line
                      key={s.id}
                      type="monotone"
                      dataKey={`${s.id}__ord`}
                      name={s.name}
                      stroke={STORE_CHART_COLORS[idx % STORE_CHART_COLORS.length]}
                      strokeWidth={2}
                      dot={{ r: 2.5 }}
                      activeDot={{ r: 5 }}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Chart 3: Ticket Médio Mensal por Loja */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="mb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                3. Ticket Médio Mensal por Loja ({channelLabel})
              </h2>
              <p className="text-xs text-slate-500">
                Evolução do Ticket Médio (R$) por loja ao longo dos meses
              </p>
            </div>
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={analytics.multiStoreMonthly}
                  margin={{ top: 8, right: 14, left: 4, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="monthLabel" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis
                    tickFormatter={(v: number) => `R$ ${v.toFixed(0)}`}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    width={58}
                  />
                  <Tooltip
                    formatter={(val, name) => [
                      formatCurrencyBRL(Number(val || 0)),
                      String(name || ''),
                    ]}
                    contentStyle={{ borderRadius: 10, borderColor: '#cbd5e1', fontSize: 12 }}
                  />
                  <Legend verticalAlign="top" height={36} wrapperStyle={{ fontSize: 11 }} />
                  {analytics.activeStores.map((s, idx) => (
                    <Line
                      key={s.id}
                      type="monotone"
                      dataKey={`${s.id}__tkt`}
                      name={s.name}
                      stroke={STORE_CHART_COLORS[idx % STORE_CHART_COLORS.length]}
                      strokeWidth={2}
                      dot={{ r: 2.5 }}
                      activeDot={{ r: 5 }}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Chart 4: Comparativo Ano a Ano (YoY) */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  4. Comparativo Ano a Ano (YoY) — Rede
                </h2>
                <p className="text-xs text-slate-500">
                  Comparação mensal direta entre os anos ({channelLabel})
                </p>
              </div>
              <div className="flex items-center gap-1">
                {METRIC_OPTIONS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setYoyMetric(m.id)}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${
                      yoyMetric === m.id
                        ? 'bg-emerald-700 text-white'
                        : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {m.id === 'revenue' ? 'R$' : m.id === 'orders' ? 'Pedidos' : 'TM'}
                  </button>
                ))}
              </div>
            </div>
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={analytics.yoyComparison}
                  margin={{ top: 8, right: 14, left: 4, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="monthLabel" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis
                    tickFormatter={(v: number) =>
                      yoyMetric === 'orders'
                        ? formatInt(v)
                        : yoyMetric === 'ticket'
                          ? `R$ ${v.toFixed(0)}`
                          : formatCompactBRL(v)
                    }
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    width={64}
                  />
                  <Tooltip
                    formatter={(val, name) => [
                      yoyMetric === 'orders'
                        ? formatInt(Number(val || 0))
                        : formatCurrencyBRL(Number(val || 0)),
                      String(name || ''),
                    ]}
                    contentStyle={{ borderRadius: 10, borderColor: '#cbd5e1', fontSize: 12 }}
                  />
                  <Legend verticalAlign="top" height={36} wrapperStyle={{ fontSize: 12 }} />
                  {analytics.effectiveYears.map((y, idx) => {
                    const keyPrefix =
                      yoyMetric === 'revenue' ? 'rev' : yoyMetric === 'orders' ? 'ord' : 'tkt';
                    return (
                      <Bar
                        key={y}
                        dataKey={`${keyPrefix}_${y}`}
                        name={String(y)}
                        fill={YEAR_CHART_COLORS[idx % YEAR_CHART_COLORS.length]}
                        radius={[3, 3, 0, 0]}
                      />
                    );
                  })}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 3: MATRIZ GERAL                                                  */}
      {/* ==================================================================== */}
      {subTab === 'matrix' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Matriz Geral — Competência (Mês/Ano) × Lojas ({channelLabel})
              </h2>
              <p className="text-xs text-slate-500">
                Anos: {analytics.effectiveYears.join(', ') || 'Todos'} · Meses: {activeMonthsSummary} · Alterne entre Faturamento, Pedidos e Ticket Médio
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {analytics.effectiveYears.length > 1 && (
                <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950">
                  <button
                    type="button"
                    onClick={() => setMatrixOrder('chronological')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      matrixOrder === 'chronological'
                        ? 'bg-slate-900 text-white dark:bg-emerald-700'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Cronológico
                  </button>
                  <button
                    type="button"
                    onClick={() => setMatrixOrder('yoy_month')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      matrixOrder === 'yoy_month'
                        ? 'bg-slate-900 text-white dark:bg-emerald-700'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Comparar Mês a Mês (YoY)
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                {METRIC_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMatrixMetric(opt.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      matrixMetric === opt.id
                        ? 'bg-emerald-700 text-white'
                        : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-700 dark:text-slate-300">
                  <th className="sticky left-0 z-10 bg-slate-50 dark:bg-slate-950 px-4 py-3 text-left font-semibold min-w-[160px] border-r border-slate-200 dark:border-slate-800">
                    Mês / Ano
                  </th>
                  {analytics.matrix.stores.map((s) => (
                    <th key={s.id} className="px-4 py-3 text-right font-semibold min-w-[125px]">
                      <div>{s.name}</div>
                      <div className="text-[10px] font-normal text-slate-500">
                        {REVENUE_CLASSIFICATION_LABELS[s.classification]}
                      </div>
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 min-w-[140px] border-l border-slate-200 dark:border-slate-800">
                    TOTAL REDE
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {analytics.matrix.rows.map((row, idx) => {
                  const prevRow = idx > 0 ? analytics.matrix.rows[idx - 1] : null;
                  const groupChanged =
                    prevRow !== null &&
                    (matrixOrder === 'yoy_month'
                      ? prevRow.monthNum !== row.monthNum
                      : prevRow.year !== row.year);
                  const yearIdx = analytics.effectiveYears.indexOf(row.year);
                  const isLatestYear = yearIdx === analytics.effectiveYears.length - 1;
                  return (
                    <tr
                      key={row.yearMonth}
                      className={`hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                        groupChanged ? 'border-t-2 border-slate-300 dark:border-slate-700' : ''
                      }`}
                    >
                      <td className="sticky left-0 z-10 bg-white dark:bg-slate-900 px-4 py-2.5 font-semibold text-slate-900 dark:text-slate-100 border-r border-slate-200 dark:border-slate-800 whitespace-nowrap">
                        <div className="flex items-center justify-between gap-2">
                          <span>{REVENUE_MONTH_LABELS[row.monthNum - 1]}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold ${
                              isLatestYear
                                ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {row.year}
                          </span>
                        </div>
                      </td>
                      {analytics.matrix.stores.map((s) => (
                        <td
                          key={s.id}
                          className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300"
                        >
                          {formatMatrixCell(row.cells[s.id], matrixMetric)}
                        </td>
                      ))}
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50/40 dark:bg-emerald-950/20 border-l border-slate-200 dark:border-slate-800">
                        {formatMatrixCell(row.networkTotal, matrixMetric)}
                      </td>
                    </tr>
                  );
                })}
                {analytics.matrix.rows.length === 0 && (
                  <tr>
                    <td
                      colSpan={analytics.matrix.stores.length + 2}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      Nenhum dado encontrado para a combinação de anos, meses e lojas selecionada.
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-950 font-bold">
                  <td className="sticky left-0 z-10 bg-slate-100 dark:bg-slate-950 px-4 py-3 text-slate-900 dark:text-slate-100 border-r border-slate-200 dark:border-slate-800">
                    TOTAL DO PERÍODO
                  </td>
                  {analytics.matrix.stores.map((s) => (
                    <td
                      key={s.id}
                      className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100"
                    >
                      {formatMatrixCell(analytics.matrix.totals.cells[s.id], matrixMetric)}
                    </td>
                  ))}
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-800 dark:text-emerald-300 bg-emerald-100/70 dark:bg-emerald-950/50 border-l border-slate-200 dark:border-slate-800">
                    {formatMatrixCell(analytics.matrix.totals.networkTotal, matrixMetric)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      {/* ==================================================================== */}
      {/* TAB 4: BASE DE FATURAMENTO (EDITÁVEL + CONFIRMAÇÃO + IMPORT EXCEL)   */}
      {/* ==================================================================== */}
      {subTab === 'base' && (
        <div className="space-y-4">
          {/* Action & Filter Toolbar */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={baseSearch}
                    onChange={(e) => setBaseSearch(e.target.value)}
                    placeholder="Buscar loja ou mês..."
                    className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 w-48"
                  />
                </div>

                <select
                  value={baseYearFilter}
                  onChange={(e) =>
                    setBaseYearFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                  }
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100"
                >
                  <option value="all">Todos os anos</option>
                  {analytics.availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>

                <select
                  value={baseMonthFilter}
                  onChange={(e) =>
                    setBaseMonthFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                  }
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100"
                >
                  <option value="all">Todos os meses</option>
                  {REVENUE_MONTH_LABELS.map((lbl, idx) => (
                    <option key={lbl} value={idx + 1}>
                      {lbl}
                    </option>
                  ))}
                </select>

                <select
                  value={baseStoreFilter}
                  onChange={(e) => setBaseStoreFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100"
                >
                  <option value="all">Todas as lojas</option>
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => void handleExcelFileSelected(e)}
                />
                <button
                  type="button"
                  disabled={parsingExcel}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  {parsingExcel ? 'Lendo...' : 'Importar Excel'}
                </button>
                <button
                  type="button"
                  onClick={openNewEntryModal}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Novo Lançamento
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500">
              <span>
                Exibindo <strong className="text-slate-800 dark:text-slate-200">{filteredBaseEntries.length}</strong>{' '}
                registro(s) · Clique no ícone de lápis em qualquer linha para editar valores com confirmação antes de salvar.
              </span>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                Subtotal filtrado: <strong>{formatCurrencyBRL(baseTotals.totalRev)}</strong> ·{' '}
                {formatInt(baseTotals.totalOrd)} pedidos · TM{' '}
                <strong>{formatCurrencyBRL(baseTotals.avgTicket)}</strong>
              </span>
            </div>
          </section>

          {/* Editable Base Table */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400">
                    <th className="px-3.5 py-2.5 text-left font-semibold">Competência</th>
                    <th className="px-3.5 py-2.5 text-left font-semibold">Loja</th>
                    <th className="px-3.5 py-2.5 text-left font-semibold">Classif. / Status</th>
                    <th className="px-3.5 py-2.5 text-right font-semibold">Fat. iFood (R$)</th>
                    <th className="px-3.5 py-2.5 text-right font-semibold">Ped. iFood</th>
                    <th className="px-3.5 py-2.5 text-right font-semibold">Fat. Loja (R$)</th>
                    <th className="px-3.5 py-2.5 text-right font-semibold">Ped. Loja</th>
                    <th className="px-3.5 py-2.5 text-right font-semibold">Total (R$)</th>
                    <th className="px-3.5 py-2.5 text-right font-semibold">TM</th>
                    <th className="px-3.5 py-2.5 text-right font-semibold">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredBaseEntries.map((entry) => {
                    const isEditing = editingEntryId === entry.id;
                    const st = storeById.get(entry.storeId);
                    const totalRev = isEditing
                      ? (parseInputNum(editDraft.ifoodRevenue) || 0) +
                        (parseInputNum(editDraft.storeRevenue) || 0)
                      : entry.ifoodRevenue + entry.storeRevenue;
                    const totalOrd = isEditing
                      ? (parseInputNum(editDraft.ifoodOrders) || 0) +
                        (parseInputNum(editDraft.storeOrders) || 0)
                      : entry.ifoodOrders + entry.storeOrders;
                    const tm = calcTicket(totalRev, totalOrd);

                    return (
                      <tr
                        key={entry.id}
                        className={
                          isEditing
                            ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="px-3.5 py-2 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatYearMonthLabel(entry.year, entry.monthNum)}
                        </td>
                        <td className="px-3.5 py-2 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {st?.name || entry.storeName}
                        </td>
                        <td className="px-3.5 py-2 whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {st ? REVENUE_CLASSIFICATION_LABELS[st.classification] : 'Filial Própria'}{' '}
                          ·{' '}
                          <span
                            className={
                              st?.status === 'encerrada'
                                ? 'text-amber-700 dark:text-amber-400 font-medium'
                                : 'text-emerald-700 dark:text-emerald-400 font-medium'
                            }
                          >
                            {st ? REVENUE_STATUS_LABELS[st.status] : 'Ativa'}
                          </span>
                        </td>

                        {/* Fat iFood */}
                        <td className="px-3.5 py-2 text-right font-mono tabular-nums">
                          {isEditing ? (
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={editDraft.ifoodRevenue}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, ifoodRevenue: e.target.value }))
                              }
                              className="w-28 rounded border border-emerald-500 bg-white dark:bg-slate-950 px-2 py-1 text-right text-xs font-mono text-slate-900 dark:text-slate-100"
                            />
                          ) : (
                            formatCurrencyBRL(entry.ifoodRevenue)
                          )}
                        </td>

                        {/* Ped iFood */}
                        <td className="px-3.5 py-2 text-right font-mono tabular-nums">
                          {isEditing ? (
                            <input
                              type="number"
                              step="1"
                              min="0"
                              value={editDraft.ifoodOrders}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, ifoodOrders: e.target.value }))
                              }
                              className="w-20 rounded border border-emerald-500 bg-white dark:bg-slate-950 px-2 py-1 text-right text-xs font-mono text-slate-900 dark:text-slate-100"
                            />
                          ) : (
                            formatInt(entry.ifoodOrders)
                          )}
                        </td>

                        {/* Fat Loja */}
                        <td className="px-3.5 py-2 text-right font-mono tabular-nums">
                          {isEditing ? (
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={editDraft.storeRevenue}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, storeRevenue: e.target.value }))
                              }
                              className="w-28 rounded border border-emerald-500 bg-white dark:bg-slate-950 px-2 py-1 text-right text-xs font-mono text-slate-900 dark:text-slate-100"
                            />
                          ) : (
                            formatCurrencyBRL(entry.storeRevenue)
                          )}
                        </td>

                        {/* Ped Loja */}
                        <td className="px-3.5 py-2 text-right font-mono tabular-nums">
                          {isEditing ? (
                            <input
                              type="number"
                              step="1"
                              min="0"
                              value={editDraft.storeOrders}
                              onChange={(e) =>
                                setEditDraft((d) => ({ ...d, storeOrders: e.target.value }))
                              }
                              className="w-20 rounded border border-emerald-500 bg-white dark:bg-slate-950 px-2 py-1 text-right text-xs font-mono text-slate-900 dark:text-slate-100"
                            />
                          ) : (
                            formatInt(entry.storeOrders)
                          )}
                        </td>

                        <td className="px-3.5 py-2 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatCurrencyBRL(totalRev)}
                        </td>
                        <td className="px-3.5 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-medium whitespace-nowrap">
                          {totalOrd > 0 ? formatCurrencyBRL(tm) : '—'}
                        </td>
                        <td className="px-3.5 py-2 text-right whitespace-nowrap">
                          {isEditing ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => requestSaveInlineEdit(entry)}
                                title="Salvar com confirmação"
                                className="p-1.5 rounded-lg bg-emerald-700 text-white hover:bg-emerald-800"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingEntryId(null)}
                                title="Cancelar"
                                className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => startInlineEdit(entry)}
                                title="Editar valores"
                                className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => requestDeleteEntry(entry)}
                                title="Excluir registro"
                                className="p-1.5 rounded-lg text-slate-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}

                  {filteredBaseEntries.length === 0 && (
                    <tr>
                      <td colSpan={10} className="px-4 py-10 text-center text-slate-500">
                        Nenhum lançamento encontrado para os filtros aplicados.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL: NOVO / EDITAR LANÇAMENTO MANUAL                               */}
      {/* ==================================================================== */}
      {showEntryModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Lançamento Manual de Faturamento
                </h2>
                <p className="text-xs text-slate-500">
                  Insira faturamento e pedidos de iFood e Loja para qualquer competência
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEntryModal(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleEntryModalSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Ano
                  </label>
                  <input
                    type="number"
                    min={2020}
                    max={2100}
                    required
                    value={entryForm.year}
                    onChange={(e) =>
                      setEntryForm((f) => ({ ...f, year: Number(e.target.value) || 2026 }))
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Mês
                  </label>
                  <select
                    value={entryForm.monthNum}
                    onChange={(e) =>
                      setEntryForm((f) => ({ ...f, monthNum: Number(e.target.value) }))
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {REVENUE_MONTH_LABELS.map((lbl, idx) => (
                      <option key={lbl} value={idx + 1}>
                        {lbl} ({String(idx + 1).padStart(2, '0')})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Loja
                  </label>
                  <select
                    required
                    value={entryForm.storeId}
                    onChange={(e) => setEntryForm((f) => ({ ...f, storeId: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {existingDuplicateForEntryForm && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                  Já existe um registro para esta loja nesta competência (Total atual:{' '}
                  <strong>
                    {formatCurrencyBRL(
                      existingDuplicateForEntryForm.ifoodRevenue +
                        existingDuplicateForEntryForm.storeRevenue,
                    )}
                  </strong>
                  ). Ao confirmar, os valores serão substituídos.
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Faturamento iFood (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={entryForm.ifoodRevenue}
                    onChange={(e) =>
                      setEntryForm((f) => ({ ...f, ifoodRevenue: e.target.value }))
                    }
                    placeholder="0,00"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Pedidos iFood
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={entryForm.ifoodOrders}
                    onChange={(e) =>
                      setEntryForm((f) => ({ ...f, ifoodOrders: e.target.value }))
                    }
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Faturamento Loja (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={entryForm.storeRevenue}
                    onChange={(e) =>
                      setEntryForm((f) => ({ ...f, storeRevenue: e.target.value }))
                    }
                    placeholder="0,00"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Pedidos Loja
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={entryForm.storeOrders}
                    onChange={(e) =>
                      setEntryForm((f) => ({ ...f, storeOrders: e.target.value }))
                    }
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEntryModal(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  Revisar e Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL: GERENCIAR / CRIAR LOJAS DE FATURAMENTO                        */}
      {/* ==================================================================== */}
      {showStoresModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <StoreIcon className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    Lojas do Módulo de Faturamento
                  </h2>
                  <p className="text-xs text-slate-500">
                    Lista independente das lojas de Custos/CMV · Classifique como Matriz, Filial Própria ou Franquia
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowStoresModal(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              {/* Create / Edit Store Form */}
              <form
                onSubmit={handleStoreFormSubmit}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    {editingStore ? `Editando: ${editingStore.name}` : 'Cadastrar Nova Loja'}
                  </h3>
                  {editingStore && (
                    <button
                      type="button"
                      onClick={resetStoreForm}
                      className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                    >
                      Cancelar edição
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Nome da Loja
                    </label>
                    <input
                      type="text"
                      required
                      value={storeForm.name}
                      onChange={(e) => setStoreForm((f) => ({ ...f, name: e.target.value }))}
                      placeholder="Ex.: Copacabana"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Classificação
                    </label>
                    <select
                      value={storeForm.classification}
                      onChange={(e) =>
                        setStoreForm((f) => ({
                          ...f,
                          classification: e.target.value as RevenueStoreClassification,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="matriz">Matriz</option>
                      <option value="filial">Filial Própria</option>
                      <option value="franquia">Franquia</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Status
                    </label>
                    <select
                      value={storeForm.status}
                      onChange={(e) =>
                        setStoreForm((f) => ({
                          ...f,
                          status: e.target.value as RevenueStoreStatus,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="ativa">Ativa</option>
                      <option value="encerrada">Encerrada</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      {storeForm.status === 'encerrada' ? 'Ano Encerramento' : 'Observações'}
                    </label>
                    {storeForm.status === 'encerrada' ? (
                      <input
                        type="number"
                        min={2020}
                        max={2100}
                        value={storeForm.closedYear}
                        onChange={(e) =>
                          setStoreForm((f) => ({ ...f, closedYear: e.target.value }))
                        }
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                      />
                    ) : (
                      <input
                        type="text"
                        value={storeForm.notes}
                        onChange={(e) => setStoreForm((f) => ({ ...f, notes: e.target.value }))}
                        placeholder="Opcional"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                    )}
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {editingStore ? 'Revisar Edição' : 'Criar Loja'}
                  </button>
                </div>
              </form>

              {/* Stores List */}
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400">
                      <th className="px-3.5 py-2.5 text-left font-semibold">Loja</th>
                      <th className="px-3.5 py-2.5 text-left font-semibold">Classificação</th>
                      <th className="px-3.5 py-2.5 text-left font-semibold">Status</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">Meses</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {stores.map((s) => {
                      const entryCount = entries.filter((e) => e.storeId === s.id).length;
                      return (
                        <tr key={s.id}>
                          <td className="px-3.5 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                            {s.name}
                            {s.notes && (
                              <p className="text-[10px] font-normal text-slate-500">{s.notes}</p>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5">
                            {REVENUE_CLASSIFICATION_LABELS[s.classification]}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${
                                s.status === 'ativa'
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                              }`}
                            >
                              {REVENUE_STATUS_LABELS[s.status]}
                              {s.status === 'encerrada' && s.closedYear
                                ? ` (${s.closedYear})`
                                : ''}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                            {entryCount}
                          </td>
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingStore(s);
                                  setStoreForm({
                                    name: s.name,
                                    classification: s.classification,
                                    status: s.status,
                                    closedYear: String(s.closedYear || new Date().getFullYear()),
                                    notes: s.notes || '',
                                  });
                                }}
                                title="Editar loja"
                                className="p-1.5 rounded text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => requestDeleteStore(s)}
                                title="Excluir loja"
                                className="p-1.5 rounded text-slate-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL: IMPORTAR PLANILHA EXCEL / CSV                                 */}
      {/* ==================================================================== */}
      {importPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Prévia da Importação Excel
                </h2>
                <p className="text-xs text-slate-500">
                  {importPreview.rows.length} linha(s) válidas detectadas para sincronização
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setImportPreview(null);
                  setNewImportStoresConfig([]);
                }}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {importPreview.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                  <p className="font-semibold">Avisos durante a leitura:</p>
                  {importPreview.warnings.slice(0, 5).map((w, i) => (
                    <p key={i}>{w}</p>
                  ))}
                </div>
              )}

              {newImportStoresConfig.length > 0 && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 space-y-3">
                  <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                    Novas lojas detectadas na planilha ({newImportStoresConfig.length}): defina a classificação antes de importar
                  </p>
                  <div className="space-y-2">
                    {newImportStoresConfig.map((ns, idx) => (
                      <div key={ns.name} className="flex flex-wrap items-center gap-3 text-xs">
                        <span className="font-semibold text-slate-900 dark:text-slate-100 min-w-[140px]">
                          {ns.name}
                        </span>
                        <select
                          value={ns.classification}
                          onChange={(e) => {
                            const val = e.target.value as RevenueStoreClassification;
                            setNewImportStoresConfig((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, classification: val } : item,
                              ),
                            );
                          }}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs"
                        >
                          <option value="matriz">Matriz</option>
                          <option value="filial">Filial Própria</option>
                          <option value="franquia">Franquia</option>
                        </select>
                        <select
                          value={ns.status}
                          onChange={(e) => {
                            const val = e.target.value as RevenueStoreStatus;
                            setNewImportStoresConfig((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, status: val } : item)),
                            );
                          }}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs"
                        >
                          <option value="ativa">Ativa</option>
                          <option value="encerrada">Encerrada</option>
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400">
                      <th className="px-3 py-2 text-left font-semibold">Competência</th>
                      <th className="px-3 py-2 text-left font-semibold">Loja</th>
                      <th className="px-3 py-2 text-right font-semibold">Fat. iFood</th>
                      <th className="px-3 py-2 text-right font-semibold">Ped. iFood</th>
                      <th className="px-3 py-2 text-right font-semibold">Fat. Loja</th>
                      <th className="px-3 py-2 text-right font-semibold">Ped. Loja</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {importPreview.rows.slice(0, 20).map((r) => (
                      <tr key={`${r.yearMonth}-${r.storeName}`}>
                        <td className="px-3 py-1.5 font-mono">
                          {formatYearMonthLabel(r.year, r.monthNum)}
                        </td>
                        <td className="px-3 py-1.5 font-medium">{r.storeName}</td>
                        <td className="px-3 py-1.5 text-right font-mono">
                          {formatCurrencyBRL(r.ifoodRevenue)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">
                          {formatInt(r.ifoodOrders)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">
                          {formatCurrencyBRL(r.storeRevenue)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">
                          {formatInt(r.storeOrders)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {importPreview.rows.length > 20 && (
                  <p className="px-3 py-2 text-[11px] text-slate-500 border-t border-slate-100 dark:border-slate-800">
                    Mostrando 20 de {importPreview.rows.length} linhas.
                  </p>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setImportPreview(null);
                  setNewImportStoresConfig([]);
                }}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={requestConfirmImport}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                Revisar e Importar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        details={confirmState?.details}
        confirmLabel={confirmState?.confirmLabel}
        danger={confirmState?.danger}
        loading={confirmLoading}
        onConfirm={() => void executeConfirm()}
        onCancel={() => {
          if (!confirmLoading) setConfirmState(null);
        }}
      />
    </div>
  );
};
