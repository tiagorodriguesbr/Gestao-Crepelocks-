import React, { useMemo, useState } from 'react';
import {
  Building2,
  Plus,
  Copy,
  Trash2,
  Pencil,
  CheckCircle2,
  X,
  ArrowRight,
} from 'lucide-react';
import {
  createStoreFs,
  deleteStoreFs,
  replicateStoreDataFs,
  updateStoreFs,
  type ReplicationResultItem,
} from '../lib/firestoreStore';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { STORE_TYPE_LABELS } from '../types';
import type { AuthUser, StoreDoc, StoreType } from '../types';

interface StoresManagementViewProps {
  user: AuthUser;
  stores: StoreDoc[];
  users: AuthUser[];
  activeStoreId: string;
  onSelectStore: (storeId: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'warn' | 'error') => void;
}

export const StoresManagementView: React.FC<StoresManagementViewProps> = ({
  user,
  stores,
  users,
  activeStoreId,
  onSelectStore,
  onNotify,
}) => {
  // Create store modal
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: '',
    code: '',
    city: '',
    type: 'franquia' as StoreType,
    initMode: 'official_seed' as 'empty' | 'official_seed' | 'clone',
    sourceStoreId: stores[0]?.id || 'matriz',
  });
  const [creating, setCreating] = useState(false);

  // Edit store modal
  const [editTarget, setEditTarget] = useState<StoreDoc | null>(null);
  const [editForm, setEditForm] = useState({
    name: '',
    code: '',
    city: '',
    type: 'franquia' as StoreType,
    active: true,
  });
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete store dialog
  const [deleteTarget, setDeleteTarget] = useState<StoreDoc | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Replication panel state
  const [repSourceId, setRepSourceId] = useState<string>(activeStoreId || stores[0]?.id || 'matriz');
  const [repTargetIds, setRepTargetIds] = useState<string[]>([]);
  const [includeCatalog, setIncludeCatalog] = useState(true);
  const [includeMonthlyPrices, setIncludeMonthlyPrices] = useState(true);
  const [includeRecipesAndCmv, setIncludeRecipesAndCmv] = useState(true);
  const [repMode, setRepMode] = useState<'merge_new_only' | 'overwrite'>('merge_new_only');
  const [confirmReplicate, setConfirmReplicate] = useState(false);
  const [replicating, setReplicating] = useState(false);
  const [lastRepResults, setLastRepResults] = useState<ReplicationResultItem[] | null>(null);

  const sourceStore = useMemo(
    () => stores.find((s) => s.id === repSourceId) || stores[0] || null,
    [stores, repSourceId],
  );

  const availableTargets = useMemo(
    () => stores.filter((s) => s.id !== (sourceStore?.id || '')),
    [stores, sourceStore],
  );

  const selectedTargets = useMemo(
    () => availableTargets.filter((s) => repTargetIds.includes(s.id)),
    [availableTargets, repTargetIds],
  );

  const toggleTarget = (storeId: string) => {
    setRepTargetIds((prev) =>
      prev.includes(storeId) ? prev.filter((id) => id !== storeId) : [...prev, storeId],
    );
  };

  const handleCreateStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const cloneSource =
        createForm.initMode === 'clone'
          ? stores.find((s) => s.id === createForm.sourceStoreId) || stores[0]
          : null;
      const created = await createStoreFs(user, users, {
        name: createForm.name,
        code: createForm.code || `LJ-${String(stores.length + 1).padStart(2, '0')}`,
        city: createForm.city,
        type: createForm.type,
        initMode: createForm.initMode,
        sourceStore: cloneSource,
      });
      setShowCreate(false);
      setCreateForm({
        name: '',
        code: '',
        city: '',
        type: 'franquia',
        initMode: 'official_seed',
        sourceStoreId: stores[0]?.id || 'matriz',
      });
      onSelectStore(created.id);
      onNotify(`Loja "${created.name}" criada com base independente e ativada.`, 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setCreating(false);
    }
  };

  const openEditStore = (s: StoreDoc) => {
    setEditTarget(s);
    setEditForm({
      name: s.name,
      code: s.code,
      city: s.city,
      type: s.type,
      active: s.active,
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    try {
      await updateStoreFs(user, editTarget, editForm);
      setEditTarget(null);
      onNotify(`Loja "${editForm.name}" atualizada.`, 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteStore = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteStoreFs(user, deleteTarget);
      if (activeStoreId === deleteTarget.id) {
        const fallback = stores.find((s) => s.id !== deleteTarget.id);
        if (fallback) onSelectStore(fallback.id);
      }
      onNotify(`Loja "${deleteTarget.name}" excluída permanentemente.`, 'info');
      setDeleteTarget(null);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleExecuteReplication = async () => {
    if (!sourceStore || selectedTargets.length === 0) return;
    setReplicating(true);
    try {
      const res = await replicateStoreDataFs(user, sourceStore, selectedTargets, {
        includeCatalog,
        includeMonthlyPrices: includeCatalog && includeMonthlyPrices,
        includeRecipesAndCmv,
        mode: repMode,
      });
      setLastRepResults(res);
      setConfirmReplicate(false);
      onNotify(
        `Replicação concluída de "${sourceStore.name}" para ${res.length} ${
          res.length === 1 ? 'loja' : 'lojas'
        }.`,
        'info',
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setReplicating(false);
    }
  };

  if (user.role !== 'admin_master') {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-sm text-slate-600 dark:text-slate-400">
        A gestão de lojas e replicação entre unidades é exclusiva do perfil <strong>Administrador Master</strong>.
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Exclusivo Administrador Master · Cada unidade opera com base de dados independente no Firestore
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Lojas &amp; Replicação de Dados
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Nova Loja
        </button>
      </div>

      {/* Section 1: Registered Stores Grid */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Unidades da Rede ({stores.length})
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {stores.map((s) => {
            const isCurrent = s.id === activeStoreId;
            const franchiseesCount = users.filter(
              (u) => u.role === 'franqueado' && u.active && u.assignedStoreIds.includes(s.id),
            ).length;
            return (
              <div
                key={s.id}
                className={`rounded-xl border bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4 ${
                  isCurrent
                    ? 'border-emerald-600 dark:border-emerald-500'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Building2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {s.name}
                      </h3>
                    </div>
                    <span className="font-mono text-[11px] font-medium text-slate-500 shrink-0">
                      {s.code}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    {STORE_TYPE_LABELS[s.type]} {s.city ? `· ${s.city}` : ''} ·{' '}
                    {s.active ? 'Ativa' : 'Inativa'}
                  </p>
                  <p className="mt-1 text-[11px] font-mono text-slate-500">
                    {s.memberIds.length} usuários com acesso ({franchiseesCount}{' '}
                    {franchiseesCount === 1 ? 'franqueado' : 'franqueados'})
                  </p>
                </div>

                <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  {isCurrent ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Loja aberta agora
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectStore(s.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                    >
                      Abrir esta loja
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditStore(s)}
                      title="Editar loja"
                      className="p-1.5 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {s.id !== 'matriz' && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(s)}
                        title="Excluir loja"
                        className="p-1.5 rounded text-slate-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 2: Store-to-Store Replication (1-by-1 or Batch) */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
        <div>
          <div className="flex items-center gap-2">
            <Copy className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Replicação de Dados entre Lojas (Individual ou em Lote)
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Copie catálogo de insumos, cotações mensais e/ou receitas &amp; CMV de uma loja de origem para uma ou múltiplas lojas destino.
          </p>
        </div>

        {stores.length < 2 ? (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-5 text-xs text-slate-600 dark:text-slate-400">
            Cadastre pelo menos mais uma unidade (filial ou franquia) acima para habilitar a replicação entre lojas.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Column A: Source & Target Stores */}
            <div className="lg:col-span-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  1. Loja de Origem (de onde copiar)
                </label>
                <select
                  value={sourceStore?.id || ''}
                  onChange={(e) => {
                    setRepSourceId(e.target.value);
                    setRepTargetIds((prev) => prev.filter((id) => id !== e.target.value));
                  }}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100"
                >
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code}) — {STORE_TYPE_LABELS[s.type]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    2. Lojas de Destino ({selectedTargets.length} selecionadas)
                  </label>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setRepTargetIds(availableTargets.map((t) => t.id))}
                      className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
                    >
                      Selecionar todas
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => setRepTargetIds([])}
                      className="text-slate-500 hover:underline"
                    >
                      Limpar
                    </button>
                  </div>
                </div>
                <div className="space-y-1.5 max-h-52 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                  {availableTargets.map((t) => {
                    const checked = repTargetIds.includes(t.id);
                    return (
                      <label
                        key={t.id}
                        className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleTarget(t.id)}
                            className="rounded border-slate-300 text-emerald-700"
                          />
                          <span className="font-medium truncate">{t.name}</span>
                        </span>
                        <span className="font-mono text-[11px] text-slate-400 shrink-0">
                          {t.code}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Column B: Modules & Replication Mode */}
            <div className="lg:col-span-6 space-y-4">
              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
                  3. Módulos a Replicar
                </p>
                <div className="space-y-2 rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeCatalog}
                      onChange={(e) => setIncludeCatalog(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-emerald-700"
                    />
                    <span>
                      <strong className="text-slate-900 dark:text-slate-100 block">
                        Categorias e Insumos (Planilha de Custos)
                      </strong>
                      <span className="text-[11px] text-slate-500">
                        Estrutura de categorias, limites de variação e lista de ingredientes.
                      </span>
                    </span>
                  </label>
                  <label
                    className={`flex items-start gap-2.5 pl-6 ${
                      includeCatalog ? 'cursor-pointer' : 'opacity-40 pointer-events-none'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={includeMonthlyPrices}
                      disabled={!includeCatalog}
                      onChange={(e) => setIncludeMonthlyPrices(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-emerald-700"
                    />
                    <span>
                      <strong className="text-slate-800 dark:text-slate-200 block">
                        Incluir cotações mensais (12 meses)
                      </strong>
                      <span className="text-[11px] text-slate-500">
                        Desmarque para enviar apenas os nomes dos insumos sem preços.
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 cursor-pointer pt-1 border-t border-slate-100 dark:border-slate-800">
                    <input
                      type="checkbox"
                      checked={includeRecipesAndCmv}
                      onChange={(e) => setIncludeRecipesAndCmv(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-emerald-700"
                    />
                    <span>
                      <strong className="text-slate-900 dark:text-slate-100 block">
                        Receitas, Fichas Técnicas e Projeção de CMV
                      </strong>
                      <span className="text-[11px] text-slate-500">
                        Fichas técnicas, produtos, preços mensais de venda e metas de margem.
                      </span>
                    </span>
                  </label>
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
                  4. Modo de Replicação
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <label
                    className={`rounded-lg border p-3 cursor-pointer transition-colors ${
                      repMode === 'merge_new_only'
                        ? 'border-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                      <input
                        type="radio"
                        name="repMode"
                        checked={repMode === 'merge_new_only'}
                        onChange={() => setRepMode('merge_new_only')}
                        className="text-emerald-700"
                      />
                      Somente novos itens
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Mantém preços e itens locais das lojas destino e adiciona apenas o que não existe lá.
                    </p>
                  </label>

                  <label
                    className={`rounded-lg border p-3 cursor-pointer transition-colors ${
                      repMode === 'overwrite'
                        ? 'border-red-600 bg-red-50/50 dark:bg-red-950/30'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                      <input
                        type="radio"
                        name="repMode"
                        checked={repMode === 'overwrite'}
                        onChange={() => setRepMode('overwrite')}
                        className="text-red-700"
                      />
                      Sobrescrever módulos
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Substitui integralmente os módulos selecionados para espelhar exatamente a loja de origem.
                    </p>
                  </label>
                </div>
              </div>

              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  disabled={
                    !sourceStore ||
                    selectedTargets.length === 0 ||
                    (!includeCatalog && !includeRecipesAndCmv)
                  }
                  onClick={() => setConfirmReplicate(true)}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <Copy className="w-4 h-4" />
                  Replicar para {selectedTargets.length}{' '}
                  {selectedTargets.length === 1 ? 'loja' : 'lojas'}
                </button>
              </div>
            </div>
          </div>
        )}

        {lastRepResults && lastRepResults.length > 0 && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/30 p-4 space-y-2">
            <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
              Resultado da última replicação:
            </p>
            <div className="divide-y divide-emerald-200/50 dark:divide-emerald-900/50 text-xs">
              {lastRepResults.map((r) => (
                <div key={r.storeId} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {r.storeName}
                  </span>
                  <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                    {r.categoriesWritten} cats · {r.ingredientsWritten} insumos · {r.recipesWritten} receitas · {r.productsWritten} produtos
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Modal: Create Store */}
      {showCreate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Criar Nova Loja com Base Própria
              </h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateStore(e)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nome da Loja
                  </label>
                  <input
                    type="text"
                    required
                    value={createForm.name}
                    onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                    placeholder="Ex: Franquia Shopping Barra"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Código
                  </label>
                  <input
                    type="text"
                    required
                    value={createForm.code}
                    onChange={(e) => setCreateForm({ ...createForm, code: e.target.value })}
                    placeholder="FRQ-01"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Cidade / Região
                  </label>
                  <input
                    type="text"
                    value={createForm.city}
                    onChange={(e) => setCreateForm({ ...createForm, city: e.target.value })}
                    placeholder="Ex: Rio de Janeiro - RJ"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Tipo de Unidade
                  </label>
                  <select
                    value={createForm.type}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, type: e.target.value as StoreType })
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="franquia">Franquia</option>
                    <option value="filial">Filial Própria</option>
                    <option value="matriz">Matriz</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Inicialização da Base de Dados
                </label>
                <div className="space-y-2 text-xs">
                  <label className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 cursor-pointer">
                    <input
                      type="radio"
                      name="initMode"
                      checked={createForm.initMode === 'official_seed'}
                      onChange={() => setCreateForm({ ...createForm, initMode: 'official_seed' })}
                    />
                    <span>
                      <strong>Catálogo Oficial Padrão</strong> (10 categorias, 114 insumos e 6 fichas técnicas)
                    </span>
                  </label>
                  <label className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 cursor-pointer">
                    <input
                      type="radio"
                      name="initMode"
                      checked={createForm.initMode === 'clone'}
                      onChange={() => setCreateForm({ ...createForm, initMode: 'clone' })}
                    />
                    <span>
                      <strong>Clonar base completa de uma loja existente</strong>
                    </span>
                  </label>
                  {createForm.initMode === 'clone' && (
                    <div className="pl-6">
                      <select
                        value={createForm.sourceStoreId}
                        onChange={(e) =>
                          setCreateForm({ ...createForm, sourceStoreId: e.target.value })
                        }
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      >
                        {stores.map((s) => (
                          <option key={s.id} value={s.id}>
                            Copiar de: {s.name} ({s.code})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <label className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 cursor-pointer">
                    <input
                      type="radio"
                      name="initMode"
                      checked={createForm.initMode === 'empty'}
                      onChange={() => setCreateForm({ ...createForm, initMode: 'empty' })}
                    />
                    <span>
                      <strong>Começar zerada</strong> (você replica ou importa depois)
                    </span>
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {creating ? 'Criando loja...' : 'Criar Loja'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Store */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Editar Unidade
              </h2>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nome da Loja
                </label>
                <input
                  type="text"
                  required
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Código
                  </label>
                  <input
                    type="text"
                    required
                    value={editForm.code}
                    onChange={(e) => setEditForm({ ...editForm, code: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Tipo
                  </label>
                  <select
                    value={editForm.type}
                    onChange={(e) =>
                      setEditForm({ ...editForm, type: e.target.value as StoreType })
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="matriz">Matriz</option>
                    <option value="filial">Filial</option>
                    <option value="franquia">Franquia</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Cidade
                </label>
                <input
                  type="text"
                  value={editForm.city}
                  onChange={(e) => setEditForm({ ...editForm, city: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmReplicate}
        title="Confirmar replicação entre lojas?"
        description={
          repMode === 'overwrite'
            ? 'Os módulos selecionados serão SOBRESCRITOS nas lojas destino, substituindo integralmente os registros atuais delas.'
            : 'Apenas os registros que ainda não existem serão copiados para as lojas destino, preservando os valores locais atuais.'
        }
        details={[
          `Origem: ${sourceStore?.name || ''}`,
          `Destinos (${selectedTargets.length}): ${selectedTargets.map((t) => t.name).join(', ')}`,
          `Módulos: ${[
            includeCatalog
              ? includeMonthlyPrices
                ? 'Catálogo + Cotações 12M'
                : 'Catálogo (sem preços)'
              : null,
            includeRecipesAndCmv ? 'Receitas & CMV' : null,
          ]
            .filter(Boolean)
            .join(' + ')}`,
          `Modo: ${repMode === 'overwrite' ? 'Sobrescrever' : 'Somente novos itens'}`,
        ]}
        confirmLabel={repMode === 'overwrite' ? 'Confirmar e sobrescrever' : 'Confirmar replicação'}
        danger={repMode === 'overwrite'}
        loading={replicating}
        onConfirm={() => void handleExecuteReplication()}
        onCancel={() => setConfirmReplicate(false)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Excluir loja "${deleteTarget?.name || ''}"?`}
        description="Todos os insumos, cotações, receitas, produtos e logs desta unidade serão removidos permanentemente."
        confirmLabel="Excluir loja"
        danger
        loading={deleting}
        onConfirm={() => void handleDeleteStore()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
