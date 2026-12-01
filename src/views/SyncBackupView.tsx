import React, { useState, useEffect, useCallback } from 'react';
import {
  CloudUpload,
  CloudDownload,
  Database,
  FileSpreadsheet,
  HardDrive,
  RefreshCw,
  LogOut,
  CheckCircle2,
  Upload,
  RotateCcw,
} from 'lucide-react';
import {
  DEFAULT_SPREADSHEET_GID,
  DEFAULT_SPREADSHEET_ID,
  connectGoogleWorkspace,
  disconnectGoogleWorkspace,
  downloadDriveBackup,
  extractSpreadsheetInfo,
  fetchSheetValues,
  fetchSpreadsheetMetadata,
  getGoogleAccessToken,
  listDriveBackups,
  parseGridToDomain,
  subscribeWorkspaceToken,
  uploadBackupToDrive,
  type DriveBackupFile,
  type ParsedImportIngredient,
  type ParsedImportProduct,
  type SheetTabMeta,
} from '../lib/googleWorkspace';
import {
  importSpreadsheetRowsFs,
  recordBackupFs,
  resetStoreToOfficialSeedFs,
  restoreSnapshotFs,
} from '../lib/firestoreStore';
import { downloadTextFile, parseLocalSpreadsheetFile } from '../lib/exporters';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PWAInstallButton } from '../components/PWAInstallButton';
import type { AuthUser, StoreCollections } from '../types';

const DEFAULT_SHEET_URL = `https://docs.google.com/spreadsheets/d/${DEFAULT_SPREADSHEET_ID}/edit?gid=${DEFAULT_SPREADSHEET_GID}#gid=${DEFAULT_SPREADSHEET_GID}`;

interface SyncBackupViewProps {
  user: AuthUser;
  storeData: StoreCollections;
  onNotify: (msg: string, tone?: 'info' | 'warn' | 'error') => void;
}

export const SyncBackupView: React.FC<SyncBackupViewProps> = ({
  user,
  storeData,
  onNotify,
}) => {
  const store = storeData.store;
  const [googleToken, setGoogleToken] = useState<string | null>(getGoogleAccessToken());
  const [connectingGoogle, setConnectingGoogle] = useState(false);

  const [sheetUrl, setSheetUrl] = useState(DEFAULT_SHEET_URL);
  const [sheetMeta, setSheetMeta] = useState<{ title: string; tabs: SheetTabMeta[] } | null>(null);
  const [selectedTab, setSelectedTab] = useState('');
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [previewImport, setPreviewImport] = useState<{
    sourceLabel: string;
    ingredients: ParsedImportIngredient[];
    products: ParsedImportProduct[];
    detectedColumns: string[];
  } | null>(null);
  const [confirmImportOpen, setConfirmImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);

  const [driveBackups, setDriveBackups] = useState<DriveBackupFile[]>([]);
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [confirmUploadDrive, setConfirmUploadDrive] = useState(false);
  const [uploadingDrive, setUploadingDrive] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<DriveBackupFile | null>(null);
  const [localRestorePayload, setLocalRestorePayload] = useState<{
    filename: string;
    snapshot: Record<string, unknown>;
  } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [confirmSeedReset, setConfirmSeedReset] = useState(false);
  const [resettingSeed, setResettingSeed] = useState(false);

  useEffect(() => {
    return subscribeWorkspaceToken((tok) => setGoogleToken(tok));
  }, []);

  const refreshDriveList = useCallback(
    async (token: string) => {
      setLoadingDrive(true);
      try {
        const files = await listDriveBackups(token);
        setDriveBackups(files);
      } catch (err) {
        onNotify((err as Error).message, 'error');
      } finally {
        setLoadingDrive(false);
      }
    },
    [onNotify],
  );

  useEffect(() => {
    if (googleToken) {
      void refreshDriveList(googleToken);
    }
  }, [googleToken, refreshDriveList]);

  const buildStoreSnapshotPayload = () => {
    const safeSlug = (store?.code || store?.id || 'loja').replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `CustoBase_Backup_${safeSlug}_${new Date().toISOString().slice(0, 10)}.json`;
    const serialized = JSON.stringify(
      {
        version: 2,
        exportedAt: new Date().toISOString(),
        store: store
          ? { id: store.id, name: store.name, code: store.code, city: store.city, type: store.type }
          : null,
        categories: storeData.categories,
        ingredients: storeData.ingredients,
        recipes: storeData.recipes,
        products: storeData.products,
      },
      null,
      2,
    );
    return { filename, serialized };
  };

  const handleGoogleConnect = async () => {
    setConnectingGoogle(true);
    try {
      const res = await connectGoogleWorkspace();
      setGoogleToken(res.accessToken);
      onNotify(`Google Sheets e Drive autorizados em memória.`, 'info');
      void refreshDriveList(res.accessToken);
    } catch (err) {
      onNotify((err as Error).message || 'Falha ao conectar com o Google Workspace.', 'error');
    } finally {
      setConnectingGoogle(false);
    }
  };

  const handleGoogleDisconnect = () => {
    disconnectGoogleWorkspace();
    setGoogleToken(null);
    setSheetMeta(null);
    setDriveBackups([]);
    onNotify('Conexão do Google Workspace encerrada.', 'info');
  };

  const handleLoadSpreadsheetMeta = async () => {
    if (!googleToken) {
      onNotify('Conecte o Google Sheets & Drive no topo desta tela primeiro.', 'warn');
      return;
    }
    setLoadingSheet(true);
    try {
      const { spreadsheetId, gid } = extractSpreadsheetInfo(sheetUrl);
      const meta = await fetchSpreadsheetMetadata(spreadsheetId, googleToken);
      setSheetMeta(meta);
      const matched =
        meta.tabs.find((t) => t.sheetId === (gid ?? DEFAULT_SPREADSHEET_GID)) || meta.tabs[0];
      if (matched) {
        setSelectedTab(matched.title);
        const grid = await fetchSheetValues(spreadsheetId, matched.title, googleToken);
        const parsed = parseGridToDomain(grid);
        setPreviewImport({
          sourceLabel: `${meta.title} (${matched.title})`,
          ...parsed,
        });
        onNotify(
          `Aba "${matched.title}" lida: ${parsed.ingredients.length} ingredientes detectados.`,
          'info',
        );
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setLoadingSheet(false);
    }
  };

  const handleSwitchTab = async (tabTitle: string) => {
    if (!googleToken || !sheetMeta) return;
    setSelectedTab(tabTitle);
    setLoadingSheet(true);
    try {
      const { spreadsheetId } = extractSpreadsheetInfo(sheetUrl);
      const grid = await fetchSheetValues(spreadsheetId, tabTitle, googleToken);
      const parsed = parseGridToDomain(grid);
      setPreviewImport({
        sourceLabel: `${sheetMeta.title} (${tabTitle})`,
        ...parsed,
      });
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setLoadingSheet(false);
    }
  };

  const handleLocalFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { sheetName, rows } = await parseLocalSpreadsheetFile(file);
      const parsed = parseGridToDomain(rows);
      setPreviewImport({
        sourceLabel: `${file.name} (${sheetName})`,
        ...parsed,
      });
      onNotify(
        `Arquivo local lido: ${parsed.ingredients.length} ingredientes prontos para revisão.`,
        'info',
      );
    } catch (err) {
      onNotify(`Erro ao ler arquivo: ${(err as Error).message}`, 'error');
    }
    e.target.value = '';
  };

  const executeImport = async () => {
    if (!previewImport || !store) return;
    setImporting(true);
    try {
      const res = await importSpreadsheetRowsFs(
        store,
        user,
        storeData.categories,
        storeData.ingredients,
        storeData.products,
        {
          sourceLabel: previewImport.sourceLabel,
          ingredients: previewImport.ingredients,
          products: previewImport.products,
        },
      );
      setConfirmImportOpen(false);
      setPreviewImport(null);
      onNotify(
        `Importação em "${store.name}": ${res.importedIngredients} novos, ${res.updatedIngredients} atualizados e ${res.importedProducts} produtos.`,
        'info',
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleUploadDriveBackup = async () => {
    if (!googleToken || !store) return;
    setUploadingDrive(true);
    try {
      const { filename, serialized } = buildStoreSnapshotPayload();
      const uploaded = await uploadBackupToDrive(filename, serialized, googleToken);
      await recordBackupFs(store, user, {
        destination: 'google_drive',
        filename: uploaded.name,
        jsonContent: serialized,
        driveFileId: uploaded.id,
      });
      setConfirmUploadDrive(false);
      await refreshDriveList(googleToken);
      onNotify(`Backup "${uploaded.name}" salvo no Google Drive.`, 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setUploadingDrive(false);
    }
  };

  const handleDownloadJsonSnapshot = async () => {
    if (!store) return;
    try {
      const { filename, serialized } = buildStoreSnapshotPayload();
      downloadTextFile(filename, serialized, 'application/json');
      await recordBackupFs(store, user, {
        destination: 'json_snapshot',
        filename,
        jsonContent: serialized,
        driveFileId: null,
      });
      onNotify(`Snapshot "${filename}" exportado com sucesso.`, 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handlePickLocalJsonRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      setLocalRestorePayload({ filename: file.name, snapshot: parsed });
    } catch {
      onNotify('Arquivo JSON inválido para restauração.', 'error');
    }
    e.target.value = '';
  };

  const handleRestoreFromDrive = async () => {
    if (!googleToken || !restoreTarget || !store) return;
    setRestoring(true);
    try {
      const snapshot = await downloadDriveBackup(restoreTarget.id, googleToken);
      const res = await restoreSnapshotFs(store, user, storeData, snapshot);
      setRestoreTarget(null);
      onNotify(
        `Loja "${store.name}" restaurada: ${res.ingredients} insumos e ${res.products} produtos.`,
        'info',
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setRestoring(false);
    }
  };

  const handleRestoreFromLocalJson = async () => {
    if (!localRestorePayload || !store) return;
    setRestoring(true);
    try {
      const res = await restoreSnapshotFs(store, user, storeData, localRestorePayload.snapshot);
      setLocalRestorePayload(null);
      onNotify(
        `Restauração local em "${store.name}": ${res.ingredients} insumos e ${res.products} produtos.`,
        'info',
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setRestoring(false);
    }
  };

  const handleResetOfficialSeed = async () => {
    if (!store) return;
    setResettingSeed(true);
    try {
      await resetStoreToOfficialSeedFs(store, user, storeData);
      setConfirmSeedReset(false);
      onNotify(`Base da loja "${store.name}" restaurada para o catálogo oficial.`, 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setResettingSeed(false);
    }
  };

  const history = storeData.backupHistory;

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Loja ativa: <strong className="text-slate-700 dark:text-slate-300">{store?.name || '—'}</strong> · Importação Google Sheets, Backup Drive e Snapshots JSON
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Sheets &amp; Backup da Loja
          </h1>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <PWAInstallButton />
          {googleToken ? (
            <button
              type="button"
              onClick={handleGoogleDisconnect}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Desconectar Google
            </button>
          ) : (
            <GoogleSignInButton
              onClick={() => void handleGoogleConnect()}
              disabled={connectingGoogle}
              label={connectingGoogle ? 'Autorizando...' : 'Conectar Sheets & Drive'}
            />
          )}
        </div>
      </div>

      {/* Section 1: Google Sheets & Local Excel Importer */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Importar Planilha para {store?.name || 'esta loja'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Lê diretamente do Google Sheets ou de arquivos Excel/CSV locais e mescla cotações na loja selecionada.
            </p>
          </div>
          {googleToken && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
              <CheckCircle2 className="w-4 h-4" />
              Sheets &amp; Drive conectados
            </span>
          )}
        </div>

        <div className="flex flex-col md:flex-row gap-3">
          <input
            type="url"
            value={sheetUrl}
            onChange={(e) => setSheetUrl(e.target.value)}
            aria-label="URL da planilha Google Sheets"
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:border-emerald-600 focus:outline-none"
          />
          <button
            type="button"
            disabled={loadingSheet || !googleToken}
            onClick={() => void handleLoadSpreadsheetMeta()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {loadingSheet ? 'Lendo planilha...' : 'Ler Google Sheets'}
          </button>
          <label className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap">
            <HardDrive className="w-4 h-4" />
            Importar Excel/CSV
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => void handleLocalFileChange(e)}
              className="hidden"
            />
          </label>
        </div>

        {sheetMeta && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Planilha: {sheetMeta.title} · Abas:
            </span>
            {sheetMeta.tabs.map((tab) => (
              <button
                key={tab.sheetId}
                type="button"
                onClick={() => void handleSwitchTab(tab.title)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  selectedTab === tab.title
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tab.title}
              </button>
            ))}
          </div>
        )}

        {previewImport && (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Pré-visualização — {previewImport.sourceLabel}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {previewImport.ingredients.length} insumos · {previewImport.products.length} produtos detectados
                </p>
              </div>
              <button
                type="button"
                disabled={previewImport.ingredients.length === 0}
                onClick={() => setConfirmImportOpen(true)}
                className="rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
              >
                Importar para {store?.name}
              </button>
            </div>

            {previewImport.ingredients.length > 0 && (
              <div className="overflow-x-auto max-h-52">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500">
                      <th className="py-1.5 pr-3">Ingrediente</th>
                      <th className="py-1.5 px-3">Categoria</th>
                      <th className="py-1.5 px-3">Un.</th>
                      <th className="py-1.5 pl-3 text-right">Cotações detectadas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/60">
                    {previewImport.ingredients.slice(0, 8).map((ing, i) => (
                      <tr key={i}>
                        <td className="py-1.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                          {ing.name}
                        </td>
                        <td className="py-1.5 px-3 text-slate-600 dark:text-slate-300">
                          {ing.category}
                        </td>
                        <td className="py-1.5 px-3 font-mono text-slate-500">{ing.unit}</td>
                        <td className="py-1.5 pl-3 text-right font-mono text-slate-700 dark:text-slate-200">
                          {Object.entries(ing.prices)
                            .slice(-3)
                            .map(([ym, v]) => `${ym}: R$ ${v.toFixed(2)}`)
                            .join(' · ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Section 2: Google Drive + Local JSON Backups */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Backup no Google Drive
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Salve e restaure snapshots isolados da loja ativa diretamente no seu Drive.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {googleToken && (
                <button
                  type="button"
                  onClick={() => void refreshDriveList(googleToken)}
                  aria-label="Atualizar backups"
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingDrive ? 'animate-spin' : ''}`} />
                </button>
              )}
              <button
                type="button"
                disabled={!googleToken || !store}
                onClick={() => setConfirmUploadDrive(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
              >
                <CloudUpload className="w-4 h-4" />
                Enviar Backup
              </button>
            </div>
          </div>

          {!googleToken ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
              Clique em <strong>Conectar Sheets &amp; Drive</strong> no topo desta tela para listar e salvar backups no Google Drive.
            </p>
          ) : driveBackups.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
              Nenhum backup encontrado no Google Drive ainda.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {driveBackups.map((f) => (
                <div key={f.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {f.name}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {new Date(f.modifiedTime).toLocaleString('pt-BR')} ·{' '}
                      {f.size ? `${(Number(f.size) / 1024).toFixed(1)} KB` : 'JSON Snapshot'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRestoreTarget(f)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <CloudDownload className="w-3.5 h-3.5" />
                    Restaurar
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Snapshot Local (.json) &amp; Reset de Catálogo
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Baixe uma cópia portátil da loja ativa ou restaure um arquivo JSON salvo anteriormente.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={!store}
              onClick={() => void handleDownloadJsonSnapshot()}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-slate-100 px-3.5 py-2 text-xs font-medium text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              <Database className="w-4 h-4" />
              Baixar Snapshot (.json)
            </button>
            <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap">
              <Upload className="w-4 h-4" />
              Restaurar JSON Local
              <input
                type="file"
                accept=".json"
                onChange={(e) => void handlePickLocalJsonRestore(e)}
                className="hidden"
              />
            </label>
            {(user.role === 'admin_master' || user.role === 'admin') && (
              <button
                type="button"
                disabled={!store}
                onClick={() => setConfirmSeedReset(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/70 px-3.5 py-2 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restaurar Base Oficial (114)
              </button>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
              Histórico de Backups desta Loja ({history.length})
            </h3>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500">Nenhum backup gerado para esta loja ainda.</p>
            ) : (
              <div className="space-y-2 max-h-40 overflow-y-auto">
                {history.slice(0, 8).map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-slate-800/70 last:border-0"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate block">
                        {h.filename}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        {h.destination === 'google_drive' ? 'Google Drive' : 'JSON Local'} ·{' '}
                        {(h.size_bytes / 1024).toFixed(1)} KB · SHA-256: {h.checksum_sha256.slice(0, 10)}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 shrink-0 ml-2">
                      {h.created_at.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Confirmation Dialogs */}
      <ConfirmDialog
        open={confirmImportOpen}
        title={`Importar planilha para "${store?.name || ''}"?`}
        description="Novos ingredientes serão adicionados e os itens existentes terão suas cotações mensais mescladas nesta loja."
        details={[
          `Origem: ${previewImport?.sourceLabel || ''}`,
          `Insumos detectados: ${previewImport?.ingredients.length || 0}`,
          `Produtos detectados: ${previewImport?.products.length || 0}`,
        ]}
        confirmLabel="Confirmar importação"
        loading={importing}
        onConfirm={() => void executeImport()}
        onCancel={() => setConfirmImportOpen(false)}
      />

      <ConfirmDialog
        open={confirmUploadDrive}
        title="Salvar backup no Google Drive?"
        description={`Um arquivo JSON completo da loja "${store?.name || ''}" será enviado ao Google Drive.`}
        confirmLabel="Enviar ao Drive"
        loading={uploadingDrive}
        onConfirm={() => void handleUploadDriveBackup()}
        onCancel={() => setConfirmUploadDrive(false)}
      />

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        title={`Restaurar backup na loja "${store?.name || ''}"?`}
        description={`O arquivo "${restoreTarget?.name || ''}" substituirá categorias, insumos, receitas e produtos apenas na loja ativa.`}
        confirmLabel="Restaurar agora"
        danger
        loading={restoring}
        onConfirm={() => void handleRestoreFromDrive()}
        onCancel={() => setRestoreTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(localRestorePayload)}
        title={`Restaurar snapshot local em "${store?.name || ''}"?`}
        description={`O arquivo "${localRestorePayload?.filename || ''}" substituirá categorias, insumos, receitas e produtos desta loja.`}
        confirmLabel="Restaurar snapshot"
        danger
        loading={restoring}
        onConfirm={() => void handleRestoreFromLocalJson()}
        onCancel={() => setLocalRestorePayload(null)}
      />

      <ConfirmDialog
        open={confirmSeedReset}
        title={`Restaurar base oficial em "${store?.name || ''}"?`}
        description="Esta ação recria as 10 categorias, os 114 ingredientes oficiais, as 149 fichas técnicas unitárias (1 un) e os 206 produtos do cardápio em 12 abas nesta loja."
        confirmLabel="Restaurar base oficial"
        danger
        loading={resettingSeed}
        onConfirm={() => void handleResetOfficialSeed()}
        onCancel={() => setConfirmSeedReset(false)}
      />
    </div>
  );
};
