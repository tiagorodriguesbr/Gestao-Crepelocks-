import { findOfficialRecipeId } from './technicalSheetsCatalog';

export interface MenuCategoryTabDef {
  id: string;
  label: string;
  shortLabel: string;
  skuPrefix: string;
  defaultPackaging: number;
  defaultTargetMargin: number;
  hasSubcategories?: boolean;
}

export interface OfficialMenuProductSeed {
  id: string;
  sku: string;
  name: string;
  category: string;
  subcategory: string;
  sortOrder: number;
  recipeId: string | null;
  starterSellingPrice: number; // 0 = aguardando cotação manual do usuário
  packagingCost: number;
  targetMarginPct: number;
  monthlyVolume: number;
}

export const PRODUCT_MENU_TABS: MenuCategoryTabDef[] = [
  {
    id: 'crepes-mega-salgados',
    label: 'Crepes Mega Salgados',
    shortLabel: 'Mega Salgados',
    skuPrefix: 'CMS',
    defaultPackaging: 1.74,
    defaultTargetMargin: 60,
    hasSubcategories: true,
  },
  {
    id: 'crepes-midi-salgados',
    label: 'Crepes Midi Salgados',
    shortLabel: 'Midi Salgados',
    skuPrefix: 'CDS',
    defaultPackaging: 1.5,
    defaultTargetMargin: 60,
    hasSubcategories: true,
  },
  {
    id: 'crepes-mega-doces',
    label: 'Crepes Mega Doces',
    shortLabel: 'Mega Doces',
    skuPrefix: 'CMD',
    defaultPackaging: 1.55,
    defaultTargetMargin: 58,
    hasSubcategories: true,
  },
  {
    id: 'crepes-midi-doces',
    label: 'Crepes Midi Doces',
    shortLabel: 'Midi Doces',
    skuPrefix: 'CDD',
    defaultPackaging: 1.35,
    defaultTargetMargin: 58,
    hasSubcategories: true,
  },
  {
    id: 'panquecas',
    label: 'Panquecas',
    shortLabel: 'Panquecas',
    skuPrefix: 'PNQ',
    defaultPackaging: 1.74,
    defaultTargetMargin: 58,
    hasSubcategories: true,
  },
  {
    id: 'saladas',
    label: 'Saladas',
    shortLabel: 'Saladas',
    skuPrefix: 'SLD',
    defaultPackaging: 1.74,
    defaultTargetMargin: 60,
    hasSubcategories: true,
  },
  {
    id: 'wraps',
    label: 'Wraps',
    shortLabel: 'Wraps',
    skuPrefix: 'WRP',
    defaultPackaging: 1.74,
    defaultTargetMargin: 58,
  },
  {
    id: 'tapiocas',
    label: 'Tapiocas',
    shortLabel: 'Tapiocas',
    skuPrefix: 'TAP',
    defaultPackaging: 1.4,
    defaultTargetMargin: 58,
  },
  {
    id: 'combos-mega-dobro',
    label: 'Combos Mega em Dobro',
    shortLabel: 'Mega em Dobro',
    skuPrefix: 'CBD',
    defaultPackaging: 2.6,
    defaultTargetMargin: 55,
  },
  {
    id: 'combos-mega-sobremesa',
    label: 'Combos Mega + Sobremesa Midi',
    shortLabel: 'Mega + Sobremesa',
    skuPrefix: 'CBS',
    defaultPackaging: 2.4,
    defaultTargetMargin: 55,
  },
  {
    id: 'combos-mega-salada',
    label: 'Combos Mega + Meia Salada',
    shortLabel: 'Mega + Meia Salada',
    skuPrefix: 'CBM',
    defaultPackaging: 2.4,
    defaultTargetMargin: 55,
  },
  {
    id: 'bebidas',
    label: 'Bebidas',
    shortLabel: 'Bebidas',
    skuPrefix: 'BEB',
    defaultPackaging: 0.25,
    defaultTargetMargin: 50,
  },
];

export const MENU_CATEGORY_NAMES: string[] = PRODUCT_MENU_TABS.map((t) => t.label);

export const MENU_CATEGORY_ORDER: Record<string, number> = Object.fromEntries(
  PRODUCT_MENU_TABS.map((t, idx) => [t.label, idx]),
);

// 34 Crepes Salgados (apenas itens iniciados por "Crepe", preservando os grupos como subcategoria)
const CREPES_SALGADOS_BASE: Array<[string, string]> = [
  ['Clássicos', 'Crepe Frango com Catupiry'],
  ['Clássicos', 'Crepe Peito de Peru com Minas'],
  ['Clássicos', 'Crepe Mega Queijo com Presunto, Tomate e Orégano'],
  ['Clássicos', 'Crepe Mega Calabresa, Muçarela e Cebola'],
  ['Na vibe do Presunto', 'Crepe Clássico'],
  ['Na vibe do Presunto', 'Crepe Mega Sagaz'],
  ['Na vibe do Presunto', 'Crepe Mega Provoleta'],
  ['Na vibe do Queijo', 'Crepe Atrevido'],
  ['Na vibe do Queijo', 'Crepe Jamaica'],
  ['Na vibe do Queijo', 'Crepe Tranquilo'],
  ['Na vibe do Queijo', 'Crepe Murruga'],
  ['Os Gratinados', 'Crepe Lasagna de Carne'],
  ['Os Gratinados', 'Crepe Parmegiana Frango'],
  ['Na vibe do Ovo', 'Crepe Ovo Mexido Fininho'],
  ['Na vibe do Ovo', 'Crepe Ovo Mexido Bacon Sarado'],
  ['Na vibe do Frango', 'Crepe Borogodó'],
  ['Na vibe do Frango', 'Crepe Chapado'],
  ['Na vibe do Frango', 'Crepe Frangozola'],
  ['Na vibe do Frango', 'Crepe Mega Jammin'],
  ['Na vibe do Frango', 'Crepe Mega Fala Sério'],
  ['Na vibe do Frango', 'Crepe Mega Surreal'],
  ['Os Picantes', 'Crepe Chilli Mexicano'],
  ['Os Picantes', 'Crepe Marrento'],
  ['Na vibe da Calabresa', 'Crepe Tipo Assim'],
  ['Na vibe da Calabresa', 'Crepe Mega Show de Bola'],
  ['Na vibe da Calabresa', 'Crepe Mega Jahé'],
  ['Os Do Mar', 'Crepe Camarão Catupiry'],
  ['Os Do Mar', 'Crepe Marola'],
  ['Os Intensos', 'Crepe Nordestino'],
  ['Os Intensos', 'Crepe Sinistro'],
  ['Os Intensos', 'Crepe Mega Boi Chic'],
  ['Na Vibe do Peru', 'Crepe Mega Marombeiro'],
  ['Na Vibe do Peru', 'Crepe Mega Surfista'],
  ['Na Vibe do Peru', 'Crepe Mega Bacana'],
];

// 23 Crepes Doces
const CREPES_DOCES_BASE: Array<[string, string]> = [
  ['Clássicos Doces', 'Crepe Mega Chocolate'],
  ['Clássicos Doces', 'Crepe Mega Brigadeiro Branco'],
  ['Clássicos Doces', 'Crepe Mega Casadinho'],
  ['Clássicos Doces', 'Crepe Mega Morangolate'],
  ['Clássicos Doces', 'Crepe Mega Ninguém Merece'],
  ['Clássicos Doces', 'Crepe Mega Hawai'],
  ['Clássicos Doces', 'Crepe Mega Martinica'],
  ['Clássicos Doces', 'Crepe Mega Que Beleza'],
  ['Os Dulce de Leche', 'Crepe Mega Banoffe'],
  ['Os Dulce de Leche', 'Crepe Mega Churros'],
  ['Os Dulce de Leche', 'Crepe Mega Trembão'],
  ['Os Dulce de Leche', 'Crepe Mega Tortura'],
  ['Os Dulce de Leche', 'Crepe Mega Fissura'],
  ['Os Raízes', 'Crepe Mega Palha Italiana'],
  ['Os Raízes', 'Crepe Mega Torta Limão'],
  ['Os Raízes', 'Crepe Mega Julieta'],
  ['Os Raízes', 'Crepe Mega Nativo'],
  ['Os Raízes', 'Crepe Mega Torta Abacaxi com Coco'],
  ['Os Nutellas', 'Crepe Mega Nutella'],
  ['Os Nutellas', 'Crepe Mega Delírio'],
  ['Os Nutellas', 'Crepe Mega Tentação'],
  ['Os Nutellas', 'Crepe Mega É Quente'],
  ['Os Nutellas', 'Crepe Mega Mix de Nuts'],
];

// 10 Panquecas (com subgrupos idênticos às fichas técnicas)
const PANQUECAS_LIST: Array<[string, string]> = [
  ['Panquequinhas Doces', 'Panquequinha Doce de Leite com Banana'],
  ['Panquequinhas Doces', 'Panquequinha Chocolate com Banana'],
  ['Panquequinhas Doces', 'Panquequinha Doce de Leite'],
  ['Panquequinhas Doces', 'Panquequinha Chocolate'],
  ['4 Panquecas Salgadas', '4 Panquecas de Frango'],
  ['4 Panquecas Salgadas', '4 Panquecas Bolognesa'],
  ['4 Panquecas Salgadas', '4 Panquecas Calabresa'],
  ['4 Panquecas Salgadas', '4 Panquecas Camarão'],
  ['4 Panquecas Salgadas', '4 Panquecas Marguerita'],
  ['4 Panquecas Salgadas', '4 Panquecas Peito de Peru'],
];

// 11 Saladas (com subgrupos idênticos às fichas técnicas)
const SALADAS_LIST: Array<[string, string]> = [
  ['Saladas Inteiras', 'Salada Inteira Verde com Mostarda'],
  ['Saladas Inteiras', 'Salada Inteira Mista'],
  ['Saladas Inteiras', 'Salada Inteira Caesar'],
  ['Saladas Inteiras', 'Salada Inteira da Horta'],
  ['Saladas Especiais', 'Salada Inteira Frango Exótico'],
  ['Saladas Especiais', 'Salada Inteira Light'],
  ['Saladas Especiais', 'Salpicão'],
  ['Meia Salada', 'Meia Salada Verde'],
  ['Meia Salada', 'Meia Salada Mista'],
  ['Meia Salada', 'Meia Salada Caesar'],
  ['Meia Salada', 'Meia Salada da Horta'],
];

// 3 Wraps
const WRAPS_LIST: string[] = [
  'Wrap Peru, Minas e Rúcula',
  'Wrap Frango Caesar',
  'Wrap Frango ao Curry',
];

// 14 Tapiocas
const TAPIOCAS_LIST: string[] = [
  'Tapioca Ovo Mexido',
  'Tapioca Ovo Mexido Bacon',
  'Tapioca Frango com Catupiry e Alho Poró',
  'Tapioca Queijo com Presunto, Tomate e Orégano',
  'Tapioca Calabresa com Queijo e Orégano',
  'Tapioca Carne Seca com Catupiry e Cebola',
  'Tapioca Peito de Peru, Minas e Manjericão',
  'Tapioca Muçarela, Tomate, Bacon e Manjericão',
  'Tapioca Camarão com Catupiry',
  'Tapioca Banana, Muçarela, Açúcar e Canela',
  'Tapioca Goiabada com Catupiry',
  'Tapioca Coco com Leite Condensado',
  'Tapioca Doce de Leite com Banana',
  'Tapioca Nutella com Morangos',
];

// 6 Combos Mega em Dobro
const COMBOS_DOBRO_LIST: string[] = [
  'Crepe em Dobro Mega Frango com Catupiry',
  'Crepe em Dobro Mega Peito de Peru com Minas',
  'Crepe em Dobro Mega Calabresa, Muçarela e Cebola',
  'Crepe em Dobro Mega Queijo com Presunto, Tomate e Orégano',
  'Crepe em Dobro Mega Doces',
  'Crepe Mega Frango com Catupiry + Nutella com Morangos',
];

// 15 Combos Mega + Sobremesa Midi
const COMBOS_SOBREMESA_LIST: string[] = [
  'Crepe Mega 4 Queijos + Sobremesa',
  'Crepe Mega Atum + Sobremesa',
  'Crepe Mega Camarão Catupiry + Sobremesa',
  'Crepe Mega Carne Seca + Sobremesa',
  'Crepe Mega Frango com Creme de Queijos + Sobremesa',
  'Crepe Mega Lasagna de Carne, Queijo e Presunto + Sobremesa',
  'Crepe Mega Palmito, Minas, Tomate e Cebola + Sobremesa',
  'Crepe Mega Queijo com Presunto + Sobremesa',
  'Crepe Mega Calabresa com Muçarela e Cebola + Sobremesa',
  'Crepe Mega Peito de Peru com Minas + Sobremesa',
  'Crepe Mega Bacon, Muçarela, Tomate e Manjericão + Sobremesa',
  'Crepe Mega Frango ao Molho Branco e Gorgonzola + Sobremesa',
  'Crepe Mega Frango com Bacon e Catupiry + Sobremesa',
  'Crepe Mega Frango com Catupiry + Sobremesa',
  'Crepe Mega Frango ao Curry + Sobremesa',
];

// 15 Combos Mega + Meia Salada
const COMBOS_MEIA_SALADA_LIST: string[] = [
  'Crepe Mega 4 Queijos + Meia Salada',
  'Crepe Mega Camarão Catupiry + Meia Salada',
  'Crepe Mega Frango com Creme de Queijos + Meia Salada',
  'Crepe Mega Frango com Molho Branco e Gorgonzola + Meia Salada',
  'Crepe Mega Carne Seca com Catupiry + Meia Salada',
  'Crepe Mega Bacon, Muçarela, Tomate e Manjericão + Meia Salada',
  'Crepe Mega Frango com Bacon e Catupiry + Meia Salada',
  'Crepe Mega Queijo com Presunto + Meia Salada',
  'Crepe Mega Frango ao Curry + Meia Salada',
  'Crepe Mega Lasagna de Carne + Meia Salada',
  'Crepe Mega Atum + Meia Salada',
  'Crepe Mega Calabresa com Muçarela e Cebola + Meia Salada',
  'Crepe Mega Minas, Alho Poró, Tomate, Cebola e Manjericão + Meia Salada',
  'Crepe Mega Peito de Peru com Minas + Meia Salada',
  'Crepe Mega Frango com Catupiry + Meia Salada',
];

// 18 Bebidas
const BEBIDAS_LIST: string[] = [
  'Coca Cola',
  'Coca Zero',
  'Fanta Laranja',
  'Fanta Uva',
  'Fanta Guaraná',
  'Fanta Guaraná Zero',
  'Pepsi',
  'Pepsi Limão',
  'Água sem Gás',
  'Água com Gás',
  'Schweppes',
  'Del Valle',
  'Guaraná Natural',
  'Mate da Casa 300 ml',
  'Mate da Casa 500 ml',
  'Água de Coco',
  'Sprite Limonetto',
  'Ice Tea',
];

const MIDI_NAME_OVERRIDES: Record<string, string> = {
  'Crepe Ovo Mexido Fininho': 'Crepe Midi Fininho',
  'Crepe Ovo Mexido Bacon Sarado': 'Crepe Midi Ovo Sarado',
  'Crepe Mega Jahé': 'Crepe Midi Jaé',
  'Crepe Mega Nutella': 'Crepe Midi To Nem Aí',
};

function toMidiName(megaName: string): string {
  if (MIDI_NAME_OVERRIDES[megaName]) {
    return MIDI_NAME_OVERRIDES[megaName];
  }
  if (/^Crepe Mega /i.test(megaName)) {
    return megaName.replace(/^Crepe Mega /i, 'Crepe Midi ');
  }
  if (/^Crepe /i.test(megaName)) {
    return megaName.replace(/^Crepe /i, 'Crepe Midi ');
  }
  return `Crepe Midi ${megaName}`;
}

// Starter selling prices on 5 flagship items so Overview & CMV charts have immediate curves
const STARTER_PRICE_DEFAULTS: Record<string, { starterPrice: number; volume: number }> = {
  'Crepes Mega Salgados::Crepe Frango com Catupiry': {
    starterPrice: 29.9,
    volume: 420,
  },
  'Tapiocas::Tapioca Carne Seca com Catupiry e Cebola': {
    starterPrice: 32.5,
    volume: 310,
  },
  'Crepes Mega Doces::Crepe Mega Nutella': {
    starterPrice: 27.9,
    volume: 390,
  },
  'Saladas::Salada Inteira Caesar': {
    starterPrice: 31.9,
    volume: 260,
  },
  'Wraps::Wrap Peru, Minas e Rúcula': {
    starterPrice: 28.5,
    volume: 290,
  },
};

function buildOfficialMenuCatalog(): OfficialMenuProductSeed[] {
  const result: OfficialMenuProductSeed[] = [];
  let globalOrder = 1;

  const pushGroup = (
    tabIndex: number,
    idPrefix: string,
    entries: Array<{ name: string; subcategory: string }>,
  ) => {
    const tab = PRODUCT_MENU_TABS[tabIndex];
    entries.forEach((entry, idx) => {
      const seq = String(idx + 1).padStart(2, '0');
      const key = `${tab.label}::${entry.name}`;
      const starter = STARTER_PRICE_DEFAULTS[key];
      const officialRecipeId = findOfficialRecipeId(tab.label, entry.name);

      result.push({
        id: `prd_${idPrefix}_${seq}`,
        sku: `${tab.skuPrefix}-${seq}`,
        name: entry.name,
        category: tab.label,
        subcategory: entry.subcategory,
        sortOrder: globalOrder++,
        recipeId: officialRecipeId,
        starterSellingPrice: starter?.starterPrice ?? 0,
        // All 149 official technical sheets already include exact packaging items (Caixinha, guardanapo, pote, embalagem, talher)
        packagingCost: officialRecipeId ? 0 : tab.defaultPackaging,
        targetMarginPct: tab.defaultTargetMargin,
        monthlyVolume: starter?.volume ?? 0,
      });
    });
  };

  // 1. Crepes Mega Salgados (34)
  pushGroup(
    0,
    'cms',
    CREPES_SALGADOS_BASE.map(([sub, name]) => ({ name, subcategory: sub })),
  );

  // 2. Crepes Midi Salgados (34)
  pushGroup(
    1,
    'cds',
    CREPES_SALGADOS_BASE.map(([sub, name]) => ({ name: toMidiName(name), subcategory: sub })),
  );

  // 3. Crepes Mega Doces (23)
  pushGroup(
    2,
    'cmd',
    CREPES_DOCES_BASE.map(([sub, name]) => ({ name, subcategory: sub })),
  );

  // 4. Crepes Midi Doces (23)
  pushGroup(
    3,
    'cdd',
    CREPES_DOCES_BASE.map(([sub, name]) => ({ name: toMidiName(name), subcategory: sub })),
  );

  // 5. Panquecas (10)
  pushGroup(
    4,
    'pnq',
    PANQUECAS_LIST.map(([sub, name]) => ({ name, subcategory: sub })),
  );

  // 6. Saladas (11)
  pushGroup(
    5,
    'sld',
    SALADAS_LIST.map(([sub, name]) => ({ name, subcategory: sub })),
  );

  // 7. Wraps (3)
  pushGroup(
    6,
    'wrp',
    WRAPS_LIST.map((name) => ({ name, subcategory: '' })),
  );

  // 8. Tapiocas (14)
  pushGroup(
    7,
    'tap',
    TAPIOCAS_LIST.map((name) => ({ name, subcategory: '' })),
  );

  // 9. Combos Mega em Dobro (6)
  pushGroup(
    8,
    'cbd',
    COMBOS_DOBRO_LIST.map((name) => ({ name, subcategory: '' })),
  );

  // 10. Combos Mega + Sobremesa Midi (15)
  pushGroup(
    9,
    'cbs',
    COMBOS_SOBREMESA_LIST.map((name) => ({ name, subcategory: '' })),
  );

  // 11. Combos Mega + Meia Salada (15)
  pushGroup(
    10,
    'cbm',
    COMBOS_MEIA_SALADA_LIST.map((name) => ({ name, subcategory: '' })),
  );

  // 12. Bebidas (18)
  pushGroup(
    11,
    'beb',
    BEBIDAS_LIST.map((name) => ({ name, subcategory: '' })),
  );

  return result;
}

export const OFFICIAL_MENU_PRODUCTS: OfficialMenuProductSeed[] = buildOfficialMenuCatalog();

export function inferLegacyProductCategory(name: string): string {
  const n = name.toLowerCase();
  if (n.includes('+ sobremesa')) return 'Combos Mega + Sobremesa Midi';
  if (n.includes('+ meia salada')) return 'Combos Mega + Meia Salada';
  if (n.includes('em dobro') || n.includes('+ nutella')) return 'Combos Mega em Dobro';
  if (n.includes('tapioca')) return 'Tapiocas';
  if (n.includes('wrap')) return 'Wraps';
  if (n.includes('salada') || n.includes('salpicão')) return 'Saladas';
  if (n.includes('panquec')) return 'Panquecas';
  if (
    n.includes('coca') ||
    n.includes('fanta') ||
    n.includes('pepsi') ||
    n.includes('água') ||
    n.includes('schweppes') ||
    n.includes('del valle') ||
    n.includes('guaraná') ||
    n.includes('mate') ||
    n.includes('sprite') ||
    n.includes('ice tea') ||
    n.includes('suco')
  ) {
    return 'Bebidas';
  }
  const isSweet =
    n.includes('nutella') ||
    n.includes('chocolat') ||
    n.includes('brigadeiro') ||
    n.includes('doce') ||
    n.includes('morang') ||
    n.includes('banoffe') ||
    n.includes('churros') ||
    n.includes('palha italiana') ||
    n.includes('torta') ||
    n.includes('julieta');
  if (n.includes('midi')) {
    return isSweet ? 'Crepes Midi Doces' : 'Crepes Midi Salgados';
  }
  if (n.includes('crepe')) {
    return isSweet ? 'Crepes Mega Doces' : 'Crepes Mega Salgados';
  }
  return 'Crepes Mega Salgados';
}
