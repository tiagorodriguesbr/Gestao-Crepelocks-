import React, { useState } from 'react';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { Mail, Lock, Eye, EyeOff, ArrowRight, KeyRound } from 'lucide-react';
import { signInWithGoogle } from '../lib/googleWorkspace';
import { applyAuthPersistence, auth, BOOTSTRAPPED_ADMIN_EMAIL } from '../lib/firebase';

interface LoginScreenProps {
  onCancel?: () => void;
  blockedMessage?: string | null;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onCancel, blockedMessage }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(false);
  const [setupMasterMode, setSetupMasterMode] = useState(false);
  const [offerMasterSetup, setOfferMasterSetup] = useState(false);
  const [error, setError] = useState<string | null>(blockedMessage || null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [loadingEmail, setLoadingEmail] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);

  const masterEmailLower = BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setOfferMasterSetup(false);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setError('Preencha seu e-mail e senha para entrar.');
      return;
    }

    if (setupMasterMode) {
      if (cleanEmail !== masterEmailLower) {
        setError(
          `A ativação inicial direta é exclusiva para o Master (${BOOTSTRAPPED_ADMIN_EMAIL}). Outros usuários são criados pelo painel Master.`,
        );
        return;
      }
      if (password.length < 6) {
        setError('A senha Master deve ter pelo menos 6 caracteres.');
        return;
      }
      if (password !== confirmPassword) {
        setError('As senhas digitadas não coincidem.');
        return;
      }

      setLoadingEmail(true);
      try {
        await applyAuthPersistence(rememberDevice);
        await createUserWithEmailAndPassword(auth, cleanEmail, password);
      } catch (err) {
        const code = (err as { code?: string }).code || '';
        if (code === 'auth/email-already-in-use') {
          setSetupMasterMode(false);
          setConfirmPassword('');
          setError('A conta Master já existe. Faça login normalmente ou clique em "Esqueci minha senha".');
        } else if (code === 'auth/operation-not-allowed') {
          setError(
            'Ative o provedor E-mail/senha no Firebase Console (Authentication → Sign-in method → E-mail/senha) para criar o acesso Master.',
          );
        } else if (code === 'auth/weak-password') {
          setError('Escolha uma senha mais forte (mínimo 6 caracteres).');
        } else {
          setError((err as Error).message || 'Não foi possível criar o acesso Master.');
        }
      } finally {
        setLoadingEmail(false);
      }
      return;
    }

    setLoadingEmail(true);
    try {
      await applyAuthPersistence(rememberDevice);
      await signInWithEmailAndPassword(auth, cleanEmail, password);
    } catch (err) {
      const code = (err as { code?: string }).code || '';
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        if (cleanEmail === masterEmailLower) {
          setOfferMasterSetup(true);
          setError(
            `Não foi possível entrar com ${BOOTSTRAPPED_ADMIN_EMAIL}. Se você ainda não criou a senha Master neste projeto Firebase, clique no botão abaixo para criar agora.`,
          );
        } else {
          setError('E-mail ou senha inválidos. Verifique suas credenciais ou solicite acesso ao Administrador Master.');
        }
      } else if (code === 'auth/operation-not-allowed') {
        setError(
          'Login por E-mail/senha ainda não ativado no Firebase Console (Authentication → Sign-in method → E-mail/senha).',
        );
      } else if (code === 'auth/too-many-requests') {
        setError('Muitas tentativas seguidas. Aguarde alguns instantes ou redefina sua senha.');
      } else if (code === 'auth/user-disabled') {
        setError('Esta conta foi desativada pelo Administrador.');
      } else {
        setError((err as Error).message || 'Não foi possível entrar com e-mail e senha.');
      }
    } finally {
      setLoadingEmail(false);
    }
  };

  const handlePasswordReset = async () => {
    setError(null);
    setInfoMsg(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Digite seu e-mail acima antes de solicitar a redefinição de senha.');
      return;
    }
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      setInfoMsg(`Enviamos um link de redefinição de senha para ${cleanEmail}.`);
    } catch (err) {
      const code = (err as { code?: string }).code || '';
      if (code === 'auth/user-not-found') {
        setError('Nenhuma conta encontrada com este e-mail.');
      } else {
        setError((err as Error).message || 'Não foi possível enviar o e-mail de redefinição.');
      }
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setInfoMsg(null);
    setLoadingGoogle(true);
    try {
      await applyAuthPersistence(rememberDevice);
      await signInWithGoogle(false);
    } catch (err) {
      const msg = (err as Error).message || 'Falha ao autenticar com o Google.';
      if (msg.includes('popup-closed-by-user')) {
        setError('A janela de login do Google foi fechada antes da conclusão.');
      } else if (msg.includes('unauthorized-domain')) {
        setError(
          'Domínio ainda não autorizado no Firebase Authentication. Adicione este domínio em Authentication > Settings > Authorized domains.',
        );
      } else {
        setError(msg);
      }
    } finally {
      setLoadingGoogle(false);
    }
  };

  const activateMasterSetupMode = () => {
    setEmail(BOOTSTRAPPED_ADMIN_EMAIL);
    setConfirmPassword('');
    setError(null);
    setInfoMsg(null);
    setOfferMasterSetup(false);
    setSetupMasterMode(true);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8">
        <div className="mb-6 text-center">
          <img
            src="/assets/aistudio/LOGO__3feb9f85.png"
            alt="Crepelocks"
            className="w-20 h-20 mx-auto rounded-full object-contain"
          />
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {setupMasterMode ? 'Ativar Acesso Master' : 'Crepelocks Gestão da Rede'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            {setupMasterMode
              ? `Defina a senha inicial da conta principal (${BOOTSTRAPPED_ADMIN_EMAIL}).`
              : 'Informe seu e-mail e senha de acesso para entrar no painel da sua loja.'}
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 leading-relaxed space-y-2">
            <p>{error}</p>
            {offerMasterSetup && (
              <button
                type="button"
                onClick={activateMasterSetupMode}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white px-2.5 py-1.5 text-xs font-semibold transition-colors"
              >
                <KeyRound className="w-3.5 h-3.5" />
                Criar senha Master agora
              </button>
            )}
          </div>
        )}

        {infoMsg && (
          <div className="mb-4 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed">
            {infoMsg}
          </div>
        )}

        <form onSubmit={(e) => void handleEmailLogin(e)} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              E-mail
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                readOnly={setupMasterMode}
                placeholder="nome@empresa.com.br"
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700/30 focus:border-emerald-700 read-only:bg-slate-100 dark:read-only:bg-slate-900"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {setupMasterMode ? 'Nova senha Master' : 'Senha'}
              </label>
              {!setupMasterMode && (
                <button
                  type="button"
                  onClick={() => void handlePasswordReset()}
                  className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  Esqueci minha senha
                </button>
              )}
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete={setupMasterMode ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={setupMasterMode ? 'Mínimo 6 caracteres' : 'Sua senha de acesso'}
                className="w-full pl-9 pr-10 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700/30 focus:border-emerald-700"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label="Alternar visibilidade da senha"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {setupMasterMode && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Confirmar senha Master
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repita a senha Master"
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700/30 focus:border-emerald-700"
                />
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 pt-0.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={rememberDevice}
              onChange={(e) => setRememberDevice(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700 text-emerald-700 focus:ring-emerald-700"
            />
            <span>Manter conectado neste dispositivo</span>
          </label>

          <button
            type="submit"
            disabled={loadingEmail || loadingGoogle}
            className="w-full py-2.5 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
          >
            {loadingEmail
              ? setupMasterMode
                ? 'Criando acesso Master...'
                : 'Validando credenciais...'
              : setupMasterMode
                ? 'Criar e Entrar como Master'
                : 'Entrar com E-mail e Senha'}
          </button>

          {setupMasterMode && (
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => {
                  setSetupMasterMode(false);
                  setConfirmPassword('');
                  setError(null);
                }}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                Voltar para o login normal
              </button>
            </div>
          )}
        </form>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">ou</span>
          <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
        </div>

        <button
          type="button"
          onClick={() => void handleGoogleLogin()}
          disabled={loadingGoogle || loadingEmail}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors disabled:opacity-50 whitespace-nowrap"
        >
          <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
          {loadingGoogle ? 'Conectando ao Google...' : 'Entrar com conta Google vinculada'}
        </button>

        {onCancel && (
          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 text-center">
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            >
              Retornar à sessão atual
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
