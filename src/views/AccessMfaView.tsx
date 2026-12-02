import React, { useState } from 'react';
import {
  UserPlus,
  ShieldCheck,
  KeyRound,
  Mail,
  Eye,
  EyeOff,
  Building2,
  X,
  RefreshCw,
  CheckCircle2,
  Lock,
} from 'lucide-react';
import {
  createUserAccountFs,
  getCurrentAuthProviders,
  linkOrUpdateOwnPasswordFs,
  sendUserPasswordResetFs,
  updateTargetUserPasswordFs,
  updateUserAccessFs,
} from '../lib/firestoreStore';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../lib/firebase';
import { ROLE_LABELS } from '../types';
import type { AuthUser, StoreDoc, UserRole } from '../types';

interface AccessMfaViewProps {
  user: AuthUser;
  users: AuthUser[];
  stores: StoreDoc[];
  onNotify: (msg: string, tone?: 'info' | 'warn' | 'error') => void;
}

const CONTINGENCY_MASTER_EMAIL = 'admin@admin.com';

function generateTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let out = 'Cb@';
  for (let i = 0; i < 7; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

interface OwnPasswordCardProps {
  user: AuthUser;
  onNotify: (msg: string, tone?: 'info' | 'warn' | 'error') => void;
}

const OwnPasswordCard: React.FC<OwnPasswordCardProps> = ({ user, onNotify }) => {
  const [providers, setProviders] = useState(() => getCurrentAuthProviders());
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      onNotify('A nova senha deve ter no mínimo 6 caracteres.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      onNotify('A confirmação da nova senha não confere.', 'error');
      return;
    }
    setSaving(true);
    try {
      const action = await linkOrUpdateOwnPasswordFs({
        currentPassword: providers.hasPassword ? currentPassword : undefined,
        newPassword,
      });
      const updatedProviders = getCurrentAuthProviders();
      setProviders({
        hasGoogle: updatedProviders.hasGoogle,
        hasPassword: updatedProviders.hasPassword || action === 'linked' || action === 'updated',
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onNotify(
        action === 'linked'
          ? `Senha vinculada com sucesso! Agora você também pode entrar usando ${user.email} e sua senha.`
          : 'Sua senha de acesso foi atualizada com sucesso.',
        'info',
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lock className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Minha Senha de Acesso (Login por E-mail)
          </h2>
        </div>
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          {providers.hasPassword
            ? providers.hasGoogle
              ? 'E-mail/Senha e Google vinculados'
              : 'E-mail/Senha ativo'
            : 'Entrou apenas via Google · Sem senha definida'}
        </span>
      </div>

      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
        {providers.hasPassword ? (
          <>
            Sua conta (<span className="font-mono text-slate-800 dark:text-slate-200">{user.email}</span>) já possui senha cadastrada para entrar na tela inicial. Preencha abaixo se desejar alterá-la.
          </>
        ) : (
          <>
            Como você entrou utilizando a conta Google (<span className="font-mono text-slate-800 dark:text-slate-200">{user.email}</span>), ainda não há uma senha própria configurada. Defina uma senha abaixo para passar a entrar com e-mail e senha sem depender do botão Google.
          </>
        )}
      </p>

      <form onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 md:grid-cols-3 gap-3.5 items-end">
        {providers.hasPassword && (
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Senha Atual
            </label>
            <div className="relative">
              <input
                type={showCurrent ? 'text' : 'password'}
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Sua senha atual"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 pr-9 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((s) => !s)}
                aria-label="Mostrar senha atual"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                {showCurrent ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            {providers.hasPassword ? 'Nova Senha' : 'Definir Senha para Login'}
          </label>
          <div className="relative">
            <input
              type={showNew ? 'text' : 'password'}
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Mínimo 6 caracteres"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 pr-9 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={() => setShowNew((s) => !s)}
              aria-label="Mostrar nova senha"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              {showNew ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
            Confirmar Nova Senha
          </label>
          <input
            type={showNew ? 'text' : 'password'}
            required
            minLength={6}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repita a nova senha"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
          />
        </div>

        <div className={providers.hasPassword ? 'md:col-span-3 flex justify-end' : 'flex justify-end md:justify-start'}>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5" />
            {saving
              ? 'Salvando...'
              : providers.hasPassword
                ? 'Atualizar Minha Senha'
                : 'Definir Senha de Acesso'}
          </button>
        </div>
      </form>
    </section>
  );
};

export const AccessMfaView: React.FC<AccessMfaViewProps> = ({
  user,
  users,
  stores,
  onNotify,
}) => {
  const isMaster = user.role === 'admin_master';
  const contingencyUser = users.find(
    (u) => u.email.toLowerCase() === CONTINGENCY_MASTER_EMAIL,
  );

  // Contingency Master activation form (Master only, when admin@admin.com does not exist yet)
  const [contingencyName, setContingencyName] = useState('Administrador Segurança');
  const [contingencyPass, setContingencyPass] = useState('');
  const [contingencyConfirm, setContingencyConfirm] = useState('');
  const [showContingencyPass, setShowContingencyPass] = useState(false);
  const [creatingContingency, setCreatingContingency] = useState(false);

  // Create new account form (Master only)
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [role, setRole] = useState<UserRole>('franqueado');
  const [assignedStoreIds, setAssignedStoreIds] = useState<string[]>(
    stores[0] ? [stores[0].id] : [],
  );
  const [creating, setCreating] = useState(false);

  // Edit user modal
  const [editUser, setEditUser] = useState<AuthUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('franqueado');
  const [editActive, setEditActive] = useState(true);
  const [editStores, setEditStores] = useState<string[]>([]);
  const [savingEdit, setSavingEdit] = useState(false);

  // Manage target user password modal
  const [passwordModalUser, setPasswordModalUser] = useState<AuthUser | null>(null);
  const [targetCurrentPassword, setTargetCurrentPassword] = useState('');
  const [targetNewPassword, setTargetNewPassword] = useState('');
  const [targetConfirmPassword, setTargetConfirmPassword] = useState('');
  const [showTargetCurrentPass, setShowTargetCurrentPass] = useState(false);
  const [showTargetNewPass, setShowTargetNewPass] = useState(false);
  const [updatingTargetPass, setUpdatingTargetPass] = useState(false);

  const [sendingResetFor, setSendingResetFor] = useState<string | null>(null);

  const toggleCreateStore = (storeId: string) => {
    setAssignedStoreIds((prev) =>
      prev.includes(storeId) ? prev.filter((id) => id !== storeId) : [...prev, storeId],
    );
  };

  const toggleEditStore = (storeId: string) => {
    setEditStores((prev) =>
      prev.includes(storeId) ? prev.filter((id) => id !== storeId) : [...prev, storeId],
    );
  };

  const handleCreateContingencyMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (contingencyPass.length < 6) {
      onNotify('A senha de segurança deve ter no mínimo 6 caracteres.', 'error');
      return;
    }
    if (contingencyPass !== contingencyConfirm) {
      onNotify('A confirmação da senha de segurança não confere.', 'error');
      return;
    }
    setCreatingContingency(true);
    try {
      const created = await createUserAccountFs(user, users, stores, {
        name: contingencyName.trim() || 'Administrador Segurança',
        email: CONTINGENCY_MASTER_EMAIL,
        password: contingencyPass,
        role: 'admin_master',
        assignedStoreIds: stores.map((s) => s.id),
      });
      setContingencyPass('');
      setContingencyConfirm('');
      onNotify(
        `Acesso de segurança Master (${created.email}) ativado com acesso total às ${stores.length} loja(s).`,
        'info',
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setCreatingContingency(false);
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const created = await createUserAccountFs(user, users, stores, {
        name,
        email,
        password,
        role,
        assignedStoreIds,
      });
      setName('');
      setEmail('');
      setPassword('');
      setRole('franqueado');
      onNotify(
        `Acesso criado para ${created.name} (${created.email}) como ${ROLE_LABELS[created.role]}. Você permanece conectado como Master.`,
        'info',
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (u: AuthUser) => {
    setEditUser(u);
    setEditName(u.name);
    setEditRole(u.role);
    setEditActive(u.active);
    setEditStores(u.assignedStoreIds);
  };

  const openPasswordModal = (u: AuthUser) => {
    setPasswordModalUser(u);
    setTargetCurrentPassword('');
    setTargetNewPassword('');
    setTargetConfirmPassword('');
    setShowTargetCurrentPass(false);
    setShowTargetNewPass(false);
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    setSavingEdit(true);
    try {
      await updateUserAccessFs(user, editUser, users, stores, {
        name: editName,
        role: editRole,
        active: editActive,
        assignedStoreIds: editStores,
      });
      setEditUser(null);
      onNotify(`Permissões de ${editName.trim() || editUser.name} atualizadas.`, 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleUpdateTargetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordModalUser) return;
    if (!targetCurrentPassword) {
      onNotify('Informe a senha atual do usuário.', 'error');
      return;
    }
    if (targetNewPassword.length < 6) {
      onNotify('A nova senha deve ter no mínimo 6 caracteres.', 'error');
      return;
    }
    if (targetNewPassword !== targetConfirmPassword) {
      onNotify('A confirmação da nova senha não confere.', 'error');
      return;
    }

    setUpdatingTargetPass(true);
    try {
      await updateTargetUserPasswordFs(user, passwordModalUser, stores, {
        currentPassword: targetCurrentPassword,
        newPassword: targetNewPassword,
      });
      const targetLabel = `${passwordModalUser.name} (${passwordModalUser.email})`;
      setPasswordModalUser(null);
      setTargetCurrentPassword('');
      setTargetNewPassword('');
      setTargetConfirmPassword('');
      onNotify(
        `Senha de acesso de ${targetLabel} alterada com sucesso. Você permanece conectado como Master.`,
        'info',
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setUpdatingTargetPass(false);
    }
  };

  const handleSendReset = async (targetEmail: string) => {
    setSendingResetFor(targetEmail);
    try {
      await sendUserPasswordResetFs(targetEmail);
      onNotify(`E-mail de redefinição de senha enviado para ${targetEmail}.`, 'info');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSendingResetFor(null);
    }
  };

  // Non-Master view: clean personal profile & permissions overview
  if (!isMaster) {
    return (
      <div className="space-y-6">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Sua conta e permissões na plataforma CustoBase
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Meu Acesso &amp; Perfil
          </h1>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Credenciais da Sessão
              </h2>
            </div>
            <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-slate-500">Nome</dt>
                <dd className="font-medium text-slate-900 dark:text-slate-100">{user.name}</dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-slate-500">E-mail</dt>
                <dd className="font-mono text-slate-800 dark:text-slate-200">{user.email}</dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-slate-500">Nível de Acesso</dt>
                <dd className="font-semibold text-emerald-700 dark:text-emerald-400">
                  {ROLE_LABELS[user.role]}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-slate-500">Método de Login</dt>
                <dd className="text-slate-700 dark:text-slate-300">
                  {user.authMethod === 'google' ? 'Conta Google' : 'E-mail e Senha'}
                </dd>
              </div>
            </dl>
            {user.authMethod === 'password' && (
              <div className="pt-2">
                <button
                  type="button"
                  disabled={sendingResetFor === user.email}
                  onClick={() => void handleSendReset(user.email)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {sendingResetFor === user.email ? 'Enviando...' : 'Redefinir minha senha por e-mail'}
                </button>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Building2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Lojas Liberadas ({stores.length})
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {user.role === 'admin'
                ? 'Como Administrador, você pode operar todas as lojas da rede. A criação de novas lojas e novos usuários é controlada pelo Administrador Master.'
                : 'Como Franqueado, você opera exclusivamente as lojas vinculadas ao seu acesso com base isolada.'}
            </p>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {stores.map((s) => (
                <div key={s.id} className="py-2 flex items-center justify-between">
                  <span className="font-medium text-slate-800 dark:text-slate-200">{s.name}</span>
                  <span className="font-mono text-[11px] text-slate-400">{s.code}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <OwnPasswordCard user={user} onNotify={onNotify} />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Exclusivo Administrador Master · Provisionamento de logins por E-mail e Senha e controle por perfil e loja
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Acessos e Equipe (3 Níveis)
        </h1>
      </div>

      {/* RBAC Levels Quick Legend */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            Administrador Master
          </p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Controle total de todas as lojas, cria/exclui unidades, replica dados em lote e cria/gerencia todos os acessos.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">Administrador</p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Opera todas as lojas (planilha de custos, receitas/CMV, gráficos, insights e backups). Não cria lojas nem gerencia usuários.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">Franqueado</p>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Acesso isolado apenas às lojas vinculadas ao seu cadastro. Pode editar custos, receitas, gráficos e backups da própria loja.
          </p>
        </div>
      </div>

      {/* Personal Password Linking / Update */}
      <OwnPasswordCard user={user} onNotify={onNotify} />

      {/* Guided Security Contingency Master Account (admin@admin.com) */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Acesso de Segurança Master ({CONTINGENCY_MASTER_EMAIL})
            </h2>
          </div>
          {contingencyUser && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {contingencyUser.active ? 'Ativo em Usuários Cadastrados' : 'Cadastrado (Desativado)'}
            </span>
          )}
        </div>

        {contingencyUser ? (
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            O login de contingência{' '}
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
              {CONTINGENCY_MASTER_EMAIL}
            </span>{' '}
            já está provisionado com papel{' '}
            <strong className="text-slate-800 dark:text-slate-200">
              {ROLE_LABELS[contingencyUser.role]}
            </strong>
            . Caso precise redefinir permissões ou status, utilize a tabela abaixo.
          </p>
        ) : (
          <>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Provisiona o acesso de segurança{' '}
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                {CONTINGENCY_MASTER_EMAIL}
              </span>{' '}
              como <strong>Administrador Master</strong> com acesso imediato a todas as{' '}
              <strong>{stores.length}</strong> loja(s). Informe a senha desejada diretamente abaixo; nenhuma senha é armazenada no código-fonte.
            </p>

            <form
              onSubmit={(e) => void handleCreateContingencyMaster(e)}
              className="grid grid-cols-1 md:grid-cols-4 gap-3.5 items-end"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  E-mail de Contingência
                </label>
                <input
                  type="email"
                  readOnly
                  value={CONTINGENCY_MASTER_EMAIL}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3 py-2 text-xs font-mono text-slate-600 dark:text-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Identificação
                </label>
                <input
                  type="text"
                  required
                  value={contingencyName}
                  onChange={(e) => setContingencyName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Senha de Segurança
                </label>
                <div className="relative">
                  <input
                    type={showContingencyPass ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={contingencyPass}
                    onChange={(e) => setContingencyPass(e.target.value)}
                    placeholder="Digite a senha Master"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 pr-9 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowContingencyPass((s) => !s)}
                    aria-label="Mostrar senha de segurança"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    {showContingencyPass ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Confirmar Senha
                </label>
                <input
                  type={showContingencyPass ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={contingencyConfirm}
                  onChange={(e) => setContingencyConfirm(e.target.value)}
                  placeholder="Repita a senha"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="md:col-span-4 flex justify-end">
                <button
                  type="submit"
                  disabled={creatingContingency}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-semibold text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {creatingContingency
                    ? 'Ativando acesso...'
                    : `Ativar Acesso Master (${CONTINGENCY_MASTER_EMAIL})`}
                </button>
              </div>
            </form>
          </>
        )}
      </section>

      {/* Section 1: Create New Account Form */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Criar Novo Acesso (E-mail e Senha)
            </h2>
          </div>
          <span className="text-[11px] text-slate-500">
            Requer provedor E-mail/senha ativado no Firebase Authentication
          </span>
        </div>

        <form onSubmit={(e) => void handleCreateAccount(e)} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nome Completo
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Carlos Mendes"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                E-mail de Login
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="carlos@franquia.com.br"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Senha Inicial
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setPassword(generateTempPassword());
                    setShowPass(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  <RefreshCw className="w-3 h-3" />
                  Gerar
                </button>
              </div>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 pr-9 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((s) => !s)}
                  aria-label="Mostrar senha"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nível da Conta
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="franqueado">Franqueado (lojas vinculadas)</option>
                <option value="admin">Administrador (todas as lojas)</option>
                <option value="admin_master">Administrador Master (total)</option>
              </select>
            </div>
          </div>

          {role === 'franqueado' && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
              <p className="text-xs font-medium text-slate-800 dark:text-slate-200 mb-2">
                Lojas autorizadas para este Franqueado:
              </p>
              <div className="flex flex-wrap gap-2">
                {stores.map((s) => {
                  const checked = assignedStoreIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                          : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCreateStore(s.id)}
                        className="rounded border-slate-300 text-emerald-700"
                      />
                      <span>{s.name}</span>
                      <span className="font-mono text-[10px] text-slate-400">{s.code}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              {creating ? 'Criando acesso...' : 'Criar Conta de Acesso'}
            </button>
          </div>
        </form>
      </section>

      {/* Section 2: Registered Users Table */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Usuários Cadastrados ({users.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] font-medium text-slate-500">
                <th className="py-3 pl-6 pr-3">Usuário</th>
                <th className="py-3 px-3">Nível</th>
                <th className="py-3 px-3">Login</th>
                <th className="py-3 px-3">Lojas Liberadas</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 pl-3 pr-6 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {users.map((u) => {
                const isRootMaster =
                  u.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
                const storeNames =
                  u.role === 'franqueado'
                    ? stores
                        .filter((s) => u.assignedStoreIds.includes(s.id))
                        .map((s) => s.name)
                        .join(', ') || 'Nenhuma loja vinculada'
                    : `Todas as lojas (${stores.length})`;

                return (
                  <tr key={u.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="py-3 pl-6 pr-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{u.name}</div>
                      <div className="font-mono text-[11px] text-slate-500">{u.email}</div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          u.role === 'admin_master'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {ROLE_LABELS[u.role]}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {u.authMethod === 'google' ? 'Google' : 'E-mail e senha'}
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-300 max-w-[220px] truncate">
                      {storeNames}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          u.active
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {u.active ? 'Ativo' : 'Desativado'}
                      </span>
                    </td>
                    <td className="py-3 pl-3 pr-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openPasswordModal(u)}
                          title="Alterar senha ou enviar link de redefinição"
                          className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <KeyRound className="w-3 h-3" />
                          Alterar senha
                        </button>
                        {!isRootMaster ? (
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="rounded-md bg-slate-900 dark:bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-white dark:text-slate-900 hover:opacity-90"
                          >
                            Editar acesso
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">Master Principal</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Edit User Modal */}
      {editUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Editar Acesso — {editUser.name}
                </h2>
                <p className="text-xs font-mono text-slate-500">{editUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditUser(null)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveUserEdit(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nome do Usuário
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nível de Acesso
                </label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="franqueado">Franqueado (lojas selecionadas)</option>
                  <option value="admin">Administrador (todas as lojas)</option>
                  <option value="admin_master">Administrador Master (total)</option>
                </select>
              </div>

              {editRole === 'franqueado' && (
                <div>
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Lojas vinculadas:
                  </p>
                  <div className="space-y-1.5 max-h-44 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                    {stores.map((s) => (
                      <label
                        key={s.id}
                        className="flex items-center justify-between gap-2 px-2 py-1.5 rounded text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={editStores.includes(s.id)}
                            onChange={() => toggleEditStore(s.id)}
                            className="rounded border-slate-300 text-emerald-700"
                          />
                          <span className="text-slate-800 dark:text-slate-200">{s.name}</span>
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">{s.code}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editActive}
                  onChange={(e) => setEditActive(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700"
                />
                Conta ativa (desmarque para bloquear login imediatamente)
              </label>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 px-3 py-2.5 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600 dark:text-slate-400">
                  Precisa trocar a senha de login?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const target = editUser;
                    setEditUser(null);
                    openPasswordModal(target);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Alterar / redefinir senha
                </button>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditUser(null)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {savingEdit ? 'Salvando...' : 'Salvar Permissões'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage User Password Modal */}
      {passwordModalUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Alterar Senha — {passwordModalUser.name}
                </h2>
                <p className="text-xs font-mono text-slate-500 mt-0.5">
                  {passwordModalUser.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPasswordModalUser(null)}
                className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleUpdateTargetPassword(e)} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Senha Atual do Usuário
                </label>
                <div className="relative">
                  <input
                    type={showTargetCurrentPass ? 'text' : 'password'}
                    required
                    value={targetCurrentPassword}
                    onChange={(e) => setTargetCurrentPassword(e.target.value)}
                    placeholder="Informe a senha atual da conta"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 pr-9 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowTargetCurrentPass((s) => !s)}
                    aria-label="Mostrar senha atual"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    {showTargetCurrentPass ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Nova Senha
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const generated = generateTempPassword();
                      setTargetNewPassword(generated);
                      setTargetConfirmPassword(generated);
                      setShowTargetNewPass(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Gerar senha
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showTargetNewPass ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={targetNewPassword}
                    onChange={(e) => setTargetNewPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-3 pr-9 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowTargetNewPass((s) => !s)}
                    aria-label="Mostrar nova senha"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    {showTargetNewPass ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Confirmar Nova Senha
                </label>
                <input
                  type={showTargetNewPass ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={targetConfirmPassword}
                  onChange={(e) => setTargetConfirmPassword(e.target.value)}
                  placeholder="Repita a nova senha"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPasswordModalUser(null)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={updatingTargetPass}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  {updatingTargetPass ? 'Alterando...' : 'Alterar Senha Agora'}
                </button>
              </div>
            </form>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Não sabe a senha atual?
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Por segurança do Firebase Authentication, a troca direta pelo navegador exige a senha atual da conta. Caso o usuário tenha esquecido, envie o link oficial de redefinição para o e-mail dele:
              </p>
              <button
                type="button"
                disabled={sendingResetFor === passwordModalUser.email}
                onClick={() => void handleSendReset(passwordModalUser.email)}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <Mail className="w-3.5 h-3.5" />
                {sendingResetFor === passwordModalUser.email
                  ? 'Enviando e-mail...'
                  : `Enviar link de redefinição para ${passwordModalUser.email}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
