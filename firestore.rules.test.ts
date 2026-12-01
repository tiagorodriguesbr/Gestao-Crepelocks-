/**
 * Payload-First Security TDD Spec for CustoBase Multi-Store Firestore Rules.
 * Verifies all 12 Dirty Dozen adversarial vectors return PERMISSION_DENIED.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  actor: { uid: string; email: string; email_verified: boolean; sign_in_provider: 'google.com' | 'password'; role: string };
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unverified Email Spoofing against Bootstrapped Master',
    actor: { uid: 'spoof_uid', email: 'tiago.rodrigues2933@gmail.com', email_verified: false, sign_in_provider: 'password', role: 'none' },
    operation: 'create',
    path: '/stores/spoof_store',
    payload: { id: 'spoof_store', name: 'Spoof', code: 'SPF', city: 'SP', type: 'filial', active: true, seeded: false, ownerId: 'spoof_uid', memberIds: ['spoof_uid'] },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Franchisee Cross-Store Ingredient Read',
    actor: { uid: 'franq_a', email: 'loja.a@crepelocks.com', email_verified: false, sign_in_provider: 'password', role: 'franqueado' },
    operation: 'get',
    path: '/stores/store_b/ingredients/ing_001',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Admin Attempting Master-Only Store Creation',
    actor: { uid: 'admin_1', email: 'admin@crepelocks.com', email_verified: false, sign_in_provider: 'password', role: 'admin' },
    operation: 'create',
    path: '/stores/store_unauthorized',
    payload: { id: 'store_unauthorized', name: 'Nova', code: 'NV', city: 'RJ', type: 'franquia', active: true, seeded: false, ownerId: 'admin_1', memberIds: ['admin_1'] },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Franchisee Role Self-Escalation',
    actor: { uid: 'franq_a', email: 'loja.a@crepelocks.com', email_verified: false, sign_in_provider: 'password', role: 'franqueado' },
    operation: 'update',
    path: '/users/franq_a',
    payload: { role: 'admin_master' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow Field Injection on Product Update',
    actor: { uid: 'franq_a', email: 'loja.a@crepelocks.com', email_verified: false, sign_in_provider: 'password', role: 'franqueado' },
    operation: 'update',
    path: '/stores/store_a/products/prd_01',
    payload: { sellingPrice: 39.9, isVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Document ID Poisoning (>128 chars / invalid chars)',
    actor: { uid: 'master_1', email: 'tiago.rodrigues2933@gmail.com', email_verified: true, sign_in_provider: 'google.com', role: 'admin_master' },
    operation: 'create',
    path: '/stores/matriz/ingredients/bad$id$poison',
    payload: { id: 'bad$id$poison' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Client Timestamp Forgery on Category Create',
    actor: { uid: 'franq_a', email: 'loja.a@crepelocks.com', email_verified: false, sign_in_provider: 'password', role: 'franqueado' },
    operation: 'create',
    path: '/stores/store_a/categories/cat_99',
    payload: { id: 'cat_99', storeId: 'store_a', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Audit Log Immutability Breach Attempt',
    actor: { uid: 'master_1', email: 'tiago.rodrigues2933@gmail.com', email_verified: true, sign_in_provider: 'google.com', role: 'admin_master' },
    operation: 'update',
    path: '/stores/matriz/auditLogs/log_1',
    payload: { summary: 'Altered log' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Audit Log Email Spoofing',
    actor: { uid: 'franq_a', email: 'loja.a@crepelocks.com', email_verified: false, sign_in_provider: 'password', role: 'franqueado' },
    operation: 'create',
    path: '/stores/store_a/auditLogs/log_spoof',
    payload: { id: 'log_spoof', storeId: 'store_a', userId: 'franq_a', userEmail: 'tiago.rodrigues2933@gmail.com' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Negative Selling Price Injection',
    actor: { uid: 'franq_a', email: 'loja.a@crepelocks.com', email_verified: false, sign_in_provider: 'password', role: 'franqueado' },
    operation: 'update',
    path: '/stores/store_a/products/prd_01',
    payload: { sellingPrice: -15.5 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'PII Leak Reading Another User Profile',
    actor: { uid: 'franq_a', email: 'loja.a@crepelocks.com', email_verified: false, sign_in_provider: 'password', role: 'franqueado' },
    operation: 'get',
    path: '/users/franq_b',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Orphan Subcollection Write Without Parent Store',
    actor: { uid: 'admin_1', email: 'admin@crepelocks.com', email_verified: false, sign_in_provider: 'password', role: 'admin' },
    operation: 'create',
    path: '/stores/ghost_store/ingredients/ing_orphan',
    payload: { id: 'ing_orphan', storeId: 'ghost_store', name: 'Orphan' },
    expected: 'PERMISSION_DENIED',
  },
];
