import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
  where,
  writeBatch,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  getProvisioningAuth,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  CATEGORY_SEEDS,
  MONTHS_12,
  RAW_OFFICIAL_CATALOG,
  buildHistoricalSeries,
} from './seedData';
import {
  OFFICIAL_MENU_PRODUCTS,
  inferLegacyProductCategory,
} from './menuCatalog';
import {
  OFFICIAL_TECHNICAL_SHEETS,
  type OfficialTechnicalSheetSeed,
} from './technicalSheetsCatalog';
import { sha256HexBrowser, timestampToIso } from './api';
import {
  REVENUE_ENTRY_SEEDS,
  REVENUE_STORE_SEEDS,
} from './revenueSeedData';
import {
  makeRevenueEntryId,
  makeYearMonthKey,
  type ParsedRevenueImportRow,
} from './revenueAnalytics';
import type {
  AuditLogRow,
  AuthMethod,
  AuthUser,
  BackupHistoryRow,
  CategoryRow,
  FsIngredientDoc,
  FsProductDoc,
  FsRecipeDoc,
  FsRecipeItem,
  FsRevenueEntryDoc,
  FsRevenueStoreDoc,
  RevenueStoreClassification,
  RevenueStoreStatus,
  StoreCollections,
  StoreDoc,
  StoreType,
  UserRole,
} from '../types';
import type { ParsedImportIngredient, ParsedImportProduct } from './googleWorkspace';

interface BatchOp {
  type: 'set' | 'update' | 'delete';
  path: string;
  id: string;
  data?: Record<string, unknown>;
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function sanitizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 80);
  return cleaned.length > 0 ? cleaned : makeDocId(fallbackPrefix);
}

function capMonthMap(map: Record<string, number>, maxKeys = 36): Record<string, number> {
  const entries = Object.entries(map)
    .filter(([k, v]) => /^\d{4}-\d{2}$/.test(k) && typeof v === 'number' && Number.isFinite(v) && v > 0)
    .sort(([a], [b]) => a.localeCompare(b));
  const sliced = entries.length > maxKeys ? entries.slice(entries.length - maxKeys) : entries;
  const out: Record<string, number> = {};
  for (const [k, v] of sliced) {
    out[k] = Number(v);
  }
  return out;
}

function getSessionEmail(fallback: string): string {
  return (auth.currentUser?.email || fallback || '').trim();
}

function ensureMemberIds(store: StoreDoc, currentUid?: string): string[] {
  const set = new Set<string>([store.ownerId, ...(store.memberIds || [])]);
  if (currentUid) set.add(currentUid);
  return Array.from(set).filter(Boolean).slice(0, 50);
}

function normalizeRole(raw: unknown, isBootstrapped: boolean): UserRole {
  if (isBootstrapped) return 'admin_master';
  if (raw === 'admin_master' || raw === 'admin' || raw === 'franqueado') return raw;
  return 'franqueado';
}

async function commitChunkedOps(ops: BatchOp[], opType: OperationType, labelPath: string): Promise<void> {
  const CHUNK_SIZE = 380;
  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const slice = ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of slice) {
        const ref = doc(db, op.path, op.id);
        if (op.type === 'set' && op.data) {
          batch.set(ref, op.data);
        } else if (op.type === 'update' && op.data) {
          batch.update(ref, op.data);
        } else if (op.type === 'delete') {
          batch.delete(ref);
        }
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, opType, labelPath);
  }
}

interface IngredientLookupEntry {
  id: string;
  name: string;
  unit: string;
  baseCost: number | null;
}

function resolveSheetItems(
  sheet: OfficialTechnicalSheetSeed,
  ingLookup: Map<string, IngredientLookupEntry>,
): FsRecipeItem[] {
  return sheet.items.map((it) => {
    const found = it.linkedIngredientKey
      ? ingLookup.get(
          `${it.linkedIngredientKey[0].toLowerCase()}::${it.linkedIngredientKey[1].toLowerCase()}`,
        ) || ingLookup.get(it.linkedIngredientKey[1].toLowerCase())
      : undefined;

    return {
      ingredientId: found?.id || '',
      ingredientName: it.ingredientName,
      unit: it.unit,
      quantity: it.quantity,
      lossFactorPct: 0,
      unitCostRef: it.unitCostRef,
      refBasePrice: found?.baseCost && found.baseCost > 0 ? found.baseCost : null,
    };
  });
}

function sanitizeRecipeItems(items: FsRecipeItem[]): FsRecipeItem[] {
  return items
    .filter((it) => (it.ingredientName || '').trim().length > 0)
    .slice(0, 30)
    .map((it) => {
      const clean: FsRecipeItem = {
        ingredientId: (it.ingredientId || '').trim().slice(0, 80),
        ingredientName: it.ingredientName.trim().slice(0, 120),
        unit: (it.unit || 'g').trim().slice(0, 16),
        quantity: Math.max(0, Number.isFinite(Number(it.quantity)) ? Number(it.quantity) : 0),
        lossFactorPct: Math.min(95, Math.max(0, Number.isFinite(Number(it.lossFactorPct)) ? Number(it.lossFactorPct) : 0)),
      };
      if (it.unitCostRef !== undefined && it.unitCostRef !== null && Number.isFinite(Number(it.unitCostRef)) && Number(it.unitCostRef) >= 0) {
        clean.unitCostRef = Number(Number(it.unitCostRef).toFixed(6));
      } else {
        clean.unitCostRef = null;
      }
      if (it.refBasePrice !== undefined && it.refBasePrice !== null && Number.isFinite(Number(it.refBasePrice)) && Number(it.refBasePrice) > 0) {
        clean.refBasePrice = Number(Number(it.refBasePrice).toFixed(4));
      } else {
        clean.refBasePrice = null;
      }
      return clean;
    });
}

function buildOfficialSeedOps(storeId: string, ownerId: string, memberIds: string[]): BatchOp[] {
  const ops: BatchOp[] = [];
  const catMap = new Map<string, { id: string; sortOrder: number; threshold: number }>();

  for (const c of CATEGORY_SEEDS) {
    catMap.set(c.name, { id: c.id, sortOrder: c.sortOrder, threshold: c.alertThresholdPct });
    ops.push({
      type: 'set',
      path: `stores/${storeId}/categories`,
      id: c.id,
      data: {
        id: c.id,
        storeId,
        name: c.name,
        description: c.description,
        alertThresholdPct: c.alertThresholdPct,
        sortOrder: c.sortOrder,
        ownerId,
        memberIds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  const ingLookup = new Map<string, IngredientLookupEntry>();

  RAW_OFFICIAL_CATALOG.forEach(([catName, ingName, baseCost, unit, annualDrift, lastJump], idx) => {
    const catInfo = catMap.get(catName) || { id: 'cat_01', sortOrder: 1, threshold: 5 };
    const ingId = `ing_${String(idx + 1).padStart(3, '0')}`;
    const sku = `INS-${String(idx + 1).padStart(3, '0')}`;
    const validBase = baseCost !== null && baseCost > 0 ? baseCost : null;
    const prices = validBase !== null ? buildHistoricalSeries(validBase, annualDrift, lastJump, idx) : {};

    const entry: IngredientLookupEntry = { id: ingId, name: ingName, unit, baseCost: validBase };
    ingLookup.set(`${catName.toLowerCase()}::${ingName.toLowerCase()}`, entry);
    ingLookup.set(ingName.toLowerCase(), entry);

    ops.push({
      type: 'set',
      path: `stores/${storeId}/ingredients`,
      id: ingId,
      data: {
        id: ingId,
        storeId,
        sku,
        name: ingName,
        categoryId: catInfo.id,
        categoryName: catName,
        categorySortOrder: catInfo.sortOrder,
        unit,
        supplier: 'Planilha Oficial',
        packageSize: 1,
        baseCost: validBase,
        alertThresholdPct: catInfo.threshold,
        prices,
        active: true,
        sortOrder: idx + 1,
        ownerId,
        memberIds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  });

  // 149 Official Technical Sheets (1 unit)
  for (const sheet of OFFICIAL_TECHNICAL_SHEETS) {
    ops.push({
      type: 'set',
      path: `stores/${storeId}/recipes`,
      id: sheet.id,
      data: {
        id: sheet.id,
        storeId,
        name: sheet.name,
        category: sheet.category,
        subcategory: sheet.subcategory,
        sortOrder: sheet.sortOrder,
        yieldPortions: sheet.yieldPortions,
        prepMinutes: sheet.prepMinutes,
        laborOverhead: sheet.laborOverhead,
        notes: 'Ficha técnica unitária (1 unidade) — base oficial sincronizada com custos',
        items: resolveSheetItems(sheet, ingLookup),
        ownerId,
        memberIds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  for (const p of OFFICIAL_MENU_PRODUCTS) {
    const monthlyPrices: Record<string, number> = {};
    if (p.starterSellingPrice > 0) {
      MONTHS_12.forEach((ym, mIdx) => {
        const factor = mIdx < 6 ? 0.94 : mIdx < 10 ? 0.97 : 1;
        monthlyPrices[ym] = Number((p.starterSellingPrice * factor).toFixed(2));
      });
    }

    ops.push({
      type: 'set',
      path: `stores/${storeId}/products`,
      id: p.id,
      data: {
        id: p.id,
        storeId,
        sku: p.sku,
        name: p.name,
        category: p.category,
        subcategory: p.subcategory,
        sortOrder: p.sortOrder,
        recipeId: p.recipeId,
        sellingPrice: p.starterSellingPrice,
        packagingCost: p.packagingCost,
        targetMarginPct: p.targetMarginPct,
        monthlyVolume: p.monthlyVolume,
        monthlyPrices,
        monthlyManualCosts: {},
        ownerId,
        memberIds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  return ops;
}

// ============================================================================
// 1. BOOTSTRAP, LEGACY MIGRATION & USER PROFILE
// ============================================================================

export async function ensureUserAndBootstrapStores(firebaseUser: User): Promise<{
  profile: AuthUser | null;
  justSeeded: boolean;
  migratedFromLegacy: boolean;
}> {
  const uid = firebaseUser.uid;
  const email = (firebaseUser.email || '').trim().toLowerCase();
  const displayName = (firebaseUser.displayName || email.split('@')[0] || 'Usuário').slice(0, 120);
  const tokenResult = await firebaseUser.getIdTokenResult().catch(() => null);
  const isPasswordProvider =
    firebaseUser.providerData.some((p) => p.providerId === 'password') ||
    tokenResult?.signInProvider === 'password';
  const isGoogleProvider =
    firebaseUser.providerData.some((p) => p.providerId === 'google.com') ||
    tokenResult?.signInProvider === 'google.com';
  const isBootstrapped =
    email === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() &&
    (firebaseUser.emailVerified === true || isPasswordProvider);
  const detectedAuthMethod: AuthMethod = isGoogleProvider ? 'google' : 'password';

  const userRef = doc(db, 'users', uid);

  try {
    const userSnap = await getDoc(userRef);

    // Non-bootstrapped user who has NOT been provisioned by a Master yet
    if (!userSnap.exists() && !isBootstrapped) {
      return { profile: null, justSeeded: false, migratedFromLegacy: false };
    }

    let profile: AuthUser;

    if (isBootstrapped) {
      if (!userSnap.exists()) {
        await setDoc(userRef, {
          uid,
          name: displayName,
          email: getSessionEmail(email),
          role: 'admin_master',
          active: true,
          authMethod: detectedAuthMethod,
          assignedStoreIds: ['matriz'],
          workspaceOwnerId: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        profile = {
          uid,
          name: displayName,
          email: getSessionEmail(email),
          role: 'admin_master',
          active: true,
          authMethod: detectedAuthMethod,
          assignedStoreIds: ['matriz'],
          workspaceOwnerId: uid,
          photoURL: firebaseUser.photoURL,
          createdAt: new Date().toISOString(),
        };
      } else {
        const d = userSnap.data();
        const existingStores = Array.isArray(d.assignedStoreIds) && d.assignedStoreIds.length > 0
          ? (d.assignedStoreIds as string[])
          : ['matriz'];
        // Upgrade legacy admin doc to admin_master + authMethod + assignedStoreIds
        if (d.role !== 'admin_master' || !d.authMethod || !Array.isArray(d.assignedStoreIds)) {
          await updateDoc(userRef, {
            role: 'admin_master',
            authMethod: (d.authMethod as AuthMethod) || detectedAuthMethod,
            assignedStoreIds: existingStores,
            workspaceOwnerId: uid,
            updatedAt: serverTimestamp(),
          });
        }
        profile = {
          uid,
          name: String(d.name || displayName),
          email: String(d.email || getSessionEmail(email)),
          role: 'admin_master',
          active: d.active !== false,
          authMethod: (d.authMethod as AuthMethod) || detectedAuthMethod,
          assignedStoreIds: existingStores,
          workspaceOwnerId: String(d.workspaceOwnerId || uid),
          photoURL: firebaseUser.photoURL,
          createdAt: timestampToIso(d.createdAt),
        };
      }

      // Ensure master & admin role markers exist
      const masterMarkerRef = doc(db, 'masters', uid);
      const masterMarkerSnap = await getDoc(masterMarkerRef);
      if (!masterMarkerSnap.exists()) {
        await setDoc(masterMarkerRef, {
          uid,
          email: getSessionEmail(email),
          grantedBy: uid,
          createdAt: serverTimestamp(),
        });
      }
      const adminMarkerRef = doc(db, 'admins', uid);
      const adminMarkerSnap = await getDoc(adminMarkerRef);
      if (!adminMarkerSnap.exists()) {
        await setDoc(adminMarkerRef, {
          uid,
          email: getSessionEmail(email),
          grantedBy: uid,
          createdAt: serverTimestamp(),
        });
      }

      // Check if Loja Matriz exists; if not, create + migrate legacy or seed official 114
      const matrizRef = doc(db, 'stores', 'matriz');
      const matrizSnap = await getDoc(matrizRef);
      let justSeeded = false;
      let migratedFromLegacy = false;

      if (matrizSnap.exists() && matrizSnap.data()?.seeded) {
        const existingMembers = (matrizSnap.data()?.memberIds as string[]) || [];
        if (!existingMembers.includes(uid)) {
          await updateDoc(matrizRef, {
            memberIds: Array.from(new Set<string>([uid, ...existingMembers])).slice(0, 50),
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (!matrizSnap.exists() || !matrizSnap.data()?.seeded) {
        const memberIds = matrizSnap.exists()
          ? Array.from(new Set<string>([uid, ...((matrizSnap.data()?.memberIds as string[]) || [])]))
          : [uid];

        if (!matrizSnap.exists()) {
          await setDoc(matrizRef, {
            id: 'matriz',
            name: 'Loja Matriz',
            code: 'MTZ-01',
            city: 'Unidade Principal',
            type: 'matriz',
            active: true,
            seeded: false,
            ownerId: uid,
            memberIds,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        // Try one-time migration from legacy top-level collections owned by this Master
        let legacyOps: BatchOp[] = [];
        try {
          const [legCats, legIngs, legRecs, legProds] = await Promise.all([
            getDocs(query(collection(db, 'categories'), where('ownerId', '==', uid))),
            getDocs(query(collection(db, 'ingredients'), where('ownerId', '==', uid))),
            getDocs(query(collection(db, 'recipes'), where('ownerId', '==', uid))),
            getDocs(query(collection(db, 'products'), where('ownerId', '==', uid))),
          ]);

          if (legIngs.size > 0 && legCats.size > 0) {
            for (const snap of legCats.docs) {
              const d = snap.data();
              const id = sanitizeId(String(d.id || snap.id), 'cat');
              legacyOps.push({
                type: 'set',
                path: 'stores/matriz/categories',
                id,
                data: {
                  id,
                  storeId: 'matriz',
                  name: String(d.name || 'Categoria').slice(0, 100),
                  description: String(d.description || '').slice(0, 300),
                  alertThresholdPct: Math.max(0.1, Math.min(500, Number(d.alertThresholdPct || 5))),
                  sortOrder: Math.max(0, Number(d.sortOrder || 0)),
                  ownerId: uid,
                  memberIds,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                },
              });
            }

            for (const snap of legIngs.docs) {
              const d = snap.data();
              const id = sanitizeId(String(d.id || snap.id), 'ing');
              const baseCostNum =
                d.baseCost !== null && d.baseCost !== undefined && Number(d.baseCost) > 0
                  ? Number(d.baseCost)
                  : null;
              legacyOps.push({
                type: 'set',
                path: 'stores/matriz/ingredients',
                id,
                data: {
                  id,
                  storeId: 'matriz',
                  sku: String(d.sku || id).slice(0, 40),
                  name: String(d.name || 'Insumo').slice(0, 140),
                  categoryId: sanitizeId(String(d.categoryId || 'cat_01'), 'cat'),
                  categoryName: String(d.categoryName || 'Proteínas').slice(0, 100),
                  categorySortOrder: Math.max(0, Number(d.categorySortOrder || 0)),
                  unit: String(d.unit || 'kg').slice(0, 20),
                  supplier: String(d.supplier || 'Planilha Oficial').slice(0, 140),
                  packageSize: Math.max(0.01, Number(d.packageSize || 1)),
                  baseCost: baseCostNum,
                  alertThresholdPct: Math.max(0.1, Math.min(500, Number(d.alertThresholdPct || 5))),
                  prices: capMonthMap((d.prices as Record<string, number>) || {}),
                  active: d.active !== false,
                  sortOrder: Math.max(0, Number(d.sortOrder || 0)),
                  ownerId: uid,
                  memberIds,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                },
              });
            }

            let legRecOrder = 1;
            for (const snap of legRecs.docs) {
              const d = snap.data();
              const id = sanitizeId(String(d.id || snap.id), 'rec');
              legacyOps.push({
                type: 'set',
                path: 'stores/matriz/recipes',
                id,
                data: {
                  id,
                  storeId: 'matriz',
                  name: String(d.name || 'Receita').slice(0, 160),
                  category: String(d.category || 'Geral').slice(0, 80),
                  subcategory: String(d.subcategory || '').slice(0, 80),
                  sortOrder: Math.max(0, Number(d.sortOrder || legRecOrder++)),
                  yieldPortions: Math.max(1, Number(d.yieldPortions || 1)),
                  prepMinutes: Math.max(0, Number(d.prepMinutes || 0)),
                  laborOverhead: Math.max(0, Number(d.laborOverhead || 0)),
                  notes: String(d.notes || '').slice(0, 500),
                  items: Array.isArray(d.items) ? d.items.slice(0, 30) : [],
                  ownerId: uid,
                  memberIds,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                },
              });
            }

            let prodOrder = 1;
            for (const snap of legProds.docs) {
              const d = snap.data();
              const id = sanitizeId(String(d.id || snap.id), 'prd');
              const prodName = String(d.name || 'Produto').slice(0, 160);
              const sp = Math.max(0, Number(d.sellingPrice || 0));
              const monthlyPrices: Record<string, number> = {};
              if (sp > 0) {
                MONTHS_12.forEach((ym) => {
                  monthlyPrices[ym] = sp;
                });
              }
              legacyOps.push({
                type: 'set',
                path: 'stores/matriz/products',
                id,
                data: {
                  id,
                  storeId: 'matriz',
                  sku: String(d.sku || id).slice(0, 40),
                  name: prodName,
                  category: String(d.category || inferLegacyProductCategory(prodName)).slice(0, 80),
                  subcategory: String(d.subcategory || '').slice(0, 80),
                  sortOrder: Math.max(0, Number(d.sortOrder || prodOrder++)),
                  recipeId: d.recipeId ? sanitizeId(String(d.recipeId), 'rec') : null,
                  sellingPrice: sp,
                  packagingCost: Math.max(0, Number(d.packagingCost || 0)),
                  targetMarginPct: Math.min(99, Math.max(1, Number(d.targetMarginPct || 55))),
                  monthlyVolume: Math.max(0, Number(d.monthlyVolume || 0)),
                  monthlyPrices,
                  monthlyManualCosts: {},
                  ownerId: uid,
                  memberIds,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                },
              });
            }
          }
        } catch {
          legacyOps = [];
        }

        if (legacyOps.length > 0) {
          await commitChunkedOps(legacyOps, OperationType.WRITE, 'stores/matriz');
          migratedFromLegacy = true;
        } else {
          const seedOps = buildOfficialSeedOps('matriz', uid, memberIds);
          await commitChunkedOps(seedOps, OperationType.WRITE, 'stores/matriz');
        }

        await updateDoc(matrizRef, {
          seeded: true,
          updatedAt: serverTimestamp(),
        });

        const logId = makeDocId('log');
        await setDoc(doc(db, 'stores/matriz/auditLogs', logId), {
          id: logId,
          storeId: 'matriz',
          storeName: 'Loja Matriz',
          tableName: 'stores',
          recordId: 'matriz',
          action: 'SEED',
          userId: uid,
          userEmail: getSessionEmail(email),
          summary: migratedFromLegacy
            ? 'Loja Matriz criada automaticamente com migração dos dados anteriores.'
            : `Loja Matriz inicializada com 10 categorias, 114 ingredientes oficiais, ${OFFICIAL_TECHNICAL_SHEETS.length} fichas técnicas unitárias e ${OFFICIAL_MENU_PRODUCTS.length} produtos do cardápio.`,
          ownerId: uid,
          memberIds,
          createdAt: serverTimestamp(),
        });
        justSeeded = true;
      }

      return { profile, justSeeded, migratedFromLegacy };
    }

    // Existing provisioned user (Email/Password or promoted Google account)
    const d = userSnap.data()!;
    profile = {
      uid: String(d.uid || uid),
      name: String(d.name || displayName),
      email: String(d.email || getSessionEmail(email)),
      role: normalizeRole(d.role, false),
      active: d.active !== false,
      authMethod: (d.authMethod as AuthMethod) || 'password',
      assignedStoreIds: Array.isArray(d.assignedStoreIds) ? (d.assignedStoreIds as string[]) : [],
      workspaceOwnerId: String(d.workspaceOwnerId || ''),
      photoURL: firebaseUser.photoURL,
      createdAt: timestampToIso(d.createdAt),
    };

    return { profile, justSeeded: false, migratedFromLegacy: false };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'users/bootstrap');
  }
}

// ============================================================================
// 2. REAL-TIME SUBSCRIPTIONS (NETWORK META + ACTIVE STORE)
// ============================================================================

export function subscribeNetworkMeta(
  currentUser: AuthUser,
  onData: (payload: { stores: StoreDoc[]; users: AuthUser[] }) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  let stores: StoreDoc[] = [];
  let users: AuthUser[] = [];
  const unsubs: Unsubscribe[] = [];

  const emit = () => onData({ stores, users });

  const isBootMaster =
    currentUser.email.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

  const qStores = isBootMaster
    ? collection(db, 'stores')
    : query(collection(db, 'stores'), where('memberIds', 'array-contains', currentUser.uid));

  unsubs.push(
    onSnapshot(
      qStores,
      (snap) => {
        stores = snap.docs
          .map((d) => {
            const x = d.data();
            return {
              id: String(x.id || d.id),
              name: String(x.name || 'Loja'),
              code: String(x.code || d.id.toUpperCase()),
              city: String(x.city || ''),
              type: (x.type as StoreType) || 'filial',
              active: x.active !== false,
              seeded: Boolean(x.seeded),
              ownerId: String(x.ownerId || ''),
              memberIds: Array.isArray(x.memberIds) ? (x.memberIds as string[]) : [],
              createdAt: timestampToIso(x.createdAt),
              updatedAt: timestampToIso(x.updatedAt),
            };
          })
          .sort((a, b) => {
            if (a.type === 'matriz' && b.type !== 'matriz') return -1;
            if (b.type === 'matriz' && a.type !== 'matriz') return 1;
            return a.name.localeCompare(b.name, 'pt-BR');
          });
        emit();
      },
      (err) => onError(err),
    ),
  );

  const qUsers =
    currentUser.role === 'admin_master'
      ? collection(db, 'users')
      : query(collection(db, 'users'), where('uid', '==', currentUser.uid));

  unsubs.push(
    onSnapshot(
      qUsers,
      (snap) => {
        users = snap.docs
          .map((d) => {
            const x = d.data();
            const isBoot =
              String(x.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
            return {
              uid: String(x.uid || d.id),
              name: String(x.name || 'Usuário'),
              email: String(x.email || ''),
              role: normalizeRole(x.role, isBoot),
              active: x.active !== false,
              authMethod: (x.authMethod as AuthMethod) || 'password',
              assignedStoreIds: Array.isArray(x.assignedStoreIds)
                ? (x.assignedStoreIds as string[])
                : [],
              workspaceOwnerId: String(x.workspaceOwnerId || ''),
              createdAt: timestampToIso(x.createdAt),
            };
          })
          .sort((a, b) => {
            const order: Record<UserRole, number> = { admin_master: 0, admin: 1, franqueado: 2 };
            if (order[a.role] !== order[b.role]) return order[a.role] - order[b.role];
            return a.name.localeCompare(b.name, 'pt-BR');
          });
        emit();
      },
      (err) => onError(err),
    ),
  );

  return () => {
    for (const u of unsubs) u();
  };
}

export function subscribeStoreData(
  store: StoreDoc,
  currentUser: AuthUser,
  onData: (data: StoreCollections) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const state: StoreCollections = {
    store,
    categories: [],
    ingredients: [],
    pricingCostOverrides: {},
    recipes: [],
    products: [],
    auditLogs: [],
    backupHistory: [],
    coreReady: false,
  };

  const hydrated = {
    categories: false,
    ingredients: false,
    pricingCostOverrides: false,
    recipes: false,
    products: false,
  };

  const emit = () => {
    state.coreReady =
      hydrated.categories &&
      hydrated.ingredients &&
      hydrated.pricingCostOverrides &&
      hydrated.recipes &&
      hydrated.products;
    onData({ ...state, store });
  };
  const unsubs: Unsubscribe[] = [];
  const isBootMaster =
    currentUser.email.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
  const memberFilter = where('memberIds', 'array-contains', currentUser.uid);
  const subQuery = (sub: string) =>
    isBootMaster
      ? collection(db, `stores/${store.id}/${sub}`)
      : query(collection(db, `stores/${store.id}/${sub}`), memberFilter);
  const base = `stores/${store.id}`;

  unsubs.push(
    onSnapshot(
      subQuery('categories'),
      (snap) => {
        state.categories = snap.docs
          .map((d) => {
            const x = d.data();
            return {
              id: String(x.id || d.id),
              storeId: String(x.storeId || store.id),
              name: String(x.name || ''),
              description: String(x.description || ''),
              alert_threshold_pct: Number(x.alertThresholdPct || 5),
              sort_order: Number(x.sortOrder || 0),
              ownerId: String(x.ownerId || ''),
              memberIds: (x.memberIds as string[]) || [],
            };
          })
          .sort((a, b) => a.sort_order - b.sort_order);
        hydrated.categories = true;
        emit();
      },
      (err) => onError(err),
    ),
  );

  unsubs.push(
    onSnapshot(
      subQuery('ingredients'),
      (snap) => {
        state.ingredients = snap.docs
          .map((d) => {
            const x = d.data();
            return {
              id: String(x.id || d.id),
              storeId: String(x.storeId || store.id),
              sku: String(x.sku || ''),
              name: String(x.name || ''),
              categoryId: String(x.categoryId || ''),
              categoryName: String(x.categoryName || ''),
              categorySortOrder: Number(x.categorySortOrder || 0),
              unit: String(x.unit || 'kg'),
              supplier: String(x.supplier || ''),
              packageSize: Number(x.packageSize || 1),
              baseCost: x.baseCost !== null && x.baseCost !== undefined ? Number(x.baseCost) : null,
              alertThresholdPct: Number(x.alertThresholdPct || 5),
              prices: (x.prices as Record<string, number>) || {},
              active: x.active !== false,
              sortOrder: Number(x.sortOrder || 0),
              ownerId: String(x.ownerId || ''),
              memberIds: (x.memberIds as string[]) || [],
              createdAt: timestampToIso(x.createdAt),
              updatedAt: timestampToIso(x.updatedAt),
            };
          })
          .sort((a, b) =>
            a.categorySortOrder !== b.categorySortOrder
              ? a.categorySortOrder - b.categorySortOrder
              : a.sortOrder - b.sortOrder,
          );
        hydrated.ingredients = true;
        emit();
      },
      (err) => onError(err),
    ),
  );

  unsubs.push(
    onSnapshot(
      subQuery('recipes'),
      (snap) => {
        state.recipes = snap.docs
          .map((d) => {
            const x = d.data();
            const recName = String(x.name || '');
            return {
              id: String(x.id || d.id),
              storeId: String(x.storeId || store.id),
              name: recName,
              category: String(x.category || inferLegacyProductCategory(recName)),
              subcategory: String(x.subcategory || ''),
              sortOrder: Number(x.sortOrder || 0),
              yieldPortions: Number(x.yieldPortions || 1),
              prepMinutes: Number(x.prepMinutes || 0),
              laborOverhead: Number(x.laborOverhead || 0),
              notes: String(x.notes || ''),
              items: Array.isArray(x.items) ? (x.items as FsRecipeItem[]) : [],
              ownerId: String(x.ownerId || ''),
              memberIds: (x.memberIds as string[]) || [],
            };
          })
          .sort((a, b) => {
            if (a.sortOrder > 0 && b.sortOrder > 0 && a.sortOrder !== b.sortOrder) {
              return a.sortOrder - b.sortOrder;
            }
            return a.name.localeCompare(b.name, 'pt-BR');
          });
        hydrated.recipes = true;
        emit();
      },
      (err) => onError(err),
    ),
  );

  unsubs.push(
    onSnapshot(
      subQuery('products'),
      (snap) => {
        state.products = snap.docs
          .map((d) => {
            const x = d.data();
            const prodName = String(x.name || '');
            return {
              id: String(x.id || d.id),
              storeId: String(x.storeId || store.id),
              sku: String(x.sku || ''),
              name: prodName,
              category: String(x.category || inferLegacyProductCategory(prodName)),
              subcategory: String(x.subcategory || ''),
              sortOrder: Number(x.sortOrder || 0),
              recipeId: x.recipeId ? String(x.recipeId) : null,
              sellingPrice: Number(x.sellingPrice || 0),
              packagingCost: Number(x.packagingCost || 0),
              targetMarginPct: Number(x.targetMarginPct || 55),
              monthlyVolume: Number(x.monthlyVolume || 0),
              monthlyPrices: (x.monthlyPrices as Record<string, number>) || {},
              monthlyManualCosts: (x.monthlyManualCosts as Record<string, number>) || {},
              ownerId: String(x.ownerId || ''),
              memberIds: (x.memberIds as string[]) || [],
            };
          })
          .sort((a, b) => {
            if (a.sortOrder > 0 && b.sortOrder > 0 && a.sortOrder !== b.sortOrder) {
              return a.sortOrder - b.sortOrder;
            }
            return a.name.localeCompare(b.name, 'pt-BR');
          });
        hydrated.products = true;
        emit();
      },
      (err) => onError(err),
    ),
  );

  unsubs.push(
    onSnapshot(
      subQuery('pricingCostOverrides'),
      (snap) => {
        const overrides: Record<string, number> = {};
        for (const overrideDoc of snap.docs) {
          const unitPrice = overrideDoc.data().unitPrice;
          if (typeof unitPrice !== 'number' || !Number.isFinite(unitPrice) || unitPrice <= 0) {
            onError(new Error(`Custo de precificação inválido no documento ${overrideDoc.id}.`));
            return;
          }
          overrides[overrideDoc.id] = unitPrice;
        }
        state.pricingCostOverrides = overrides;
        hydrated.pricingCostOverrides = true;
        emit();
      },
      (err) => onError(err),
    ),
  );

  unsubs.push(
    onSnapshot(
      subQuery('auditLogs'),
      (snap) => {
        state.auditLogs = snap.docs
          .map((d) => {
            const x = d.data();
            return {
              id: String(x.id || d.id),
              store_id: String(x.storeId || store.id),
              store_name: String(x.storeName || store.name),
              table_name: String(x.tableName || ''),
              record_id: x.recordId ? String(x.recordId) : null,
              action: String(x.action || 'UPDATE'),
              user_id: String(x.userId || ''),
              user_email: String(x.userEmail || ''),
              summary: String(x.summary || ''),
              created_at: timestampToIso(x.createdAt),
            };
          })
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, 250);
        emit();
      },
      (err) => onError(err),
    ),
  );

  unsubs.push(
    onSnapshot(
      subQuery('backupHistory'),
      (snap) => {
        state.backupHistory = snap.docs
          .map((d) => {
            const x = d.data();
            return {
              id: String(x.id || d.id),
              store_id: String(x.storeId || store.id),
              destination: (x.destination as 'google_drive' | 'json_snapshot') || 'json_snapshot',
              filename: String(x.filename || ''),
              size_bytes: Number(x.sizeBytes || 0),
              drive_file_id: x.driveFileId ? String(x.driveFileId) : null,
              checksum_sha256: String(x.checksumSha256 || ''),
              created_by: String(x.createdByEmail || ''),
              created_at: timestampToIso(x.createdAt),
            };
          })
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, 40);
        emit();
      },
      (err) => onError(err),
    ),
  );

  return () => {
    for (const u of unsubs) u();
  };
}

// ============================================================================
// 3. ACTIVITY LOGGING HELPER
// ============================================================================

export async function writeStoreAuditLog(
  store: StoreDoc,
  currentUser: AuthUser,
  entry: {
    tableName: string;
    recordId: string | null;
    action:
      | 'INSERT'
      | 'UPDATE'
      | 'DELETE'
      | 'IMPORT'
      | 'BACKUP'
      | 'RESTORE'
      | 'REPLICATE'
      | 'SEED'
      | 'STORE'
      | 'USER';
    summary: string;
  },
): Promise<void> {
  const id = makeDocId('log');
  const memberIds = ensureMemberIds(store, currentUser.uid);
  try {
    await setDoc(doc(db, `stores/${store.id}/auditLogs`, id), {
      id,
      storeId: store.id,
      storeName: store.name.slice(0, 120),
      tableName: entry.tableName.slice(0, 60),
      recordId: entry.recordId ? entry.recordId.slice(0, 80) : null,
      action: entry.action,
      userId: currentUser.uid,
      userEmail: getSessionEmail(currentUser.email).slice(0, 200),
      summary: entry.summary.slice(0, 600),
      ownerId: store.ownerId,
      memberIds,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Non-blocking audit log write failed:', err);
  }
}

export async function clearStoreLogsFs(
  store: StoreDoc,
  currentUser: AuthUser,
  logs: AuditLogRow[],
): Promise<void> {
  const ops: BatchOp[] = logs.map((l) => ({
    type: 'delete',
    path: `stores/${store.id}/auditLogs`,
    id: l.id,
  }));
  await commitChunkedOps(ops, OperationType.DELETE, `stores/${store.id}/auditLogs`);
  await writeStoreAuditLog(store, currentUser, {
    tableName: 'auditLogs',
    recordId: store.id,
    action: 'DELETE',
    summary: `Histórico de logs limpo (${logs.length} registros removidos) na loja ${store.name}.`,
  });
}

// ============================================================================
// 4. STORE COST SPREADSHEET MUTATIONS
// ============================================================================

export async function upsertIngredientPriceFs(
  store: StoreDoc,
  currentUser: AuthUser,
  ingredient: FsIngredientDoc,
  yearMonth: string,
  newPrice: number,
): Promise<void> {
  if (!Number.isFinite(newPrice) || newPrice <= 0) {
    throw new Error('O preço informado deve ser maior que zero.');
  }
  const rounded =
    Math.abs(newPrice * 100 - Math.round(newPrice * 100)) > 1e-6 || newPrice < 1
      ? Number(newPrice.toFixed(4))
      : Number(newPrice.toFixed(2));

  const nextPrices = capMonthMap({ ...(ingredient.prices || {}), [yearMonth]: rounded });
  const latestKey = Object.keys(nextPrices).sort().pop();
  const nextBaseCost =
    ingredient.baseCost === null || yearMonth === latestKey ? rounded : ingredient.baseCost;

  try {
    await updateDoc(doc(db, `stores/${store.id}/ingredients`, ingredient.id), {
      prices: nextPrices,
      baseCost: nextBaseCost,
      updatedAt: serverTimestamp(),
    });
    await writeStoreAuditLog(store, currentUser, {
      tableName: 'ingredients',
      recordId: ingredient.id,
      action: 'UPDATE',
      summary: `Cotação de "${ingredient.name}" em ${yearMonth} atualizada para R$ ${rounded.toFixed(2).replace('.', ',')}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}/ingredients/${ingredient.id}`);
  }
}

export async function saveIngredientPricingCostOverrideFs(
  store: StoreDoc,
  currentUser: AuthUser,
  ingredient: FsIngredientDoc,
  unitPrice: number,
): Promise<void> {
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
    throw new Error('O custo usado na precificação deve ser maior que zero.');
  }
  const rounded =
    Math.abs(unitPrice * 100 - Math.round(unitPrice * 100)) > 1e-6 || unitPrice < 1
      ? Number(unitPrice.toFixed(4))
      : Number(unitPrice.toFixed(2));
  const memberIds = ensureMemberIds(store, currentUser.uid);

  try {
    await setDoc(
      doc(db, `stores/${store.id}/pricingCostOverrides`, ingredient.id),
      {
        id: ingredient.id,
        storeId: store.id,
        ingredientId: ingredient.id,
        unitPrice: rounded,
        ownerId: store.ownerId,
        memberIds,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    await writeStoreAuditLog(store, currentUser, {
      tableName: 'pricingCostOverrides',
      recordId: ingredient.id,
      action: 'UPDATE',
      summary: `Custo usado na precificação de "${ingredient.name}" definido como R$ ${rounded.toFixed(2).replace('.', ',')}.`,
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `stores/${store.id}/pricingCostOverrides/${ingredient.id}`,
    );
  }
}

export async function clearIngredientPricingCostOverrideFs(
  store: StoreDoc,
  currentUser: AuthUser,
  ingredient: FsIngredientDoc,
): Promise<void> {
  try {
    await deleteDoc(doc(db, `stores/${store.id}/pricingCostOverrides`, ingredient.id));
    await writeStoreAuditLog(store, currentUser, {
      tableName: 'pricingCostOverrides',
      recordId: ingredient.id,
      action: 'DELETE',
      summary: `Override do custo de precificação de "${ingredient.name}" removido.`,
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `stores/${store.id}/pricingCostOverrides/${ingredient.id}`,
    );
  }
}

export async function addMonthColumnFs(
  store: StoreDoc,
  currentUser: AuthUser,
  ingredients: FsIngredientDoc[],
  targetYearMonth: string,
  sourceYearMonth?: string,
): Promise<void> {
  const ops: BatchOp[] = [];
  for (const ing of ingredients) {
    if (ing.active === false) continue;
    const keys = Object.keys(ing.prices || {}).sort();
    const copyFrom =
      sourceYearMonth && ing.prices?.[sourceYearMonth]
        ? ing.prices[sourceYearMonth]
        : keys.length > 0
          ? ing.prices[keys[keys.length - 1]]
          : ing.baseCost;

    if (typeof copyFrom === 'number' && copyFrom > 0 && !ing.prices?.[targetYearMonth]) {
      const nextPrices = capMonthMap({ ...(ing.prices || {}), [targetYearMonth]: copyFrom });
      ops.push({
        type: 'update',
        path: `stores/${store.id}/ingredients`,
        id: ing.id,
        data: {
          prices: nextPrices,
          updatedAt: serverTimestamp(),
        },
      });
    }
  }
  if (ops.length > 0) {
    await commitChunkedOps(ops, OperationType.UPDATE, `stores/${store.id}/ingredients`);
  }
  await writeStoreAuditLog(store, currentUser, {
    tableName: 'ingredients',
    recordId: targetYearMonth,
    action: 'INSERT',
    summary: `Nova competência ${targetYearMonth} aberta (${ops.length} insumos inicializados).`,
  });
}

export async function createIngredientFs(
  store: StoreDoc,
  currentUser: AuthUser,
  categories: CategoryRow[],
  existingIngredients: FsIngredientDoc[],
  payload: {
    name: string;
    categoryId: string;
    unit: string;
    supplier: string;
    packageSize: number;
    alertThresholdPct: number;
    initialPrice: number | null;
    yearMonth: string;
  },
): Promise<void> {
  const cat = categories.find((c) => c.id === payload.categoryId) || categories[0];
  if (!cat) throw new Error('Cadastre ao menos uma categoria antes de criar um ingrediente.');

  const id = makeDocId('ing');
  const nextNum = existingIngredients.length + 1;
  const sku = `INS-${String(nextNum).padStart(3, '0')}`;
  const validPrice =
    payload.initialPrice !== null && Number.isFinite(payload.initialPrice) && payload.initialPrice > 0
      ? Number(payload.initialPrice.toFixed(4))
      : null;

  const prices: Record<string, number> = {};
  if (validPrice !== null) {
    prices[payload.yearMonth] = validPrice;
  }

  const memberIds = ensureMemberIds(store, currentUser.uid);

  try {
    await setDoc(doc(db, `stores/${store.id}/ingredients`, id), {
      id,
      storeId: store.id,
      sku,
      name: payload.name.trim().slice(0, 140),
      categoryId: cat.id,
      categoryName: cat.name.slice(0, 100),
      categorySortOrder: cat.sort_order,
      unit: (payload.unit.trim() || 'kg').slice(0, 20),
      supplier: (payload.supplier.trim() || 'Planilha Oficial').slice(0, 140),
      packageSize: Math.max(0.01, Number(payload.packageSize || 1)),
      baseCost: validPrice,
      alertThresholdPct: Math.min(500, Math.max(0.1, Number(payload.alertThresholdPct || cat.alert_threshold_pct || 5))),
      prices,
      active: true,
      sortOrder: nextNum,
      ownerId: store.ownerId,
      memberIds,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await writeStoreAuditLog(store, currentUser, {
      tableName: 'ingredients',
      recordId: id,
      action: 'INSERT',
      summary: `Ingrediente "${payload.name.trim()}" (${sku}) adicionado à categoria ${cat.name}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `stores/${store.id}/ingredients/${id}`);
  }
}

export async function deleteIngredientFs(
  store: StoreDoc,
  currentUser: AuthUser,
  ingredient: FsIngredientDoc,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, `stores/${store.id}/ingredients`, ingredient.id));
    batch.delete(doc(db, `stores/${store.id}/pricingCostOverrides`, ingredient.id));
    await batch.commit();
    await writeStoreAuditLog(store, currentUser, {
      tableName: 'ingredients',
      recordId: ingredient.id,
      action: 'DELETE',
      summary: `Ingrediente "${ingredient.name}" (${ingredient.sku}) removido da loja ${store.name}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `stores/${store.id}/ingredients/${ingredient.id}`);
  }
}

export async function updateCategoryThresholdFs(
  store: StoreDoc,
  currentUser: AuthUser,
  category: CategoryRow,
  ingredientsInCategory: FsIngredientDoc[],
  thresholdPct: number,
): Promise<void> {
  const safeVal = Math.min(500, Math.max(0.5, Number(thresholdPct)));
  const ops: BatchOp[] = [
    {
      type: 'update',
      path: `stores/${store.id}/categories`,
      id: category.id,
      data: {
        alertThresholdPct: safeVal,
        updatedAt: serverTimestamp(),
      },
    },
  ];
  for (const ing of ingredientsInCategory) {
    ops.push({
      type: 'update',
      path: `stores/${store.id}/ingredients`,
      id: ing.id,
      data: {
        alertThresholdPct: safeVal,
        updatedAt: serverTimestamp(),
      },
    });
  }
  await commitChunkedOps(ops, OperationType.UPDATE, `stores/${store.id}/categories/${category.id}`);
  await writeStoreAuditLog(store, currentUser, {
    tableName: 'categories',
    recordId: category.id,
    action: 'UPDATE',
    summary: `Limite de variação mensal da categoria "${category.name}" ajustado para ${safeVal.toFixed(1)}%.`,
  });
}

// ============================================================================
// 5. RECIPES & MONTH-BY-MONTH CMV PROJECTION MUTATIONS
// ============================================================================

export async function updateProductMonthCellFs(
  store: StoreDoc,
  currentUser: AuthUser,
  product: FsProductDoc,
  yearMonth: string,
  latestMonth: string,
  patch: {
    sellingPrice?: number;
    manualCost?: number | null;
    applyToAllMonths?: boolean;
    allMonths?: string[];
  },
): Promise<void> {
  const nextPrices = { ...(product.monthlyPrices || {}) };
  const nextManualCosts = { ...(product.monthlyManualCosts || {}) };
  let nextSellingPrice = Math.max(0, Number(product.sellingPrice || 0));
  const parts: string[] = [];
  const targetMonths =
    patch.applyToAllMonths && patch.allMonths && patch.allMonths.length > 0
      ? patch.allMonths
      : [yearMonth];

  if (patch.sellingPrice !== undefined) {
    if (!Number.isFinite(patch.sellingPrice) || patch.sellingPrice <= 0) {
      throw new Error('O preço de venda deve ser maior que zero.');
    }
    const rounded = Number(patch.sellingPrice.toFixed(2));
    for (const ym of targetMonths) {
      nextPrices[ym] = rounded;
    }
    if (patch.applyToAllMonths || yearMonth >= latestMonth || nextSellingPrice === 0) {
      nextSellingPrice = rounded;
    }
    parts.push(
      patch.applyToAllMonths
        ? `preço de venda R$ ${rounded.toFixed(2).replace('.', ',')} aplicado a ${targetMonths.length} meses`
        : `preço de venda R$ ${rounded.toFixed(2).replace('.', ',')}`,
    );
  }

  if (patch.manualCost !== undefined) {
    if (patch.manualCost === null || patch.manualCost <= 0) {
      for (const ym of targetMonths) {
        delete nextManualCosts[ym];
      }
      parts.push('custo restaurado para cálculo automático da ficha técnica');
    } else {
      const rounded = Number(patch.manualCost.toFixed(2));
      for (const ym of targetMonths) {
        nextManualCosts[ym] = rounded;
      }
      parts.push(
        patch.applyToAllMonths
          ? `custo manual R$ ${rounded.toFixed(2).replace('.', ',')} aplicado a ${targetMonths.length} meses`
          : `custo manual R$ ${rounded.toFixed(2).replace('.', ',')}`,
      );
    }
  }

  try {
    await updateDoc(doc(db, `stores/${store.id}/products`, product.id), {
      sellingPrice: nextSellingPrice,
      monthlyPrices: capMonthMap(nextPrices),
      monthlyManualCosts: capMonthMap(nextManualCosts),
      updatedAt: serverTimestamp(),
    });
    await writeStoreAuditLog(store, currentUser, {
      tableName: 'products',
      recordId: product.id,
      action: 'UPDATE',
      summary: `Projeção CMV de "${product.name}" (${patch.applyToAllMonths ? 'todos os meses' : yearMonth}): ${parts.join(' e ')}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}/products/${product.id}`);
  }
}

export async function updateProductMetaFs(
  store: StoreDoc,
  currentUser: AuthUser,
  product: FsProductDoc,
  patch: {
    name?: string;
    category?: string;
    subcategory?: string;
    sellingPrice?: number;
    packagingCost?: number;
    targetMarginPct?: number;
    monthlyVolume?: number;
    recipeId?: string | null;
  },
): Promise<void> {
  const updateData: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.name !== undefined) updateData.name = patch.name.trim().slice(0, 160);
  if (patch.category !== undefined) updateData.category = patch.category.trim().slice(0, 80);
  if (patch.subcategory !== undefined) updateData.subcategory = patch.subcategory.trim().slice(0, 80);
  if (patch.sellingPrice !== undefined) {
    updateData.sellingPrice = Math.max(0, Number(patch.sellingPrice.toFixed(2)));
  }
  if (patch.packagingCost !== undefined) {
    updateData.packagingCost = Math.max(0, Number(patch.packagingCost.toFixed(2)));
  }
  if (patch.targetMarginPct !== undefined) {
    updateData.targetMarginPct = Math.min(99, Math.max(1, Number(patch.targetMarginPct.toFixed(1))));
  }
  if (patch.monthlyVolume !== undefined) {
    updateData.monthlyVolume = Math.max(0, Math.round(patch.monthlyVolume));
  }
  if (patch.recipeId !== undefined) {
    updateData.recipeId = patch.recipeId || null;
  }

  try {
    await updateDoc(doc(db, `stores/${store.id}/products`, product.id), updateData);
    await writeStoreAuditLog(store, currentUser, {
      tableName: 'products',
      recordId: product.id,
      action: 'UPDATE',
      summary: `Parâmetros comerciais do produto "${patch.name || product.name}" atualizados.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}/products/${product.id}`);
  }
}

export async function createProductFs(
  store: StoreDoc,
  currentUser: AuthUser,
  existingProducts: FsProductDoc[],
  months: string[],
  payload: {
    name: string;
    sku?: string;
    category: string;
    subcategory?: string;
    recipeId: string | null;
    sellingPrice: number;
    initialManualCost: number | null;
    packagingCost: number;
    targetMarginPct: number;
    monthlyVolume: number;
  },
): Promise<void> {
  const id = makeDocId('prd');
  const sku = (payload.sku?.trim() || `PRD-${String(existingProducts.length + 101)}`).slice(0, 40);
  const sp = Math.max(0, Number((payload.sellingPrice || 0).toFixed(2)));
  const monthlyPrices: Record<string, number> = {};
  const monthlyManualCosts: Record<string, number> = {};
  const targetMonths = months.length > 0 ? months : MONTHS_12;

  for (const ym of targetMonths) {
    if (sp > 0) {
      monthlyPrices[ym] = sp;
    }
    if (payload.initialManualCost !== null && payload.initialManualCost > 0) {
      monthlyManualCosts[ym] = Number(payload.initialManualCost.toFixed(2));
    }
  }

  const maxSort = existingProducts.reduce((acc, p) => Math.max(acc, Number(p.sortOrder || 0)), 0);
  const memberIds = ensureMemberIds(store, currentUser.uid);

  try {
    await setDoc(doc(db, `stores/${store.id}/products`, id), {
      id,
      storeId: store.id,
      sku,
      name: payload.name.trim().slice(0, 160),
      category: (payload.category.trim() || 'Crepes Mega Salgados').slice(0, 80),
      subcategory: (payload.subcategory?.trim() || '').slice(0, 80),
      sortOrder: maxSort + 1,
      recipeId: payload.recipeId || null,
      sellingPrice: sp,
      packagingCost: Math.max(0, Number(payload.packagingCost || 0)),
      targetMarginPct: Math.min(99, Math.max(1, Number(payload.targetMarginPct || 55))),
      monthlyVolume: Math.max(0, Math.round(payload.monthlyVolume || 0)),
      monthlyPrices: capMonthMap(monthlyPrices),
      monthlyManualCosts: capMonthMap(monthlyManualCosts),
      ownerId: store.ownerId,
      memberIds,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await writeStoreAuditLog(store, currentUser, {
      tableName: 'products',
      recordId: id,
      action: 'INSERT',
      summary: `Produto "${payload.name.trim()}" (${sku}) criado em ${payload.category}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `stores/${store.id}/products/${id}`);
  }
}

export async function deleteProductFs(
  store: StoreDoc,
  currentUser: AuthUser,
  product: FsProductDoc,
): Promise<void> {
  try {
    await deleteDoc(doc(db, `stores/${store.id}/products`, product.id));
    await writeStoreAuditLog(store, currentUser, {
      tableName: 'products',
      recordId: product.id,
      action: 'DELETE',
      summary: `Produto "${product.name}" (${product.sku}) removido da loja ${store.name}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `stores/${store.id}/products/${product.id}`);
  }
}

export async function createRecipeFs(
  store: StoreDoc,
  currentUser: AuthUser,
  existingRecipes: FsRecipeDoc[],
  payload: {
    name: string;
    category: string;
    subcategory?: string;
    yieldPortions: number;
    prepMinutes: number;
    laborOverhead: number;
    notes?: string;
    items: FsRecipeItem[];
    linkProductId?: string | null;
  },
): Promise<string> {
  const id = makeDocId('rec');
  const memberIds = ensureMemberIds(store, currentUser.uid);
  const maxSort = existingRecipes.reduce((acc, r) => Math.max(acc, Number(r.sortOrder || 0)), 0);
  const cleanItems = sanitizeRecipeItems(payload.items);

  try {
    await setDoc(doc(db, `stores/${store.id}/recipes`, id), {
      id,
      storeId: store.id,
      name: payload.name.trim().slice(0, 160),
      category: (payload.category.trim() || 'Crepes Mega Salgados').slice(0, 80),
      subcategory: (payload.subcategory?.trim() || '').slice(0, 80),
      sortOrder: maxSort + 1,
      yieldPortions: Math.max(1, Number(payload.yieldPortions || 1)),
      prepMinutes: Math.max(0, Number(payload.prepMinutes || 0)),
      laborOverhead: Math.max(0, Number(payload.laborOverhead || 0)),
      notes: (payload.notes?.trim() || '').slice(0, 500),
      items: cleanItems,
      ownerId: store.ownerId,
      memberIds,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (payload.linkProductId) {
      await updateDoc(doc(db, `stores/${store.id}/products`, payload.linkProductId), {
        recipeId: id,
        packagingCost: 0,
        updatedAt: serverTimestamp(),
      });
    }

    await writeStoreAuditLog(store, currentUser, {
      tableName: 'recipes',
      recordId: id,
      action: 'INSERT',
      summary: `Ficha técnica "${payload.name.trim()}" (${cleanItems.length} itens) criada em ${payload.category}.`,
    });

    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `stores/${store.id}/recipes/${id}`);
  }
}

export async function updateRecipeFs(
  store: StoreDoc,
  currentUser: AuthUser,
  recipe: FsRecipeDoc,
  payload: {
    name: string;
    category: string;
    subcategory?: string;
    yieldPortions: number;
    prepMinutes: number;
    laborOverhead: number;
    notes?: string;
    items: FsRecipeItem[];
  },
): Promise<void> {
  const cleanItems = sanitizeRecipeItems(payload.items);
  try {
    await updateDoc(doc(db, `stores/${store.id}/recipes`, recipe.id), {
      name: payload.name.trim().slice(0, 160),
      category: (payload.category.trim() || recipe.category || 'Crepes Mega Salgados').slice(0, 80),
      subcategory: (payload.subcategory?.trim() || '').slice(0, 80),
      yieldPortions: Math.max(1, Number(payload.yieldPortions || 1)),
      prepMinutes: Math.max(0, Number(payload.prepMinutes || 0)),
      laborOverhead: Math.max(0, Number(payload.laborOverhead || 0)),
      notes: (payload.notes?.trim() || '').slice(0, 500),
      items: cleanItems,
      updatedAt: serverTimestamp(),
    });
    await writeStoreAuditLog(store, currentUser, {
      tableName: 'recipes',
      recordId: recipe.id,
      action: 'UPDATE',
      summary: `Ficha técnica "${payload.name.trim()}" atualizada (${cleanItems.length} ingredientes).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}/recipes/${recipe.id}`);
  }
}

export async function deleteRecipeFs(
  store: StoreDoc,
  currentUser: AuthUser,
  recipe: FsRecipeDoc,
  linkedProducts: FsProductDoc[],
): Promise<void> {
  const ops: BatchOp[] = [
    { type: 'delete', path: `stores/${store.id}/recipes`, id: recipe.id },
  ];
  for (const p of linkedProducts) {
    if (p.recipeId === recipe.id) {
      ops.push({
        type: 'update',
        path: `stores/${store.id}/products`,
        id: p.id,
        data: {
          recipeId: null,
          updatedAt: serverTimestamp(),
        },
      });
    }
  }
  await commitChunkedOps(ops, OperationType.DELETE, `stores/${store.id}/recipes/${recipe.id}`);
  await writeStoreAuditLog(store, currentUser, {
    tableName: 'recipes',
    recordId: recipe.id,
    action: 'DELETE',
    summary: `Ficha técnica "${recipe.name}" removida da loja ${store.name}.`,
  });
}

export async function syncOfficialMenuCatalogFs(
  store: StoreDoc,
  currentUser: AuthUser,
  existingIngredients: FsIngredientDoc[],
  existingRecipes: FsRecipeDoc[],
  existingProducts: FsProductDoc[],
  mode: 'upgrade_official' | 'merge_missing' | 'replace_all',
): Promise<{ addedProducts: number; updatedRecipes: number; totalProducts: number }> {
  const memberIds = ensureMemberIds(store, currentUser.uid);

  // Build ingredient lookup from this store's live ingredients (preserving baseline price)
  const ingLookup = new Map<string, IngredientLookupEntry>();
  for (const ing of existingIngredients) {
    const sortedKeys = Object.keys(ing.prices || {}).sort();
    const latestPrice = sortedKeys.length > 0 ? ing.prices[sortedKeys[sortedKeys.length - 1]] : null;
    const baseVal =
      ing.baseCost !== null && ing.baseCost > 0
        ? ing.baseCost
        : latestPrice !== null && latestPrice > 0
          ? latestPrice
          : null;
    const entry: IngredientLookupEntry = {
      id: ing.id,
      name: ing.name,
      unit: ing.unit,
      baseCost: baseVal,
    };
    ingLookup.set(`${ing.categoryName.toLowerCase()}::${ing.name.toLowerCase()}`, entry);
    ingLookup.set(ing.name.toLowerCase(), entry);
  }

  const existingRecipeIds = new Set(existingRecipes.map((r) => r.id));
  const existingProductById = new Map<string, FsProductDoc>();
  const existingProductByName = new Map<string, FsProductDoc>();
  for (const p of existingProducts) {
    existingProductById.set(p.id, p);
    existingProductByName.set(p.name.trim().toLowerCase(), p);
  }

  const deleteOps: BatchOp[] = [];
  const deletedRecipeIds = new Set<string>();
  const deletedProductIds = new Set<string>();

  const legacyDemoRecipeIds = new Set(['rec_01', 'rec_02', 'rec_03', 'rec_04', 'rec_05', 'rec_06']);
  const legacyDemoProductIds = new Set(['prd_01', 'prd_02', 'prd_03', 'prd_04', 'prd_05', 'prd_06']);

  if (mode === 'replace_all') {
    for (const r of existingRecipes) {
      deleteOps.push({ type: 'delete', path: `stores/${store.id}/recipes`, id: r.id });
      deletedRecipeIds.add(r.id);
    }
    for (const p of existingProducts) {
      deleteOps.push({ type: 'delete', path: `stores/${store.id}/products`, id: p.id });
      deletedProductIds.add(p.id);
    }
  } else {
    // Strip old 5-item sample recipes & legacy 6-item demo products while keeping custom user docs
    for (const r of existingRecipes) {
      if (legacyDemoRecipeIds.has(r.id)) {
        deleteOps.push({ type: 'delete', path: `stores/${store.id}/recipes`, id: r.id });
        deletedRecipeIds.add(r.id);
      }
    }
    for (const p of existingProducts) {
      if (legacyDemoProductIds.has(p.id)) {
        deleteOps.push({ type: 'delete', path: `stores/${store.id}/products`, id: p.id });
        deletedProductIds.add(p.id);
      }
    }
  }

  const writeOps: BatchOp[] = [];

  // Write/update all 149 Official Technical Sheets (rule-safe: update if exists & not deleted, set if new)
  for (const sheet of OFFICIAL_TECHNICAL_SHEETS) {
    const items = resolveSheetItems(sheet, ingLookup);
    const existsAlive = existingRecipeIds.has(sheet.id) && !deletedRecipeIds.has(sheet.id);

    if (existsAlive) {
      if (mode === 'merge_missing') continue;
      writeOps.push({
        type: 'update',
        path: `stores/${store.id}/recipes`,
        id: sheet.id,
        data: {
          name: sheet.name,
          category: sheet.category,
          subcategory: sheet.subcategory,
          sortOrder: sheet.sortOrder,
          yieldPortions: sheet.yieldPortions,
          prepMinutes: sheet.prepMinutes,
          laborOverhead: sheet.laborOverhead,
          notes: 'Ficha técnica unitária (1 unidade) — base oficial sincronizada com custos',
          items,
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      writeOps.push({
        type: 'set',
        path: `stores/${store.id}/recipes`,
        id: sheet.id,
        data: {
          id: sheet.id,
          storeId: store.id,
          name: sheet.name,
          category: sheet.category,
          subcategory: sheet.subcategory,
          sortOrder: sheet.sortOrder,
          yieldPortions: sheet.yieldPortions,
          prepMinutes: sheet.prepMinutes,
          laborOverhead: sheet.laborOverhead,
          notes: 'Ficha técnica unitária (1 unidade) — base oficial sincronizada com custos',
          items,
          ownerId: store.ownerId,
          memberIds,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }
  }

  let addedProducts = 0;

  for (const seed of OFFICIAL_MENU_PRODUCTS) {
    const prevById = existingProductById.get(seed.id);
    const prevByName = existingProductByName.get(seed.name.trim().toLowerCase());
    const prev = prevById || prevByName;
    const existsAliveById = Boolean(prevById && !deletedProductIds.has(seed.id));

    if (existsAliveById && prevById) {
      // Update metadata, official sheet link & zero out duplicate packaging on sheet-linked products
      // while preserving 100% of any prices/manual costs/volumes already entered by the user
      writeOps.push({
        type: 'update',
        path: `stores/${store.id}/products`,
        id: seed.id,
        data: {
          name: seed.name,
          category: seed.category,
          subcategory: seed.subcategory,
          sortOrder: seed.sortOrder,
          recipeId: seed.recipeId ?? prevById.recipeId ?? null,
          packagingCost: seed.recipeId ? 0 : prevById.packagingCost,
          updatedAt: serverTimestamp(),
        },
      });
      continue;
    }

    if (mode === 'merge_missing' && prevByName && !deletedProductIds.has(prevByName.id)) {
      writeOps.push({
        type: 'update',
        path: `stores/${store.id}/products`,
        id: prevByName.id,
        data: {
          category: seed.category,
          subcategory: seed.subcategory,
          sortOrder: seed.sortOrder,
          recipeId: seed.recipeId ?? prevByName.recipeId ?? null,
          packagingCost: seed.recipeId ? 0 : prevByName.packagingCost,
          updatedAt: serverTimestamp(),
        },
      });
      continue;
    }

    const monthlyPrices: Record<string, number> =
      prev && Object.keys(prev.monthlyPrices || {}).length > 0
        ? capMonthMap(prev.monthlyPrices)
        : {};
    if (Object.keys(monthlyPrices).length === 0 && seed.starterSellingPrice > 0) {
      MONTHS_12.forEach((ym, mIdx) => {
        const factor = mIdx < 6 ? 0.94 : mIdx < 10 ? 0.97 : 1;
        monthlyPrices[ym] = Number((seed.starterSellingPrice * factor).toFixed(2));
      });
    }

    const monthlyManualCosts =
      prev && Object.keys(prev.monthlyManualCosts || {}).length > 0
        ? capMonthMap(prev.monthlyManualCosts)
        : {};

    const sellingPrice =
      prev && prev.sellingPrice > 0 ? prev.sellingPrice : seed.starterSellingPrice;

    writeOps.push({
      type: 'set',
      path: `stores/${store.id}/products`,
      id: seed.id,
      data: {
        id: seed.id,
        storeId: store.id,
        sku: seed.sku,
        name: seed.name,
        category: seed.category,
        subcategory: seed.subcategory,
        sortOrder: seed.sortOrder,
        recipeId: seed.recipeId,
        sellingPrice,
        packagingCost: seed.recipeId ? 0 : prev ? prev.packagingCost : seed.packagingCost,
        targetMarginPct: prev ? prev.targetMarginPct : seed.targetMarginPct,
        monthlyVolume: prev ? prev.monthlyVolume : seed.monthlyVolume,
        monthlyPrices,
        monthlyManualCosts,
        ownerId: store.ownerId,
        memberIds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
    addedProducts++;
  }

  if (deleteOps.length > 0) {
    await commitChunkedOps(deleteOps, OperationType.DELETE, `stores/${store.id}/menu-sync-clear`);
  }
  if (writeOps.length > 0) {
    await commitChunkedOps(writeOps, OperationType.WRITE, `stores/${store.id}/menu-sync-write`);
  }

  await writeStoreAuditLog(store, currentUser, {
    tableName: 'recipes',
    recordId: store.id,
    action: 'SEED',
    summary:
      mode === 'replace_all'
        ? `Base oficial de Receitas e CMV carregada em "${store.name}": ${OFFICIAL_TECHNICAL_SHEETS.length} fichas técnicas unitárias e ${OFFICIAL_MENU_PRODUCTS.length} produtos.`
        : `Base oficial de fichas técnicas sincronizada em "${store.name}": ${OFFICIAL_TECHNICAL_SHEETS.length} fichas unitárias (1 un) vinculadas a ${OFFICIAL_MENU_PRODUCTS.length} produtos.`,
  });

  return {
    addedProducts,
    updatedRecipes: OFFICIAL_TECHNICAL_SHEETS.length,
    totalProducts: OFFICIAL_MENU_PRODUCTS.length,
  };
}

// ============================================================================
// 6. SHEETS IMPORT, OFFICIAL RESET & BACKUP/RESTORE (PER STORE)
// ============================================================================

export async function importSpreadsheetRowsFs(
  store: StoreDoc,
  currentUser: AuthUser,
  existingCategories: CategoryRow[],
  existingIngredients: FsIngredientDoc[],
  existingProducts: FsProductDoc[],
  payload: {
    sourceLabel: string;
    ingredients: ParsedImportIngredient[];
    products: ParsedImportProduct[];
  },
): Promise<{ importedIngredients: number; updatedIngredients: number; importedProducts: number }> {
  const memberIds = ensureMemberIds(store, currentUser.uid);
  const ops: BatchOp[] = [];

  const catByName = new Map<string, CategoryRow>();
  for (const c of existingCategories) {
    catByName.set(c.name.trim().toLowerCase(), c);
  }
  let nextCatOrder = existingCategories.length + 1;

  const ingByKey = new Map<string, FsIngredientDoc>();
  for (const ing of existingIngredients) {
    ingByKey.set(`${ing.categoryName.toLowerCase()}::${ing.name.toLowerCase()}`, ing);
    ingByKey.set(ing.name.toLowerCase(), ing);
  }

  let importedIngredients = 0;
  let updatedIngredients = 0;
  let sortCounter = existingIngredients.length + 1;

  for (const item of payload.ingredients) {
    const cleanCatName = (item.category || 'Ingredientes Oficiais').trim().slice(0, 100);
    const catKey = cleanCatName.toLowerCase();
    let cat = catByName.get(catKey);
    if (!cat) {
      const catId = makeDocId('cat');
      cat = {
        id: catId,
        storeId: store.id,
        name: cleanCatName,
        description: `Categoria importada via ${payload.sourceLabel}`,
        alert_threshold_pct: 5,
        sort_order: nextCatOrder++,
      };
      catByName.set(catKey, cat);
      ops.push({
        type: 'set',
        path: `stores/${store.id}/categories`,
        id: catId,
        data: {
          id: catId,
          storeId: store.id,
          name: cat.name,
          description: cat.description,
          alertThresholdPct: cat.alert_threshold_pct,
          sortOrder: cat.sort_order,
          ownerId: store.ownerId,
          memberIds,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    const existing =
      ingByKey.get(`${cat.name.toLowerCase()}::${item.name.trim().toLowerCase()}`) ||
      ingByKey.get(item.name.trim().toLowerCase());

    const mergedPrices = capMonthMap({
      ...(existing?.prices || {}),
      ...(item.prices || {}),
    });
    const latestKey = Object.keys(mergedPrices).sort().pop();
    const latestPrice = latestKey ? mergedPrices[latestKey] : null;

    if (existing) {
      ops.push({
        type: 'update',
        path: `stores/${store.id}/ingredients`,
        id: existing.id,
        data: {
          prices: mergedPrices,
          baseCost: latestPrice ?? existing.baseCost,
          supplier: (item.supplier || existing.supplier || 'Planilha Importada').slice(0, 140),
          unit: (item.unit || existing.unit || 'kg').slice(0, 20),
          updatedAt: serverTimestamp(),
        },
      });
      updatedIngredients++;
    } else {
      const ingId = makeDocId('ing');
      const sku = (item.sku?.trim() || `IMP-${String(sortCounter).padStart(3, '0')}`).slice(0, 40);
      ops.push({
        type: 'set',
        path: `stores/${store.id}/ingredients`,
        id: ingId,
        data: {
          id: ingId,
          storeId: store.id,
          sku,
          name: item.name.trim().slice(0, 140),
          categoryId: cat.id,
          categoryName: cat.name,
          categorySortOrder: cat.sort_order,
          unit: (item.unit || 'kg').slice(0, 20),
          supplier: (item.supplier || 'Planilha Importada').slice(0, 140),
          packageSize: Math.max(0.01, Number(item.packageSize || 1)),
          baseCost: latestPrice,
          alertThresholdPct: Math.min(500, Math.max(0.5, Number(item.alertThresholdPct || cat.alert_threshold_pct || 5))),
          prices: mergedPrices,
          active: true,
          sortOrder: sortCounter++,
          ownerId: store.ownerId,
          memberIds,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
      importedIngredients++;
    }
  }

  let importedProducts = 0;
  const prodByName = new Map(existingProducts.map((p) => [p.name.trim().toLowerCase(), p]));
  for (const p of payload.products) {
    if (p.sellingPrice <= 0) continue;
    const found = prodByName.get(p.name.trim().toLowerCase());
    if (found) {
      ops.push({
        type: 'update',
        path: `stores/${store.id}/products`,
        id: found.id,
        data: {
          sellingPrice: Number(p.sellingPrice.toFixed(2)),
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      const id = makeDocId('prd');
      const monthlyPrices: Record<string, number> = {};
      MONTHS_12.forEach((ym) => {
        monthlyPrices[ym] = Number(p.sellingPrice.toFixed(2));
      });
      ops.push({
        type: 'set',
        path: `stores/${store.id}/products`,
        id,
        data: {
          id,
          storeId: store.id,
          sku: (p.sku?.trim() || `PRD-${String(existingProducts.length + importedProducts + 101)}`).slice(0, 40),
          name: p.name.trim().slice(0, 160),
          category: inferLegacyProductCategory(p.name.trim()).slice(0, 80),
          subcategory: '',
          sortOrder: existingProducts.length + importedProducts + 1,
          recipeId: null,
          sellingPrice: Number(p.sellingPrice.toFixed(2)),
          packagingCost: Math.max(0, Number(p.packagingCost || 0)),
          targetMarginPct: Math.min(99, Math.max(1, Number(p.targetMarginPct || 55))),
          monthlyVolume: 100,
          monthlyPrices,
          monthlyManualCosts: {},
          ownerId: store.ownerId,
          memberIds,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
      importedProducts++;
    }
  }

  if (ops.length > 0) {
    await commitChunkedOps(ops, OperationType.WRITE, `stores/${store.id}/import`);
  }
  await writeStoreAuditLog(store, currentUser, {
    tableName: 'ingredients',
    recordId: store.id,
    action: 'IMPORT',
    summary: `Importação (${payload.sourceLabel}): ${importedIngredients} novos insumos, ${updatedIngredients} atualizados e ${importedProducts} novos produtos.`,
  });

  return { importedIngredients, updatedIngredients, importedProducts };
}

export async function resetStoreToOfficialSeedFs(
  store: StoreDoc,
  currentUser: AuthUser,
  collections: StoreCollections,
): Promise<void> {
  const memberIds = ensureMemberIds(store, currentUser.uid);
  const deleteOps: BatchOp[] = [
    ...collections.categories.map((c) => ({ type: 'delete' as const, path: `stores/${store.id}/categories`, id: c.id })),
    ...collections.ingredients.map((i) => ({ type: 'delete' as const, path: `stores/${store.id}/ingredients`, id: i.id })),
    ...Object.keys(collections.pricingCostOverrides).map((id) => ({
      type: 'delete' as const,
      path: `stores/${store.id}/pricingCostOverrides`,
      id,
    })),
    ...collections.recipes.map((r) => ({ type: 'delete' as const, path: `stores/${store.id}/recipes`, id: r.id })),
    ...collections.products.map((p) => ({ type: 'delete' as const, path: `stores/${store.id}/products`, id: p.id })),
  ];
  if (deleteOps.length > 0) {
    await commitChunkedOps(deleteOps, OperationType.DELETE, `stores/${store.id}/reset`);
  }
  const seedOps = buildOfficialSeedOps(store.id, store.ownerId, memberIds);
  await commitChunkedOps(seedOps, OperationType.WRITE, `stores/${store.id}/seed`);
  await writeStoreAuditLog(store, currentUser, {
    tableName: 'stores',
    recordId: store.id,
    action: 'SEED',
    summary: `Base da loja "${store.name}" restaurada para o catálogo oficial (10 categorias, 114 ingredientes, ${OFFICIAL_TECHNICAL_SHEETS.length} fichas técnicas unitárias e ${OFFICIAL_MENU_PRODUCTS.length} produtos).`,
  });
}

export async function recordBackupFs(
  store: StoreDoc,
  currentUser: AuthUser,
  payload: {
    destination: 'google_drive' | 'json_snapshot';
    filename: string;
    jsonContent: string;
    driveFileId: string | null;
  },
): Promise<void> {
  const id = makeDocId('bkp');
  const memberIds = ensureMemberIds(store, currentUser.uid);
  const checksum = await sha256HexBrowser(payload.jsonContent);
  const sizeBytes = new Blob([payload.jsonContent]).size;

  try {
    await setDoc(doc(db, `stores/${store.id}/backupHistory`, id), {
      id,
      storeId: store.id,
      destination: payload.destination,
      filename: payload.filename.slice(0, 160),
      sizeBytes,
      driveFileId: payload.driveFileId ? payload.driveFileId.slice(0, 160) : null,
      checksumSha256: checksum.slice(0, 128),
      createdByUid: currentUser.uid,
      createdByEmail: getSessionEmail(currentUser.email).slice(0, 200),
      ownerId: store.ownerId,
      memberIds,
      createdAt: serverTimestamp(),
    });
    await writeStoreAuditLog(store, currentUser, {
      tableName: 'backupHistory',
      recordId: id,
      action: 'BACKUP',
      summary: `Backup (${payload.destination === 'google_drive' ? 'Google Drive' : 'JSON local'}) salvo: ${payload.filename}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `stores/${store.id}/backupHistory/${id}`);
  }
}

export async function restoreSnapshotFs(
  store: StoreDoc,
  currentUser: AuthUser,
  existing: StoreCollections,
  snapshot: Record<string, unknown>,
): Promise<{ categories: number; ingredients: number; recipes: number; products: number }> {
  const memberIds = ensureMemberIds(store, currentUser.uid);
  const cats = Array.isArray(snapshot.categories) ? (snapshot.categories as Record<string, unknown>[]) : [];
  const ings = Array.isArray(snapshot.ingredients) ? (snapshot.ingredients as Record<string, unknown>[]) : [];
  const recs = Array.isArray(snapshot.recipes) ? (snapshot.recipes as Record<string, unknown>[]) : [];
  const prods = Array.isArray(snapshot.products) ? (snapshot.products as Record<string, unknown>[]) : [];

  if (cats.length === 0 && ings.length === 0) {
    throw new Error('Arquivo de backup inválido: nenhuma categoria ou ingrediente encontrado.');
  }

  const deleteOps: BatchOp[] = [
    ...existing.categories.map((c) => ({ type: 'delete' as const, path: `stores/${store.id}/categories`, id: c.id })),
    ...existing.ingredients.map((i) => ({ type: 'delete' as const, path: `stores/${store.id}/ingredients`, id: i.id })),
    ...Object.keys(existing.pricingCostOverrides).map((id) => ({
      type: 'delete' as const,
      path: `stores/${store.id}/pricingCostOverrides`,
      id,
    })),
    ...existing.recipes.map((r) => ({ type: 'delete' as const, path: `stores/${store.id}/recipes`, id: r.id })),
    ...existing.products.map((p) => ({ type: 'delete' as const, path: `stores/${store.id}/products`, id: p.id })),
  ];
  if (deleteOps.length > 0) {
    await commitChunkedOps(deleteOps, OperationType.DELETE, `stores/${store.id}/restore`);
  }

  const ops: BatchOp[] = [];
  for (const c of cats) {
    const id = sanitizeId(String(c.id || ''), 'cat');
    ops.push({
      type: 'set',
      path: `stores/${store.id}/categories`,
      id,
      data: {
        id,
        storeId: store.id,
        name: String(c.name || 'Categoria').slice(0, 100),
        description: String(c.description || '').slice(0, 300),
        alertThresholdPct: Math.min(500, Math.max(0.1, Number(c.alert_threshold_pct ?? c.alertThresholdPct ?? 5))),
        sortOrder: Math.max(0, Number(c.sort_order ?? c.sortOrder ?? 0)),
        ownerId: store.ownerId,
        memberIds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  for (const i of ings) {
    const id = sanitizeId(String(i.id || ''), 'ing');
    const bc = i.baseCost ?? i.base_cost;
    ops.push({
      type: 'set',
      path: `stores/${store.id}/ingredients`,
      id,
      data: {
        id,
        storeId: store.id,
        sku: String(i.sku || id).slice(0, 40),
        name: String(i.name || 'Insumo').slice(0, 140),
        categoryId: sanitizeId(String(i.categoryId || i.category_id || 'cat_01'), 'cat'),
        categoryName: String(i.categoryName || i.category_name || 'Geral').slice(0, 100),
        categorySortOrder: Math.max(0, Number(i.categorySortOrder ?? i.category_sort_order ?? 0)),
        unit: String(i.unit || 'kg').slice(0, 20),
        supplier: String(i.supplier || '').slice(0, 140),
        packageSize: Math.max(0.01, Number(i.packageSize ?? i.package_size ?? 1)),
        baseCost: bc !== null && bc !== undefined && Number(bc) > 0 ? Number(bc) : null,
        alertThresholdPct: Math.min(500, Math.max(0.1, Number(i.alertThresholdPct ?? i.alert_threshold_pct ?? 5))),
        prices: capMonthMap((i.prices as Record<string, number>) || {}),
        active: i.active !== false,
        sortOrder: Math.max(0, Number(i.sortOrder ?? i.sort_order ?? 0)),
        ownerId: store.ownerId,
        memberIds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  let restoreRecOrder = 1;
  for (const r of recs) {
    const id = sanitizeId(String(r.id || ''), 'rec');
    const recName = String(r.name || 'Receita').slice(0, 160);
    ops.push({
      type: 'set',
      path: `stores/${store.id}/recipes`,
      id,
      data: {
        id,
        storeId: store.id,
        name: recName,
        category: String(r.category || inferLegacyProductCategory(recName)).slice(0, 80),
        subcategory: String(r.subcategory || '').slice(0, 80),
        sortOrder: Math.max(0, Number(r.sortOrder ?? r.sort_order ?? restoreRecOrder++)),
        yieldPortions: Math.max(1, Number(r.yieldPortions ?? r.yield_portions ?? 1)),
        prepMinutes: Math.max(0, Number(r.prepMinutes ?? r.prep_minutes ?? 0)),
        laborOverhead: Math.max(0, Number(r.laborOverhead ?? r.labor_overhead ?? 0)),
        notes: String(r.notes || '').slice(0, 500),
        items: Array.isArray(r.items) ? r.items.slice(0, 30) : [],
        ownerId: store.ownerId,
        memberIds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  let restoreProdOrder = 1;
  for (const p of prods) {
    const id = sanitizeId(String(p.id || ''), 'prd');
    const prodName = String(p.name || 'Produto').slice(0, 160);
    const sp = Math.max(0, Number(p.sellingPrice ?? p.selling_price ?? 0));
    ops.push({
      type: 'set',
      path: `stores/${store.id}/products`,
      id,
      data: {
        id,
        storeId: store.id,
        sku: String(p.sku || id).slice(0, 40),
        name: prodName,
        category: String(p.category || inferLegacyProductCategory(prodName)).slice(0, 80),
        subcategory: String(p.subcategory || '').slice(0, 80),
        sortOrder: Math.max(0, Number(p.sortOrder ?? p.sort_order ?? restoreProdOrder++)),
        recipeId: p.recipeId || p.recipe_id ? sanitizeId(String(p.recipeId || p.recipe_id), 'rec') : null,
        sellingPrice: sp,
        packagingCost: Math.max(0, Number(p.packagingCost ?? p.packaging_cost ?? 0)),
        targetMarginPct: Math.min(99, Math.max(1, Number(p.targetMarginPct ?? p.target_margin_pct ?? 55))),
        monthlyVolume: Math.max(0, Number(p.monthlyVolume ?? p.monthly_volume ?? 0)),
        monthlyPrices: capMonthMap((p.monthlyPrices as Record<string, number>) || {}),
        monthlyManualCosts: capMonthMap((p.monthlyManualCosts as Record<string, number>) || {}),
        ownerId: store.ownerId,
        memberIds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  await commitChunkedOps(ops, OperationType.WRITE, `stores/${store.id}/restore`);
  await writeStoreAuditLog(store, currentUser, {
    tableName: 'stores',
    recordId: store.id,
    action: 'RESTORE',
    summary: `Backup restaurado na loja "${store.name}": ${cats.length} categorias, ${ings.length} insumos, ${recs.length} receitas, ${prods.length} produtos.`,
  });

  return { categories: cats.length, ingredients: ings.length, recipes: recs.length, products: prods.length };
}

// ============================================================================
// 7. MULTI-STORE MANAGEMENT & REPLICATION (MASTER-ONLY)
// ============================================================================

async function fetchStoreRawSubcollections(
  storeId: string,
  memberUid: string,
): Promise<{
  categories: DocumentData[];
  ingredients: DocumentData[];
  recipes: DocumentData[];
  products: DocumentData[];
}> {
  const f = where('memberIds', 'array-contains', memberUid);
  const [cSnap, iSnap, rSnap, pSnap] = await Promise.all([
    getDocs(query(collection(db, `stores/${storeId}/categories`), f)),
    getDocs(query(collection(db, `stores/${storeId}/ingredients`), f)),
    getDocs(query(collection(db, `stores/${storeId}/recipes`), f)),
    getDocs(query(collection(db, `stores/${storeId}/products`), f)),
  ]);
  return {
    categories: cSnap.docs.map((d) => ({ ...d.data(), id: d.id })),
    ingredients: iSnap.docs.map((d) => ({ ...d.data(), id: d.id })),
    recipes: rSnap.docs.map((d) => ({ ...d.data(), id: d.id })),
    products: pSnap.docs.map((d) => ({ ...d.data(), id: d.id })),
  };
}

export async function createStoreFs(
  currentMaster: AuthUser,
  allUsers: AuthUser[],
  payload: {
    name: string;
    code: string;
    city: string;
    type: StoreType;
    initMode: 'empty' | 'official_seed' | 'clone';
    sourceStore?: StoreDoc | null;
  },
): Promise<StoreDoc> {
  const slug = sanitizeId(payload.code || payload.name, 'loja').toLowerCase();
  const storeId = slug === 'matriz' ? makeDocId('loja') : `${slug}_${Date.now().toString(36).slice(-4)}`;
  const adminUids = allUsers
    .filter((u) => u.active && (u.role === 'admin_master' || u.role === 'admin'))
    .map((u) => u.uid);
  const memberIds = Array.from(new Set<string>([currentMaster.uid, ...adminUids])).slice(0, 50);

  const storeDocData = {
    id: storeId,
    name: payload.name.trim().slice(0, 120),
    code: payload.code.trim().toUpperCase().slice(0, 32),
    city: payload.city.trim().slice(0, 100),
    type: payload.type,
    active: true,
    seeded: true,
    ownerId: currentMaster.uid,
    memberIds,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'stores', storeId), storeDocData);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `stores/${storeId}`);
  }

  const createdStore: StoreDoc = {
    id: storeId,
    name: storeDocData.name,
    code: storeDocData.code,
    city: storeDocData.city,
    type: storeDocData.type,
    active: true,
    seeded: true,
    ownerId: currentMaster.uid,
    memberIds,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (payload.initMode === 'official_seed') {
    const seedOps = buildOfficialSeedOps(storeId, currentMaster.uid, memberIds);
    await commitChunkedOps(seedOps, OperationType.WRITE, `stores/${storeId}/seed`);
  } else if (payload.initMode === 'clone' && payload.sourceStore) {
    await replicateStoreDataFs(currentMaster, payload.sourceStore, [createdStore], {
      includeCatalog: true,
      includeMonthlyPrices: true,
      includeRecipesAndCmv: true,
      mode: 'overwrite',
    });
  }

  await writeStoreAuditLog(createdStore, currentMaster, {
    tableName: 'stores',
    recordId: storeId,
    action: 'STORE',
    summary: `Loja "${createdStore.name}" (${createdStore.code}) criada no modo ${
      payload.initMode === 'official_seed'
        ? 'Catálogo Oficial'
        : payload.initMode === 'clone'
          ? `Clone de ${payload.sourceStore?.name || 'origem'}`
          : 'Base Vazia'
    }.`,
  });

  return createdStore;
}

export async function updateStoreFs(
  currentMaster: AuthUser,
  store: StoreDoc,
  patch: { name?: string; code?: string; city?: string; type?: StoreType; active?: boolean },
): Promise<void> {
  const data: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.name !== undefined) data.name = patch.name.trim().slice(0, 120);
  if (patch.code !== undefined) data.code = patch.code.trim().toUpperCase().slice(0, 32);
  if (patch.city !== undefined) data.city = patch.city.trim().slice(0, 100);
  if (patch.type !== undefined) data.type = patch.type;
  if (patch.active !== undefined) data.active = patch.active;

  try {
    await updateDoc(doc(db, 'stores', store.id), data);
    await writeStoreAuditLog(store, currentMaster, {
      tableName: 'stores',
      recordId: store.id,
      action: 'STORE',
      summary: `Cadastro da loja "${patch.name || store.name}" atualizado.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}`);
  }
}

export async function deleteStoreFs(currentMaster: AuthUser, store: StoreDoc): Promise<void> {
  if (store.id === 'matriz') {
    throw new Error('A Loja Matriz não pode ser excluída.');
  }
  const f = where('memberIds', 'array-contains', currentMaster.uid);
  const subCols = ['categories', 'ingredients', 'recipes', 'products', 'auditLogs', 'backupHistory'];
  const ops: BatchOp[] = [];

  for (const sub of subCols) {
    const snap = await getDocs(query(collection(db, `stores/${store.id}/${sub}`), f));
    for (const d of snap.docs) {
      ops.push({ type: 'delete', path: `stores/${store.id}/${sub}`, id: d.id });
    }
  }
  if (ops.length > 0) {
    await commitChunkedOps(ops, OperationType.DELETE, `stores/${store.id}/subcollections`);
  }
  try {
    await deleteDoc(doc(db, 'stores', store.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `stores/${store.id}`);
  }
}

export interface ReplicationResultItem {
  storeId: string;
  storeName: string;
  categoriesWritten: number;
  ingredientsWritten: number;
  recipesWritten: number;
  productsWritten: number;
}

export async function replicateStoreDataFs(
  currentMaster: AuthUser,
  sourceStore: StoreDoc,
  targetStores: StoreDoc[],
  options: {
    includeCatalog: boolean;
    includeMonthlyPrices: boolean;
    includeRecipesAndCmv: boolean;
    mode: 'merge_new_only' | 'overwrite';
  },
): Promise<ReplicationResultItem[]> {
  if (targetStores.length === 0) {
    throw new Error('Selecione pelo menos uma loja de destino.');
  }
  if (!options.includeCatalog && !options.includeRecipesAndCmv) {
    throw new Error('Selecione ao menos um módulo para replicar.');
  }

  const src = await fetchStoreRawSubcollections(sourceStore.id, currentMaster.uid);
  const results: ReplicationResultItem[] = [];

  for (const target of targetStores) {
    if (target.id === sourceStore.id) continue;
    const memberIds = ensureMemberIds(target, currentMaster.uid);
    const tgt = await fetchStoreRawSubcollections(target.id, currentMaster.uid);

    const existingCatIds = new Set(tgt.categories.map((c) => String(c.id)));
    const existingIngIds = new Set(tgt.ingredients.map((i) => String(i.id)));
    const existingRecIds = new Set(tgt.recipes.map((r) => String(r.id)));
    const existingProdIds = new Set(tgt.products.map((p) => String(p.id)));

    const deleteOps: BatchOp[] = [];
    const writeOps: BatchOp[] = [];

    let categoriesWritten = 0;
    let ingredientsWritten = 0;
    let recipesWritten = 0;
    let productsWritten = 0;

    if (options.includeCatalog) {
      if (options.mode === 'overwrite') {
        for (const c of tgt.categories) {
          deleteOps.push({ type: 'delete', path: `stores/${target.id}/categories`, id: String(c.id) });
        }
        for (const i of tgt.ingredients) {
          deleteOps.push({ type: 'delete', path: `stores/${target.id}/ingredients`, id: String(i.id) });
        }
      }

      for (const c of src.categories) {
        const id = String(c.id);
        if (options.mode === 'merge_new_only' && existingCatIds.has(id)) continue;
        writeOps.push({
          type: 'set',
          path: `stores/${target.id}/categories`,
          id,
          data: {
            id,
            storeId: target.id,
            name: String(c.name || 'Categoria').slice(0, 100),
            description: String(c.description || '').slice(0, 300),
            alertThresholdPct: Math.min(500, Math.max(0.1, Number(c.alertThresholdPct || 5))),
            sortOrder: Math.max(0, Number(c.sortOrder || 0)),
            ownerId: target.ownerId,
            memberIds,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
        categoriesWritten++;
      }

      for (const i of src.ingredients) {
        const id = String(i.id);
        if (options.mode === 'merge_new_only' && existingIngIds.has(id)) continue;
        const prices = options.includeMonthlyPrices
          ? capMonthMap((i.prices as Record<string, number>) || {})
          : {};
        const baseCost =
          options.includeMonthlyPrices && i.baseCost !== null && Number(i.baseCost) > 0
            ? Number(i.baseCost)
            : null;
        writeOps.push({
          type: 'set',
          path: `stores/${target.id}/ingredients`,
          id,
          data: {
            id,
            storeId: target.id,
            sku: String(i.sku || id).slice(0, 40),
            name: String(i.name || 'Insumo').slice(0, 140),
            categoryId: String(i.categoryId || 'cat_01'),
            categoryName: String(i.categoryName || 'Geral').slice(0, 100),
            categorySortOrder: Math.max(0, Number(i.categorySortOrder || 0)),
            unit: String(i.unit || 'kg').slice(0, 20),
            supplier: String(i.supplier || '').slice(0, 140),
            packageSize: Math.max(0.01, Number(i.packageSize || 1)),
            baseCost,
            alertThresholdPct: Math.min(500, Math.max(0.1, Number(i.alertThresholdPct || 5))),
            prices,
            active: i.active !== false,
            sortOrder: Math.max(0, Number(i.sortOrder || 0)),
            ownerId: target.ownerId,
            memberIds,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
        ingredientsWritten++;
      }
    }

    if (options.includeRecipesAndCmv) {
      if (options.mode === 'overwrite') {
        for (const r of tgt.recipes) {
          deleteOps.push({ type: 'delete', path: `stores/${target.id}/recipes`, id: String(r.id) });
        }
        for (const p of tgt.products) {
          deleteOps.push({ type: 'delete', path: `stores/${target.id}/products`, id: String(p.id) });
        }
      }

      let repRecOrder = 1;
      for (const r of src.recipes) {
        const id = String(r.id);
        if (options.mode === 'merge_new_only' && existingRecIds.has(id)) continue;
        const recName = String(r.name || 'Receita').slice(0, 160);
        writeOps.push({
          type: 'set',
          path: `stores/${target.id}/recipes`,
          id,
          data: {
            id,
            storeId: target.id,
            name: recName,
            category: String(r.category || inferLegacyProductCategory(recName)).slice(0, 80),
            subcategory: String(r.subcategory || '').slice(0, 80),
            sortOrder: Math.max(0, Number(r.sortOrder || repRecOrder++)),
            yieldPortions: Math.max(1, Number(r.yieldPortions || 1)),
            prepMinutes: Math.max(0, Number(r.prepMinutes || 0)),
            laborOverhead: Math.max(0, Number(r.laborOverhead || 0)),
            notes: String(r.notes || '').slice(0, 500),
            items: Array.isArray(r.items) ? r.items.slice(0, 30) : [],
            ownerId: target.ownerId,
            memberIds,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
        recipesWritten++;
      }

      let repProdOrder = 1;
      for (const p of src.products) {
        const id = String(p.id);
        if (options.mode === 'merge_new_only' && existingProdIds.has(id)) continue;
        const prodName = String(p.name || 'Produto').slice(0, 160);
        writeOps.push({
          type: 'set',
          path: `stores/${target.id}/products`,
          id,
          data: {
            id,
            storeId: target.id,
            sku: String(p.sku || id).slice(0, 40),
            name: prodName,
            category: String(p.category || inferLegacyProductCategory(prodName)).slice(0, 80),
            subcategory: String(p.subcategory || '').slice(0, 80),
            sortOrder: Math.max(0, Number(p.sortOrder || repProdOrder++)),
            recipeId: p.recipeId ? String(p.recipeId) : null,
            sellingPrice: Math.max(0, Number(p.sellingPrice || 0)),
            packagingCost: Math.max(0, Number(p.packagingCost || 0)),
            targetMarginPct: Math.min(99, Math.max(1, Number(p.targetMarginPct || 55))),
            monthlyVolume: Math.max(0, Number(p.monthlyVolume || 0)),
            monthlyPrices: capMonthMap((p.monthlyPrices as Record<string, number>) || {}),
            monthlyManualCosts: capMonthMap((p.monthlyManualCosts as Record<string, number>) || {}),
            ownerId: target.ownerId,
            memberIds,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
        productsWritten++;
      }
    }

    if (deleteOps.length > 0) {
      await commitChunkedOps(deleteOps, OperationType.DELETE, `stores/${target.id}/replicate-clear`);
    }
    if (writeOps.length > 0) {
      await commitChunkedOps(writeOps, OperationType.WRITE, `stores/${target.id}/replicate-write`);
    }

    await writeStoreAuditLog(target, currentMaster, {
      tableName: 'stores',
      recordId: sourceStore.id,
      action: 'REPLICATE',
      summary: `Replicação (${options.mode === 'overwrite' ? 'Sobrescrever' : 'Somente novos'}) vinda de "${sourceStore.name}": ${categoriesWritten} categorias, ${ingredientsWritten} insumos, ${recipesWritten} receitas e ${productsWritten} produtos.`,
    });

    results.push({
      storeId: target.id,
      storeName: target.name,
      categoriesWritten,
      ingredientsWritten,
      recipesWritten,
      productsWritten,
    });
  }

  return results;
}

// ============================================================================
// 8. USER PROVISIONING (EMAIL & PASSWORD) & MEMBER SYNC (MASTER-ONLY)
// ============================================================================

async function syncStoreMembershipFs(
  currentMaster: AuthUser,
  store: StoreDoc,
  nextMemberIds: string[],
): Promise<void> {
  const safeMembers = Array.from(new Set<string>([store.ownerId, currentMaster.uid, ...nextMemberIds])).slice(
    0,
    50,
  );
  const ops: BatchOp[] = [
    {
      type: 'update',
      path: 'stores',
      id: store.id,
      data: {
        memberIds: safeMembers,
        updatedAt: serverTimestamp(),
      },
    },
  ];

  const f = where('memberIds', 'array-contains', currentMaster.uid);
  const updatableSubCols = [
    'categories',
    'ingredients',
    'pricingCostOverrides',
    'recipes',
    'products',
  ];
  for (const sub of updatableSubCols) {
    const snap = await getDocs(query(collection(db, `stores/${store.id}/${sub}`), f));
    for (const d of snap.docs) {
      ops.push({
        type: 'update',
        path: `stores/${store.id}/${sub}`,
        id: d.id,
        data: {
          memberIds: safeMembers,
          updatedAt: serverTimestamp(),
        },
      });
    }
  }

  // backupHistory allows updating memberIds only (no updatedAt)
  const bkpSnap = await getDocs(query(collection(db, `stores/${store.id}/backupHistory`), f));
  for (const d of bkpSnap.docs) {
    ops.push({
      type: 'update',
      path: `stores/${store.id}/backupHistory`,
      id: d.id,
      data: { memberIds: safeMembers },
    });
  }

  await commitChunkedOps(ops, OperationType.UPDATE, `stores/${store.id}/members`);
}

function computeDesiredStoreMembers(store: StoreDoc, users: AuthUser[], masterUid: string): string[] {
  const members = new Set<string>([store.ownerId, masterUid]);
  for (const u of users) {
    if (!u.active) continue;
    if (u.role === 'admin_master' || u.role === 'admin') {
      members.add(u.uid);
    } else if (u.role === 'franqueado' && u.assignedStoreIds.includes(store.id)) {
      members.add(u.uid);
    }
  }
  return Array.from(members).slice(0, 50);
}

export async function createUserAccountFs(
  currentMaster: AuthUser,
  allUsers: AuthUser[],
  allStores: StoreDoc[],
  payload: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
    assignedStoreIds: string[];
  },
): Promise<AuthUser> {
  const cleanEmail = payload.email.trim().toLowerCase();
  const cleanName = payload.name.trim().slice(0, 120);
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Informe um endereço de e-mail válido.');
  }
  if (!payload.password || payload.password.length < 6) {
    throw new Error('A senha provisória deve ter no mínimo 6 caracteres.');
  }

  const effectiveStores =
    payload.role === 'franqueado'
      ? payload.assignedStoreIds.filter((sid) => allStores.some((s) => s.id === sid))
      : allStores.map((s) => s.id);

  if (payload.role === 'franqueado' && effectiveStores.length === 0) {
    throw new Error('Selecione ao menos uma loja para o acesso de Franqueado.');
  }

  // 1. Provision user via secondary Firebase Auth app so Master stays signed in
  const secAuth = getProvisioningAuth();
  let newUid: string;
  try {
    const cred = await createUserWithEmailAndPassword(secAuth, cleanEmail, payload.password);
    newUid = cred.user.uid;
    try {
      await updateProfile(cred.user, { displayName: cleanName });
    } catch {
      // non-blocking
    }
    try {
      await sendEmailVerification(cred.user);
    } catch {
      // non-blocking
    }
    await signOut(secAuth);
  } catch (err) {
    const code = (err as { code?: string }).code || '';
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'O provedor E-mail/senha ainda não está ativado no Firebase Console. Ative em Authentication > Sign-in method > E-mail/senha e tente novamente.',
      );
    }
    if (code === 'auth/email-already-in-use') {
      throw new Error('Este e-mail já está cadastrado no Firebase Authentication.');
    }
    if (code === 'auth/weak-password') {
      throw new Error('Senha muito fraca. Utilize pelo menos 6 caracteres combinando letras e números.');
    }
    if (code === 'auth/invalid-email') {
      throw new Error('Formato de e-mail inválido.');
    }
    throw new Error((err as Error).message || 'Não foi possível criar a conta.');
  }

  // 2. Write profile & role markers using Master's primary Firestore session
  try {
    await setDoc(doc(db, 'users', newUid), {
      uid: newUid,
      name: cleanName,
      email: cleanEmail,
      role: payload.role,
      active: true,
      authMethod: 'password',
      assignedStoreIds: effectiveStores.slice(0, 30),
      workspaceOwnerId: currentMaster.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (payload.role === 'admin_master') {
      await setDoc(doc(db, 'masters', newUid), {
        uid: newUid,
        email: cleanEmail,
        grantedBy: currentMaster.uid,
        createdAt: serverTimestamp(),
      });
    }
    if (payload.role === 'admin_master' || payload.role === 'admin') {
      await setDoc(doc(db, 'admins', newUid), {
        uid: newUid,
        email: cleanEmail,
        grantedBy: currentMaster.uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${newUid}`);
  }

  const createdUser: AuthUser = {
    uid: newUid,
    name: cleanName,
    email: cleanEmail,
    role: payload.role,
    active: true,
    authMethod: 'password',
    assignedStoreIds: effectiveStores,
    workspaceOwnerId: currentMaster.uid,
    createdAt: new Date().toISOString(),
  };

  // 3. Propagate membership to target stores & their subcollections
  const nextUsers = [...allUsers.filter((u) => u.uid !== newUid), createdUser];
  const targetStores =
    payload.role === 'franqueado'
      ? allStores.filter((s) => effectiveStores.includes(s.id))
      : allStores;

  for (const store of targetStores) {
    const desired = computeDesiredStoreMembers(store, nextUsers, currentMaster.uid);
    await syncStoreMembershipFs(currentMaster, store, desired);
  }

  const logStore = allStores.find((s) => s.id === 'matriz') || allStores[0];
  if (logStore) {
    await writeStoreAuditLog(logStore, currentMaster, {
      tableName: 'users',
      recordId: newUid,
      action: 'USER',
      summary: `Novo acesso criado para "${cleanName}" (${cleanEmail}) como ${payload.role} em ${targetStores.length} loja(s).`,
    });
  }

  return createdUser;
}

export async function updateUserAccessFs(
  currentMaster: AuthUser,
  targetUser: AuthUser,
  allUsers: AuthUser[],
  allStores: StoreDoc[],
  patch: {
    name?: string;
    role?: UserRole;
    active?: boolean;
    assignedStoreIds?: string[];
  },
): Promise<void> {
  if (targetUser.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
    throw new Error('O Administrador Master principal não pode ter o papel rebaixado ou desativado.');
  }

  const nextRole = patch.role ?? targetUser.role;
  const nextActive = patch.active ?? targetUser.active;
  const nextName = (patch.name ?? targetUser.name).trim().slice(0, 120);
  const nextStores =
    nextRole === 'franqueado'
      ? (patch.assignedStoreIds ?? targetUser.assignedStoreIds).filter((sid) =>
          allStores.some((s) => s.id === sid),
        )
      : allStores.map((s) => s.id);

  try {
    await updateDoc(doc(db, 'users', targetUser.uid), {
      name: nextName,
      role: nextRole,
      active: nextActive,
      assignedStoreIds: nextStores.slice(0, 30),
      updatedAt: serverTimestamp(),
    });

    // Synchronize masters/{uid} and admins/{uid} markers
    const masterRef = doc(db, 'masters', targetUser.uid);
    const adminRef = doc(db, 'admins', targetUser.uid);
    const [mSnap, aSnap] = await Promise.all([getDoc(masterRef), getDoc(adminRef)]);

    if (nextActive && nextRole === 'admin_master') {
      if (!mSnap.exists()) {
        await setDoc(masterRef, {
          uid: targetUser.uid,
          email: targetUser.email,
          grantedBy: currentMaster.uid,
          createdAt: serverTimestamp(),
        });
      }
      if (!aSnap.exists()) {
        await setDoc(adminRef, {
          uid: targetUser.uid,
          email: targetUser.email,
          grantedBy: currentMaster.uid,
          createdAt: serverTimestamp(),
        });
      }
    } else if (nextActive && nextRole === 'admin') {
      if (mSnap.exists()) await deleteDoc(masterRef);
      if (!aSnap.exists()) {
        await setDoc(adminRef, {
          uid: targetUser.uid,
          email: targetUser.email,
          grantedBy: currentMaster.uid,
          createdAt: serverTimestamp(),
        });
      }
    } else {
      if (mSnap.exists()) await deleteDoc(masterRef);
      if (aSnap.exists()) await deleteDoc(adminRef);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`);
  }

  const updatedUser: AuthUser = {
    ...targetUser,
    name: nextName,
    role: nextRole,
    active: nextActive,
    assignedStoreIds: nextStores,
  };
  const nextUsers = allUsers.map((u) => (u.uid === targetUser.uid ? updatedUser : u));

  for (const store of allStores) {
    const hadAccess = store.memberIds.includes(targetUser.uid);
    const desired = computeDesiredStoreMembers(store, nextUsers, currentMaster.uid);
    const willHaveAccess = desired.includes(targetUser.uid);
    if (hadAccess !== willHaveAccess) {
      await syncStoreMembershipFs(currentMaster, store, desired);
    }
  }

  const logStore = allStores.find((s) => s.id === 'matriz') || allStores[0];
  if (logStore) {
    await writeStoreAuditLog(logStore, currentMaster, {
      tableName: 'users',
      recordId: targetUser.uid,
      action: 'USER',
      summary: `Permissões de "${nextName}" (${targetUser.email}) atualizadas: perfil ${nextRole}, status ${
        nextActive ? 'Ativo' : 'Desativado'
      }, ${nextStores.length} loja(s).`,
    });
  }
}

export async function sendUserPasswordResetFs(email: string): Promise<void> {
  try {
    await sendPasswordResetEmail(auth, email.trim().toLowerCase());
  } catch (err) {
    const code = (err as { code?: string }).code || '';
    if (code === 'auth/user-not-found') {
      throw new Error('Este e-mail não possui conta ativa no Firebase Authentication.');
    }
    if (code === 'auth/invalid-email') {
      throw new Error('Formato de e-mail inválido.');
    }
    if (code === 'auth/too-many-requests') {
      throw new Error('Muitas solicitações seguidas. Aguarde alguns minutos antes de reenviar.');
    }
    throw new Error((err as Error).message || 'Não foi possível enviar o e-mail de redefinição.');
  }
}

export async function updateTargetUserPasswordFs(
  currentMaster: AuthUser,
  targetUser: AuthUser,
  allStores: StoreDoc[],
  params: {
    currentPassword: string;
    newPassword: string;
  },
): Promise<void> {
  if (currentMaster.role !== 'admin_master') {
    throw new Error('Apenas o Administrador Master pode alterar senhas de outros usuários.');
  }
  const currentPassword = params.currentPassword;
  const newPassword = params.newPassword;
  if (!currentPassword) {
    throw new Error('Informe a senha atual do usuário para confirmar a alteração.');
  }
  if (!newPassword || newPassword.length < 6) {
    throw new Error('A nova senha deve ter no mínimo 6 caracteres.');
  }

  const targetEmail = targetUser.email.trim().toLowerCase();
  const currentSessionEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  const isSelf =
    targetUser.uid === auth.currentUser?.uid ||
    (currentSessionEmail.length > 0 && targetEmail === currentSessionEmail);

  if (isSelf) {
    await linkOrUpdateOwnPasswordFs({ currentPassword, newPassword });
  } else {
    const secAuth = getProvisioningAuth();
    try {
      const cred = await signInWithEmailAndPassword(secAuth, targetEmail, currentPassword);
      await updatePassword(cred.user, newPassword);
    } catch (err) {
      const code = (err as { code?: string }).code || '';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        throw new Error('A senha atual informada para este usuário está incorreta.');
      }
      if (code === 'auth/user-not-found') {
        throw new Error('Usuário não encontrado no Firebase Authentication.');
      }
      if (code === 'auth/user-disabled') {
        throw new Error('Esta conta está desativada no Firebase Authentication.');
      }
      if (code === 'auth/weak-password') {
        throw new Error('Nova senha muito fraca. Utilize ao menos 6 caracteres combinando letras e números.');
      }
      if (code === 'auth/too-many-requests') {
        throw new Error('Muitas tentativas seguidas. Aguarde alguns minutos ou envie o link por e-mail.');
      }
      if (code === 'auth/operation-not-allowed') {
        throw new Error('O provedor E-mail/senha não está ativado no Firebase Authentication.');
      }
      throw new Error((err as Error).message || 'Não foi possível alterar a senha do usuário.');
    } finally {
      await signOut(secAuth).catch(() => {
        // ignore cleanup signOut errors
      });
    }
  }

  const logStore = allStores.find((s) => s.id === 'matriz') || allStores[0];
  if (logStore) {
    await writeStoreAuditLog(logStore, currentMaster, {
      tableName: 'users',
      recordId: targetUser.uid,
      action: 'USER',
      summary: `Senha de acesso atualizada pelo Administrador Master para "${targetUser.name}" (${targetEmail}).`,
    });
  }
}

export function getCurrentAuthProviders(): { hasGoogle: boolean; hasPassword: boolean } {
  const providers = auth.currentUser?.providerData.map((p) => p.providerId) || [];
  return {
    hasGoogle: providers.includes('google.com'),
    hasPassword: providers.includes('password'),
  };
}

export async function linkOrUpdateOwnPasswordFs(params: {
  currentPassword?: string;
  newPassword: string;
}): Promise<'linked' | 'updated'> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.email) {
    throw new Error('Nenhuma sessão autenticada encontrada.');
  }
  const cleanPass = params.newPassword;
  if (!cleanPass || cleanPass.length < 6) {
    throw new Error('A nova senha deve ter no mínimo 6 caracteres.');
  }

  const hasPassword = fbUser.providerData.some((p) => p.providerId === 'password');

  if (!hasPassword) {
    const cred = EmailAuthProvider.credential(fbUser.email, cleanPass);
    try {
      await linkWithCredential(fbUser, cred);
    } catch (err) {
      const code = (err as { code?: string }).code || '';
      if (code === 'auth/requires-recent-login') {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ login_hint: fbUser.email });
        await reauthenticateWithPopup(fbUser, provider);
        await linkWithCredential(fbUser, cred);
      } else if (code === 'auth/operation-not-allowed') {
        throw new Error(
          'Ative "E-mail/senha" no Firebase Console (Authentication → Sign-in method) para habilitar login com senha.',
        );
      } else if (code === 'auth/weak-password') {
        throw new Error('Senha fraca. Combine letras, números ou símbolos (mínimo 6 caracteres).');
      } else {
        throw new Error((err as Error).message || 'Não foi possível vincular a senha à sua conta.');
      }
    }
    return 'linked';
  }

  if (!params.currentPassword) {
    throw new Error('Informe sua senha atual para alterá-la.');
  }
  const currentCred = EmailAuthProvider.credential(fbUser.email, params.currentPassword);
  try {
    await reauthenticateWithCredential(fbUser, currentCred);
    await updatePassword(fbUser, cleanPass);
  } catch (err) {
    const code = (err as { code?: string }).code || '';
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      throw new Error('A senha atual informada está incorreta.');
    }
    if (code === 'auth/weak-password') {
      throw new Error('Nova senha muito fraca. Utilize ao menos 6 caracteres combinando letras e números.');
    }
    throw new Error((err as Error).message || 'Não foi possível atualizar sua senha.');
  }
  return 'updated';
}

// ============================================================================
// 9. FATURAMENTO MODULE (MASTER-ONLY, SEPARATE REVENUE STORES & ENTRIES)
// ============================================================================

export function subscribeRevenueData(
  currentUser: AuthUser,
  onData: (payload: {
    stores: FsRevenueStoreDoc[];
    entries: FsRevenueEntryDoc[];
    ready: boolean;
  }) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  if (currentUser.role !== 'admin_master') {
    onData({ stores: [], entries: [], ready: true });
    return () => {};
  }

  let stores: FsRevenueStoreDoc[] = [];
  let entries: FsRevenueEntryDoc[] = [];
  let storesReady = false;
  let entriesReady = false;

  const emit = () => {
    onData({
      stores,
      entries,
      ready: storesReady && entriesReady,
    });
  };

  const unsubStores = onSnapshot(
    collection(db, 'revenueStores'),
    (snap) => {
      stores = snap.docs
        .map((d) => {
          const x = d.data();
          const cls = x.classification;
          const st = x.status;
          return {
            id: String(x.id || d.id),
            name: String(x.name || ''),
            classification: (cls === 'matriz' || cls === 'filial' || cls === 'franquia'
              ? cls
              : 'filial') as RevenueStoreClassification,
            status: (st === 'encerrada' ? 'encerrada' : 'ativa') as RevenueStoreStatus,
            closedYear:
              typeof x.closedYear === 'number' && Number.isFinite(x.closedYear)
                ? x.closedYear
                : null,
            notes: String(x.notes || ''),
            sortOrder: Number(x.sortOrder || 0),
            ownerId: String(x.ownerId || ''),
            createdAt: timestampToIso(x.createdAt),
            updatedAt: timestampToIso(x.updatedAt),
          };
        })
        .sort((a, b) =>
          a.sortOrder !== b.sortOrder
            ? a.sortOrder - b.sortOrder
            : a.name.localeCompare(b.name, 'pt-BR'),
        );
      storesReady = true;
      emit();
    },
    (err) => onError(err),
  );

  const unsubEntries = onSnapshot(
    collection(db, 'revenueEntries'),
    (snap) => {
      entries = snap.docs
        .map((d) => {
          const x = d.data();
          const year = Number(x.year || 2025);
          const monthNum = Number(x.monthNum || 1);
          return {
            id: String(x.id || d.id),
            year,
            monthNum,
            yearMonth: String(x.yearMonth || makeYearMonthKey(year, monthNum)),
            storeId: String(x.storeId || ''),
            storeName: String(x.storeName || ''),
            ifoodRevenue: Number(x.ifoodRevenue || 0),
            ifoodOrders: Number(x.ifoodOrders || 0),
            storeRevenue: Number(x.storeRevenue || 0),
            storeOrders: Number(x.storeOrders || 0),
            ownerId: String(x.ownerId || ''),
            updatedByEmail: String(x.updatedByEmail || ''),
            createdAt: timestampToIso(x.createdAt),
            updatedAt: timestampToIso(x.updatedAt),
          };
        })
        .sort((a, b) =>
          a.year !== b.year
            ? b.year - a.year
            : a.monthNum !== b.monthNum
              ? b.monthNum - a.monthNum
              : a.storeName.localeCompare(b.storeName, 'pt-BR'),
        );
      entriesReady = true;
      emit();
    },
    (err) => onError(err),
  );

  return () => {
    unsubStores();
    unsubEntries();
  };
}

export async function seedInitialRevenueDataFs(currentMaster: AuthUser): Promise<{
  seeded: boolean;
  storeCount: number;
  entryCount: number;
}> {
  if (currentMaster.role !== 'admin_master') {
    return { seeded: false, storeCount: 0, entryCount: 0 };
  }

  try {
    const [existingStoresSnap, existingEntriesSnap] = await Promise.all([
      getDocs(collection(db, 'revenueStores')),
      getDocs(collection(db, 'revenueEntries')),
    ]);

    const ops: BatchOp[] = [];
    let storeCount = 0;
    let entryCount = 0;

    if (existingStoresSnap.empty) {
      for (const s of REVENUE_STORE_SEEDS) {
        ops.push({
          type: 'set',
          path: 'revenueStores',
          id: s.id,
          data: {
            id: s.id,
            name: s.name,
            classification: s.classification,
            status: s.status,
            closedYear: s.closedYear,
            notes: s.notes,
            sortOrder: s.sortOrder,
            ownerId: currentMaster.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
        storeCount++;
      }
    }

    if (existingEntriesSnap.empty) {
      const email = getSessionEmail(currentMaster.email).slice(0, 200);
      for (const e of REVENUE_ENTRY_SEEDS) {
        ops.push({
          type: 'set',
          path: 'revenueEntries',
          id: e.id,
          data: {
            id: e.id,
            year: e.year,
            monthNum: e.monthNum,
            yearMonth: e.yearMonth,
            storeId: e.storeId,
            storeName: e.storeName,
            ifoodRevenue: e.ifoodRevenue,
            ifoodOrders: e.ifoodOrders,
            storeRevenue: e.storeRevenue,
            storeOrders: e.storeOrders,
            ownerId: currentMaster.uid,
            updatedByEmail: email,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
        entryCount++;
      }
    }

    if (ops.length === 0) {
      return { seeded: false, storeCount: 0, entryCount: 0 };
    }

    await commitChunkedOps(ops, OperationType.WRITE, 'revenue/seed');
    return { seeded: true, storeCount, entryCount };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'revenue/seed');
  }
}

export async function createRevenueStoreFs(
  currentMaster: AuthUser,
  existingStores: FsRevenueStoreDoc[],
  payload: {
    name: string;
    classification: RevenueStoreClassification;
    status: RevenueStoreStatus;
    closedYear: number | null;
    notes: string;
  },
): Promise<FsRevenueStoreDoc> {
  const cleanName = payload.name.trim().slice(0, 80);
  if (!cleanName) {
    throw new Error('Informe o nome da loja de faturamento.');
  }
  const dup = existingStores.some(
    (s) => s.name.trim().toLowerCase() === cleanName.toLowerCase(),
  );
  if (dup) {
    throw new Error(`Já existe uma loja de faturamento chamada "${cleanName}".`);
  }

  let baseId = `rev_${sanitizeId(cleanName, 'loja').toLowerCase()}`.slice(0, 80);
  if (existingStores.some((s) => s.id === baseId)) {
    baseId = `${baseId}_${Date.now().toString(36).slice(-4)}`.slice(0, 80);
  }
  const maxOrder = existingStores.reduce((m, s) => Math.max(m, s.sortOrder), 0);
  const closedYear =
    payload.status === 'encerrada'
      ? payload.closedYear && payload.closedYear >= 2000 && payload.closedYear <= 2100
        ? Math.round(payload.closedYear)
        : new Date().getFullYear()
      : null;

  const data = {
    id: baseId,
    name: cleanName,
    classification: payload.classification,
    status: payload.status,
    closedYear,
    notes: payload.notes.trim().slice(0, 240),
    sortOrder: maxOrder + 1,
    ownerId: currentMaster.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'revenueStores', baseId), data);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `revenueStores/${baseId}`);
  }

  return {
    id: baseId,
    name: cleanName,
    classification: payload.classification,
    status: payload.status,
    closedYear,
    notes: data.notes,
    sortOrder: maxOrder + 1,
    ownerId: currentMaster.uid,
    createdAt: new Date().toISOString(),
  };
}

export async function updateRevenueStoreFs(
  store: FsRevenueStoreDoc,
  existingEntries: FsRevenueEntryDoc[],
  patch: {
    name: string;
    classification: RevenueStoreClassification;
    status: RevenueStoreStatus;
    closedYear: number | null;
    notes: string;
  },
): Promise<void> {
  const cleanName = patch.name.trim().slice(0, 80);
  if (!cleanName) {
    throw new Error('Informe o nome da loja.');
  }
  const closedYear =
    patch.status === 'encerrada'
      ? patch.closedYear && patch.closedYear >= 2000 && patch.closedYear <= 2100
        ? Math.round(patch.closedYear)
        : new Date().getFullYear()
      : null;

  const ops: BatchOp[] = [
    {
      type: 'update',
      path: 'revenueStores',
      id: store.id,
      data: {
        name: cleanName,
        classification: patch.classification,
        status: patch.status,
        closedYear,
        notes: patch.notes.trim().slice(0, 240),
        updatedAt: serverTimestamp(),
      },
    },
  ];

  if (cleanName !== store.name) {
    for (const e of existingEntries) {
      if (e.storeId === store.id && e.storeName !== cleanName) {
        ops.push({
          type: 'update',
          path: 'revenueEntries',
          id: e.id,
          data: {
            storeName: cleanName,
            updatedAt: serverTimestamp(),
          },
        });
      }
    }
  }

  await commitChunkedOps(ops, OperationType.UPDATE, `revenueStores/${store.id}`);
}

export async function deleteRevenueStoreFs(
  store: FsRevenueStoreDoc,
  existingEntries: FsRevenueEntryDoc[],
): Promise<void> {
  const ops: BatchOp[] = existingEntries
    .filter((e) => e.storeId === store.id)
    .map((e) => ({
      type: 'delete',
      path: 'revenueEntries',
      id: e.id,
    }));

  ops.push({
    type: 'delete',
    path: 'revenueStores',
    id: store.id,
  });

  await commitChunkedOps(ops, OperationType.DELETE, `revenueStores/${store.id}`);
}

export async function upsertRevenueEntryFs(
  currentMaster: AuthUser,
  stores: FsRevenueStoreDoc[],
  payload: {
    year: number;
    monthNum: number;
    storeId: string;
    ifoodRevenue: number;
    ifoodOrders: number;
    storeRevenue: number;
    storeOrders: number;
    existingEntries?: FsRevenueEntryDoc[];
  },
): Promise<void> {
  const store = stores.find((s) => s.id === payload.storeId);
  if (!store) {
    throw new Error('Selecione uma loja válida.');
  }
  const year = Math.round(payload.year);
  const monthNum = Math.round(payload.monthNum);
  if (year < 2000 || year > 2100 || monthNum < 1 || monthNum > 12) {
    throw new Error('Informe um ano e mês válidos.');
  }

  const ifoodRevenue = Math.max(0, Number((payload.ifoodRevenue || 0).toFixed(2)));
  const ifoodOrders = Math.max(0, Math.round(payload.ifoodOrders || 0));
  const storeRevenue = Math.max(0, Number((payload.storeRevenue || 0).toFixed(2)));
  const storeOrders = Math.max(0, Math.round(payload.storeOrders || 0));

  const existing = payload.existingEntries?.find(
    (e) => e.year === year && e.monthNum === monthNum && e.storeId === store.id,
  );
  const id = existing?.id || makeRevenueEntryId(year, monthNum, store.id);
  const email = getSessionEmail(currentMaster.email).slice(0, 200);
  const ref = doc(db, 'revenueEntries', id);

  try {
    const existsOnServer = existing ? true : (await getDoc(ref)).exists();
    if (existsOnServer) {
      await updateDoc(ref, {
        storeName: store.name,
        ifoodRevenue,
        ifoodOrders,
        storeRevenue,
        storeOrders,
        updatedByEmail: email,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id,
        year,
        monthNum,
        yearMonth: makeYearMonthKey(year, monthNum),
        storeId: store.id,
        storeName: store.name,
        ifoodRevenue,
        ifoodOrders,
        storeRevenue,
        storeOrders,
        ownerId: currentMaster.uid,
        updatedByEmail: email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `revenueEntries/${id}`);
  }
}

export async function deleteRevenueEntryFs(entryId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'revenueEntries', entryId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `revenueEntries/${entryId}`);
  }
}

export async function importRevenueBatchFs(
  currentMaster: AuthUser,
  existingStores: FsRevenueStoreDoc[],
  existingEntries: FsRevenueEntryDoc[],
  rows: ParsedRevenueImportRow[],
  newStoresToCreate: Array<{
    name: string;
    classification: RevenueStoreClassification;
    status: RevenueStoreStatus;
  }>,
): Promise<{ storesCreated: number; entriesUpdated: number; entriesCreated: number }> {
  const ops: BatchOp[] = [];
  const email = getSessionEmail(currentMaster.email).slice(0, 200);
  const storeByNorm = new Map<string, { id: string; name: string }>();

  for (const s of existingStores) {
    storeByNorm.set(s.name.trim().toLowerCase(), { id: s.id, name: s.name });
  }

  let nextSort = existingStores.reduce((m, s) => Math.max(m, s.sortOrder), 0);
  let storesCreated = 0;

  for (const ns of newStoresToCreate) {
    const cleanName = ns.name.trim().slice(0, 80);
    if (!cleanName || storeByNorm.has(cleanName.toLowerCase())) continue;
    nextSort++;
    let id = `rev_${sanitizeId(cleanName, 'loja').toLowerCase()}`.slice(0, 80);
    if (
      existingStores.some((s) => s.id === id) ||
      Array.from(storeByNorm.values()).some((v) => v.id === id)
    ) {
      id = `${id}_${nextSort}`.slice(0, 80);
    }
    storeByNorm.set(cleanName.toLowerCase(), { id, name: cleanName });
    ops.push({
      type: 'set',
      path: 'revenueStores',
      id,
      data: {
        id,
        name: cleanName,
        classification: ns.classification,
        status: ns.status,
        closedYear: ns.status === 'encerrada' ? new Date().getFullYear() : null,
        notes: 'Criada via importação Excel',
        sortOrder: nextSort,
        ownerId: currentMaster.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
    storesCreated++;
  }

  const existingByKey = new Map<string, FsRevenueEntryDoc>();
  for (const e of existingEntries) {
    existingByKey.set(`${e.year}::${e.monthNum}::${e.storeId}`, e);
  }

  let entriesUpdated = 0;
  let entriesCreated = 0;

  for (const row of rows) {
    const resolved =
      (row.matchedStoreId
        ? existingStores.find((s) => s.id === row.matchedStoreId)
        : null) || storeByNorm.get(row.storeName.trim().toLowerCase());
    if (!resolved) continue;

    const existing = existingByKey.get(`${row.year}::${row.monthNum}::${resolved.id}`);
    const ifoodRevenue = Math.max(0, Number(row.ifoodRevenue.toFixed(2)));
    const ifoodOrders = Math.max(0, Math.round(row.ifoodOrders));
    const storeRevenue = Math.max(0, Number(row.storeRevenue.toFixed(2)));
    const storeOrders = Math.max(0, Math.round(row.storeOrders));

    if (existing) {
      ops.push({
        type: 'update',
        path: 'revenueEntries',
        id: existing.id,
        data: {
          storeName: resolved.name,
          ifoodRevenue,
          ifoodOrders,
          storeRevenue,
          storeOrders,
          updatedByEmail: email,
          updatedAt: serverTimestamp(),
        },
      });
      entriesUpdated++;
    } else {
      const id = makeRevenueEntryId(row.year, row.monthNum, resolved.id);
      ops.push({
        type: 'set',
        path: 'revenueEntries',
        id,
        data: {
          id,
          year: row.year,
          monthNum: row.monthNum,
          yearMonth: row.yearMonth,
          storeId: resolved.id,
          storeName: resolved.name,
          ifoodRevenue,
          ifoodOrders,
          storeRevenue,
          storeOrders,
          ownerId: currentMaster.uid,
          updatedByEmail: email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
      entriesCreated++;
    }
  }

  if (ops.length > 0) {
    await commitChunkedOps(ops, OperationType.WRITE, 'revenueEntries/import');
  }

  return { storesCreated, entriesUpdated, entriesCreated };
}


