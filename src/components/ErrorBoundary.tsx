import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { FIREBASE_CONFIG } from '../lib/firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
  isPermissionError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      isQuotaError: false,
      isPermissionError: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let raw = error?.message || 'Erro inesperado na aplicação.';
    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed.error) {
        raw = `${parsed.error}${parsed.path ? ` (${parsed.operationType || 'op'} em ${parsed.path})` : ''}`;
      }
    } catch {
      // plain string error
    }
    const lower = raw.toLowerCase();
    return {
      hasError: true,
      message: raw,
      isQuotaError: lower.includes('quota exceeded') || lower.includes('resource-exhausted'),
      isPermissionError: lower.includes('permission') || lower.includes('insufficient'),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 space-y-5">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div>
                <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {this.state.isQuotaError
                    ? 'Limite de Cota do Cloud Firestore Atingido'
                    : this.state.isPermissionError
                      ? 'Permissão de Acesso no Firestore'
                      : 'Algo deu errado no CustoBase'}
                </h1>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {this.state.isQuotaError
                    ? 'O projeto Firebase atingiu a cota gratuita diária do Firestore. Aguarde a renovação da cota ou ajuste o plano de faturamento no Console do Firebase.'
                    : this.state.isPermissionError
                      ? 'Sua conta ainda não possui permissão liberada para esta operação no banco de dados. Solicite ao Administrador a liberação do seu acesso.'
                      : 'Ocorreu uma falha ao sincronizar os dados com o Cloud Firestore.'}
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs font-mono text-slate-600 dark:text-slate-400 break-words">
              {this.state.message}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              {this.state.isQuotaError && (
                <a
                  href={`https://console.firebase.google.com/project/${FIREBASE_CONFIG.projectId}/firestore`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  Abrir Console do Firebase ({FIREBASE_CONFIG.projectId})
                </a>
              )}
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 ml-auto"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Recarregar aplicação
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
