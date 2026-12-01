import React, { useMemo, useState } from 'react';
import { Search, Trash2, ScrollText } from 'lucide-react';
import { clearStoreLogsFs } from '../lib/firestoreStore';
import { ConfirmDialog } from '../components/ConfirmDialog';
import type { AuditLogRow, AuthUser, StoreDoc } from '../types';

interface ActivityLogsViewProps {
  user: AuthUser;
  store: StoreDoc | null;
  logs: AuditLogRow[];
  loading: boolean;
  onNotify: (msg: string, tone?: 'info' | 'warn' | 'error') => void;
}

const ACTION_LABELS: Record<string, string> = {
  INSERT: 'Criação',
  UPDATE: 'Edição',
  DELETE: 'Exclusão',
  IMPORT: 'Importação',
  BACKUP: 'Backup',
  RESTORE: 'Restauração',
  REPLICATE: 'Replicação',
  SEED: 'Base Oficial',
  STORE: 'Loja',
  USER: 'Acesso',
};

const MODULE_LABELS: Record<string, string> = {
  ingredients: 'Planilha de Custos',
  products: 'Receitas & CMV',
  categories: 'Categorias',
  stores: 'Lojas',
  users: 'Acessos',
  backupHistory: 'Backups',
  auditLogs: 'Logs',
};

export const ActivityLogsView: React.FC<ActivityLogsViewProps> = ({
  user,
  store,
  logs,
  loading,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (actionFilter && log.action !== actionFilter) return false;
      if (moduleFilter && log.table_name !== moduleFilter) return false;
      if (!q) return true;
      return (
        log.summary.toLowerCase().includes(q) ||
        log.user_email.toLowerCase().includes(q) ||
        log.table_name.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q)
      );
    });
  }, [logs, search, actionFilter, moduleFilter]);

  const handleClearLogs = async () => {
    if (!store) return;
    setClearing(true);
    try {
      await clearStoreLogsFs(store, user, logs);
      setConfirmClear(false);
      onNotify(`Histórico de logs da loja "${store.name}" limpo.`, 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {store?.name || 'Loja'} · Histórico cronológico de alterações em custos, receitas, replicações e acessos
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Logs de Atividade
          </h1>
        </div>
        {user.role === 'admin_master' && logs.length > 0 && (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/70 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap self-start sm:self-auto"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Limpar logs desta loja
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por usuário, insumo, descrição..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <select
              aria-label="Filtrar por tipo de ação"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
            >
              <option value="">Todas as ações</option>
              {Object.entries(ACTION_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <select
              aria-label="Filtrar por módulo"
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
            >
              <option value="">Todos os módulos</option>
              {Object.entries(MODULE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <ScrollText className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            Exibindo <strong className="text-slate-800 dark:text-slate-200">{filtered.length}</strong> de{' '}
            {logs.length} eventos registrados
          </span>
          <span className="font-mono text-[11px]">{store?.code || ''}</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] font-medium text-slate-500">
                <th className="py-3 pl-5 pr-3 whitespace-nowrap">Data / Hora</th>
                <th className="py-3 px-3 whitespace-nowrap">Ação</th>
                <th className="py-3 px-3 whitespace-nowrap">Módulo</th>
                <th className="py-3 px-3 whitespace-nowrap">Usuário</th>
                <th className="py-3 pl-3 pr-5">Detalhes da Operação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {loading ? (
                [0, 1, 2, 3].map((idx) => (
                  <tr key={idx}>
                    <td colSpan={5} className="py-3.5 px-5">
                      <div className="h-4 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-500">
                    Nenhum registro de atividade encontrado para os filtros aplicados.
                  </td>
                </tr>
              ) : (
                filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 pl-5 pr-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString('pt-BR', {
                        day: '2-digit',
                        month: '2-digit',
                        year: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          log.action === 'DELETE'
                            ? 'text-red-700 dark:text-red-400'
                            : log.action === 'REPLICATE' || log.action === 'IMPORT'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {ACTION_LABELS[log.action] || log.action}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {MODULE_LABELS[log.table_name] || log.table_name}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {log.user_email}
                    </td>
                    <td className="py-2.5 pl-3 pr-5 text-slate-800 dark:text-slate-200 leading-relaxed">
                      {log.summary}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={confirmClear}
        title={`Limpar logs da loja "${store?.name || ''}"?`}
        description={`Os ${logs.length} registros de atividade desta unidade serão apagados permanentemente.`}
        confirmLabel="Limpar logs"
        danger
        loading={clearing}
        onConfirm={() => void handleClearLogs()}
        onCancel={() => setConfirmClear(false)}
      />
    </div>
  );
};
