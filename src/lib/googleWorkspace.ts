import {
  signInWithPopup,
  signOut,
  GoogleAuthProvider,
  type User,
} from 'firebase/auth';
import { auth } from './firebase';

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets.readonly',
  'https://www.googleapis.com/auth/drive.file',
];

export const DEFAULT_SPREADSHEET_ID = '14hxGIsm7Mj7F8FvMggZvYA6qjBLOpNV0v_mR012Y3CE';
export const DEFAULT_SPREADSHEET_GID = 202483147;

// Strictly in-memory OAuth access token cache (never localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
const tokenListeners = new Set<(token: string | null) => void>();

function setInMemoryToken(token: string | null): void {
  cachedAccessToken = token;
  tokenListeners.forEach((cb) => cb(token));
}

export function subscribeWorkspaceToken(cb: (token: string | null) => void): () => void {
  tokenListeners.add(cb);
  cb(cachedAccessToken);
  return () => {
    tokenListeners.delete(cb);
  };
}

export function getGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

/**
 * Standard Google Sign-In for Firebase Authentication (CustoBase app login).
 */
export async function signInWithGoogle(includeWorkspaceScopes = false): Promise<{
  user: User;
  accessToken: string | null;
}> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  if (includeWorkspaceScopes) {
    for (const scope of SCOPES) {
      provider.addScope(scope);
    }
  }
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = includeWorkspaceScopes ? credential?.accessToken ?? null : null;
  if (token) {
    setInMemoryToken(token);
  }
  return { user: result.user, accessToken: token };
}

/**
 * Grants Google Sheets + Google Drive OAuth scopes (in-memory token only).
 */
export async function connectGoogleWorkspace(): Promise<{
  user: User;
  accessToken: string;
}> {
  const provider = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    provider.addScope(scope);
  }
  if (auth.currentUser?.email) {
    provider.setCustomParameters({ login_hint: auth.currentUser.email });
  }
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Não foi possível obter a credencial de acesso do Google Workspace.');
  }
  setInMemoryToken(credential.accessToken);
  return { user: result.user, accessToken: credential.accessToken };
}

export function disconnectGoogleWorkspace(): void {
  setInMemoryToken(null);
}

export async function signOutFirebase(): Promise<void> {
  setInMemoryToken(null);
  await signOut(auth);
}

export function extractSpreadsheetInfo(input: string): { spreadsheetId: string; gid: number | null } {
  const idMatch = input.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  const gidMatch = input.match(/[?#&]gid=(\d+)/);
  const spreadsheetId = idMatch ? idMatch[1] : input.trim();
  const gid = gidMatch ? Number(gidMatch[1]) : null;
  return { spreadsheetId, gid };
}

export interface SheetTabMeta {
  sheetId: number;
  title: string;
  rowCount: number;
  columnCount: number;
}

export interface ParsedImportIngredient {
  sku?: string;
  name: string;
  category: string;
  unit: string;
  supplier: string;
  packageSize: number;
  alertThresholdPct: number;
  prices: Record<string, number>;
}

export interface ParsedImportProduct {
  sku?: string;
  name: string;
  sellingPrice: number;
  packagingCost: number;
  targetMarginPct: number;
}

export async function fetchSpreadsheetMetadata(
  spreadsheetId: string,
  accessToken: string,
): Promise<{ title: string; tabs: SheetTabMeta[] }> {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || `Falha ao ler metadados da planilha (HTTP ${res.status})`);
  }
  const json = await res.json();
  const tabs: SheetTabMeta[] = (json.sheets || []).map(
    (s: { properties: { sheetId: number; title: string; gridProperties?: { rowCount?: number; columnCount?: number } } }) => ({
      sheetId: s.properties.sheetId,
      title: s.properties.title,
      rowCount: s.properties.gridProperties?.rowCount ?? 0,
      columnCount: s.properties.gridProperties?.columnCount ?? 0,
    }),
  );
  return { title: json.properties?.title || 'Planilha Google Sheets', tabs };
}

export async function fetchSheetValues(
  spreadsheetId: string,
  sheetTitle: string,
  accessToken: string,
): Promise<string[][]> {
  const range = encodeURIComponent(`'${sheetTitle.replace(/'/g, "''")}'!A1:Z500`);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || `Falha ao ler aba "${sheetTitle}" (HTTP ${res.status})`);
  }
  const json = await res.json();
  return (json.values || []) as string[][];
}

function parseBrazilianNumber(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (typeof raw !== 'string') return 0;
  const cleaned = raw
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .replace(/%/g, '');
  if (!cleaned) return 0;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    return Number(cleaned.replace(/\./g, '').replace(',', '.')) || 0;
  }
  if (cleaned.includes(',')) {
    return Number(cleaned.replace(',', '.')) || 0;
  }
  return Number(cleaned) || 0;
}

const MONTH_MAP: Record<string, string> = {
  jan: '01', janeiro: '01',
  fev: '02', fevereiro: '02', feb: '02',
  mar: '03', marco: '03', 'março': '03',
  abr: '04', abril: '04', apr: '04',
  mai: '05', maio: '05', may: '05',
  jun: '06', junho: '06',
  jul: '07', julho: '07',
  ago: '08', agosto: '08', aug: '08',
  set: '09', setembro: '09', sep: '09',
  out: '10', outubro: '10', oct: '10',
  nov: '11', novembro: '11',
  dez: '12', dezembro: '12', dec: '12',
};

function detectYearMonth(header: string): string | null {
  const h = header.trim().toLowerCase();
  const iso = h.match(/(202[5-9])[-/](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}`;
  const br = h.match(/(\d{1,2})[-/](202[5-9])/);
  if (br) return `${br[2]}-${br[1].padStart(2, '0')}`;
  for (const [key, mm] of Object.entries(MONTH_MAP)) {
    if (h.startsWith(key)) {
      const yrMatch = h.match(/20?(2[5-9])/);
      const yr = yrMatch ? `20${yrMatch[1]}` : mm === '12' ? '2025' : '2026';
      return `${yr}-${mm}`;
    }
  }
  return null;
}

export function parseGridToDomain(
  rows: (string | number)[][],
  defaultYearMonth = '2026-11',
): { ingredients: ParsedImportIngredient[]; products: ParsedImportProduct[]; detectedColumns: string[] } {
  if (!rows || rows.length < 2) {
    return { ingredients: [], products: [], detectedColumns: [] };
  }

  let headerIdx = 0;
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const joined = rows[i].map((c) => String(c || '').toLowerCase()).join(' ');
    if (
      /ingrediente|insumo|item|descri|produto|material|nome/.test(joined) &&
      /custo|pre[çc]o|valor|unit|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez|202/.test(joined)
    ) {
      headerIdx = i;
      break;
    }
  }

  const headers = rows[headerIdx].map((h) => String(h || '').trim());
  const lowerHeaders = headers.map((h) => h.toLowerCase());

  const nameCol = lowerHeaders.findIndex((h) => /ingrediente|insumo|descri|item|material|nome|produto/.test(h));
  const skuCol = lowerHeaders.findIndex((h) => /sku|c[óo]d|codigo/.test(h));
  const catCol = lowerHeaders.findIndex((h) => /categ|grupo|se[çc][ãa]o|tipo/.test(h));
  const unitCol = lowerHeaders.findIndex((h) => /unid|^un$|^und$|medida/.test(h));
  const supplierCol = lowerHeaders.findIndex((h) => /fornec|marca|origem/.test(h));
  const packCol = lowerHeaders.findIndex((h) => /embal|peso|qtd|quant|volume/.test(h));
  const priceCol = lowerHeaders.findIndex((h) => /custo|pre[çc]o|valor|r\$|unit[áa]rio/.test(h));
  const sellPriceCol = lowerHeaders.findIndex((h) => /venda|card[áa]pio|pvp/.test(h));

  const monthCols: Array<{ idx: number; ym: string }> = [];
  headers.forEach((h, idx) => {
    const ym = detectYearMonth(h);
    if (ym) monthCols.push({ idx, ym });
  });

  const effectiveNameCol = nameCol >= 0 ? nameCol : 0;
  const ingredients: ParsedImportIngredient[] = [];
  const products: ParsedImportProduct[] = [];
  let currentSectionCategory = 'Ingredientes Oficiais';

  // Check if row above header is a category banner (e.g., "Proteínas")
  if (headerIdx > 0) {
    const above = String(rows[headerIdx - 1]?.[effectiveNameCol] ?? '').trim();
    if (above.length >= 3 && !/custo|ingrediente/i.test(above)) {
      currentSectionCategory = above;
    }
  }

  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.length === 0) continue;
    const rawName = String(row[effectiveNameCol] ?? '').trim();
    if (!rawName || rawName.length < 2) continue;

    // Detect repeated sub-headers or section titles (e.g., "Queijos" followed by "Ingredientes | Custo base")
    if (/^ingredientes?$/i.test(rawName)) continue;
    const nonEmptyCells = row.filter((c) => String(c ?? '').trim() !== '');
    if (nonEmptyCells.length === 1 && parseBrazilianNumber(rawName) === 0 && !/^total\b/i.test(rawName)) {
      currentSectionCategory = rawName.slice(0, 100);
      continue;
    }
    if (/^total\b/i.test(rawName) && !/kit b[áa]sico/i.test(rawName)) continue;

    const prices: Record<string, number> = {};
    for (const mc of monthCols) {
      const val = parseBrazilianNumber(row[mc.idx]);
      if (val > 0) prices[mc.ym] = val;
    }

    if (Object.keys(prices).length === 0 && priceCol >= 0) {
      const singleVal = parseBrazilianNumber(row[priceCol]);
      if (singleVal > 0) prices[defaultYearMonth] = singleVal;
    }

    if (Object.keys(prices).length === 0) {
      for (let c = 0; c < row.length; c++) {
        if (c === effectiveNameCol || c === skuCol || c === packCol) continue;
        const val = parseBrazilianNumber(row[c]);
        if (val > 0) {
          prices[defaultYearMonth] = val;
          break;
        }
      }
    }

    if (sellPriceCol >= 0) {
      const sp = parseBrazilianNumber(row[sellPriceCol]);
      if (sp > 0) {
        products.push({
          sku: skuCol >= 0 ? String(row[skuCol] || '').trim().slice(0, 40) : undefined,
          name: rawName.slice(0, 160),
          sellingPrice: sp,
          packagingCost: 0,
          targetMarginPct: 55,
        });
      }
    }

    if (Object.keys(prices).length > 0) {
      ingredients.push({
        sku: skuCol >= 0 ? String(row[skuCol] || '').trim().slice(0, 40) : undefined,
        name: rawName.slice(0, 140),
        category:
          catCol >= 0 && row[catCol]
            ? String(row[catCol]).trim().slice(0, 100)
            : currentSectionCategory,
        unit: unitCol >= 0 && row[unitCol] ? String(row[unitCol]).trim().slice(0, 20) : 'kg',
        supplier:
          supplierCol >= 0 && row[supplierCol]
            ? String(row[supplierCol]).trim().slice(0, 140)
            : 'Planilha Oficial',
        packageSize: packCol >= 0 ? parseBrazilianNumber(row[packCol]) || 1 : 1,
        alertThresholdPct: 5,
        prices,
      });
    }
  }

  return { ingredients, products, detectedColumns: headers.filter(Boolean) };
}

// ---------------------- GOOGLE DRIVE BACKUP API (drive.file) ----------------------
export interface DriveBackupFile {
  id: string;
  name: string;
  size?: string;
  modifiedTime: string;
}

export async function uploadBackupToDrive(
  filename: string,
  jsonContent: string,
  accessToken: string,
): Promise<DriveBackupFile> {
  const metadata = {
    name: filename,
    mimeType: 'application/json',
    description: 'Backup CustoBase Cloud Firestore Snapshot',
  };
  const boundary = 'custobase_drive_boundary_2026';
  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${jsonContent}\r\n` +
    `--${boundary}--`;

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,modifiedTime',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    },
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || `Erro ao enviar backup ao Google Drive (HTTP ${res.status})`);
  }
  return (await res.json()) as DriveBackupFile;
}

export async function listDriveBackups(accessToken: string): Promise<DriveBackupFile[]> {
  const q = encodeURIComponent("name contains 'CustoBase_Backup_' and trashed = false");
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime desc&fields=files(id,name,size,modifiedTime)&pageSize=20`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || `Erro ao listar backups do Google Drive (HTTP ${res.status})`);
  }
  const json = await res.json();
  return (json.files || []) as DriveBackupFile[];
}

export async function downloadDriveBackup(
  fileId: string,
  accessToken: string,
): Promise<Record<string, unknown>> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) {
    throw new Error(`Erro ao baixar backup do Google Drive (HTTP ${res.status})`);
  }
  return (await res.json()) as Record<string, unknown>;
}
