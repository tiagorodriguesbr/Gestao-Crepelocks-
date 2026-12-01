import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type {
  DashboardPayload,
  IngredientMatrixRow,
  ProductDetail,
  RecipeDetail,
} from '../types';
import { formatCurrencyBRL, formatMonthShort, formatPercentSigned } from './api';
import { FIREBASE_CONFIG } from './firebase';

export function exportComparativePdf(params: {
  title?: string;
  storeName?: string;
  months: string[];
  rows: IngredientMatrixRow[];
  dashboard?: DashboardPayload | null;
  products?: ProductDetail[];
}): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const nowStr = new Date().toLocaleString('pt-BR');
  const storeTag = params.storeName ? ` · ${params.storeName}` : '';

  doc.setFillColor(4, 120, 87);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 56, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(15);
  doc.setFont('helvetica', 'bold');
  doc.text(
    params.title || `CustoBase — Relatório Financeiro de Insumos e CMV${storeTag}`,
    36,
    30,
  );
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Gerado em ${nowStr} · Cloud Firestore (${FIREBASE_CONFIG.projectId})`, 36, 45);

  doc.setTextColor(15, 23, 42);
  let y = 76;

  if (params.dashboard) {
    const k = params.dashboard.kpis;
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text('Resumo Executivo — Custos, CMV e Margem', 36, y);
    y += 10;
    autoTable(doc, {
      startY: y,
      head: [[
        'Variação vs. cotação anterior (%)',
        'Inflação 12M',
        'Insumos Ativos',
        'Acima do Limite',
        'CMV Médio',
        'Margem Média',
      ]],
      body: [[
        formatPercentSigned(k.momInflationPct),
        formatPercentSigned(k.trailing12mInflationPct),
        String(k.trackedIngredients),
        String(k.outlierIngredientsCount),
        `${k.avgCmvPct.toFixed(1)}%`,
        `${k.avgMarginPct.toFixed(1)}%`,
      ]],
      styles: { fontSize: 9, halign: 'center' },
      headStyles: { fillColor: [15, 23, 42], textColor: 255 },
      margin: { left: 36, right: 36 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 20;
  }

  const recentMonths = params.months.slice(-6);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('Planilha Comparativa de Custos (R$ por unidade)', 36, y);

  autoTable(doc, {
    startY: y + 8,
    head: [[
      'SKU',
      'Ingrediente',
      'Categoria',
      'Un.',
      'Custo Base',
      ...recentMonths.map(formatMonthShort),
      'Var. Mês',
      'Var. 12M',
    ]],
    body: params.rows.map((r) => [
      r.sku,
      r.name,
      r.category_name,
      r.unit,
      r.base_cost !== null ? formatCurrencyBRL(r.base_cost) : '—',
      ...recentMonths.map((m) => (r.prices[m] !== undefined ? formatCurrencyBRL(r.prices[m]) : '—')),
      r.status === 'sem_cotacao' ? 'Sem cotação' : formatPercentSigned(r.momPct),
      r.status === 'sem_cotacao' ? '—' : formatPercentSigned(r.trailing12mPct),
    ]),
    styles: { fontSize: 7, cellPadding: 3.5 },
    headStyles: { fillColor: [4, 120, 87], textColor: 255 },
    columnStyles: {
      0: { cellWidth: 44 },
      1: { cellWidth: 120 },
      2: { cellWidth: 78 },
      3: { cellWidth: 24, halign: 'center' },
      4: { halign: 'right' },
    },
    margin: { left: 32, right: 32 },
  });

  if (params.products && params.products.length > 0) {
    doc.addPage('a4', 'landscape');
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text(`Receitas, CMV e Margem Bruta${storeTag}`, 36, 40);
    autoTable(doc, {
      startY: 50,
      head: [[
        'SKU',
        'Categoria',
        'Produto',
        'Custo Atual',
        'Preço Venda',
        'CMV (%)',
        'Margem (R$)',
        'Margem (%)',
        'Meta (%)',
        'Preço Sugerido',
      ]],
      body: params.products.map((p) => [
        p.sku,
        p.category,
        p.name,
        p.hasCost ? formatCurrencyBRL(p.totalCmv) : '—',
        p.hasPrice ? formatCurrencyBRL(p.selling_price) : '—',
        p.hasPrice && p.hasCost ? `${p.cmvPct.toFixed(1)}%` : '—',
        p.hasPrice && p.hasCost ? formatCurrencyBRL(p.grossMarginValue) : '—',
        p.hasPrice && p.hasCost ? `${p.grossMarginPct.toFixed(1)}%` : '—',
        `${p.target_margin_pct.toFixed(1)}%`,
        p.suggestedPrice > 0 ? formatCurrencyBRL(p.suggestedPrice) : '—',
      ]),
      styles: { fontSize: 7.5 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255 },
      margin: { left: 32, right: 32 },
    });
  }

  const safeSlug = (params.storeName || 'Loja').replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`CustoBase_${safeSlug}_${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportFinancialExcel(params: {
  storeName?: string;
  months: string[];
  rows: IngredientMatrixRow[];
  dashboard?: DashboardPayload | null;
  recipes?: RecipeDetail[];
  products?: ProductDetail[];
}): void {
  const wb = XLSX.utils.book_new();

  if (params.dashboard) {
    const k = params.dashboard.kpis;
    const summaryData = [
      ['CustoBase — Relatório de custos e inflação de insumos'],
      ['Unidade / Loja', params.storeName || 'Loja Matriz'],
      ['Gerado em', new Date().toLocaleString('pt-BR')],
      ['Competência Mais Recente', params.dashboard.latestMonth],
      [],
      ['Indicador', 'Valor'],
      ['Variação Mensal vs. mês anterior (%)', k.momInflationPct],
      ['Inflação Acumulada 12 Meses (%)', k.trailing12mInflationPct],
      ['Ingredientes Monitorados', k.trackedIngredients],
      ['Insumos Acima do Limite Mensal', k.outlierIngredientsCount],
      ['CMV Médio (%)', k.avgCmvPct],
      ['Margem Média (%)', k.avgMarginPct],
      ['Produtos Abaixo da Meta', k.productsBelowMargin],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryData), 'Resumo Executivo');
  }

  const matrixRows = params.rows.map((r) => {
    const record: Record<string, string | number> = {
      SKU: r.sku,
      Ingrediente: r.name,
      Categoria: r.category_name,
      Unidade: r.unit,
      'Custo Base (R$)': r.base_cost ?? '',
      Fornecedor: r.supplier,
      'Limite Variação (%)': r.alert_threshold_pct,
    };
    for (const m of params.months) {
      record[formatMonthShort(m)] = r.prices[m] ?? '';
    }
    record['Variação vs. cotação anterior (%)'] = r.status === 'sem_cotacao' ? '' : r.momPct;
    record['Inflação 12 Meses (%)'] = r.status === 'sem_cotacao' ? '' : r.trailing12mPct;
    return record;
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(matrixRows), 'Planilha de Custos');

  if (params.products && params.products.length > 0) {
    const prodSheet = params.products.map((p) => ({
      SKU: p.sku,
      Categoria: p.category,
      Subgrupo: p.subcategory,
      Produto: p.name,
      'Custo Atual (R$)': p.hasCost ? p.totalCmv : '',
      'Origem Custo': p.hasManualCostLatest ? 'Manual' : p.recipe_id ? 'Automático' : 'Pendente',
      'Preço Venda (R$)': p.hasPrice ? p.selling_price : '',
      'CMV (%)': p.hasPrice && p.hasCost ? p.cmvPct : '',
      'Margem (R$)': p.hasPrice && p.hasCost ? p.grossMarginValue : '',
      'Margem Atual (%)': p.hasPrice && p.hasCost ? p.grossMarginPct : '',
      'Margem Meta (%)': p.target_margin_pct,
      'Preço Sugerido (R$)': p.suggestedPrice > 0 ? p.suggestedPrice : '',
      'Volume Mensal': p.monthly_volume,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(prodSheet), 'Resumo CMV');

    // Month-by-month projection rows (for priced or costed items)
    const monthlyCmvRows: Array<Record<string, string | number>> = [];
    for (const p of params.products) {
      if (!p.hasPrice && !p.hasCost) continue;
      for (const ym of params.months) {
        const c = p.monthly[ym];
        if (!c || (!c.hasPrice && !c.hasCost)) continue;
        monthlyCmvRows.push({
          SKU: p.sku,
          Categoria: p.category,
          Produto: p.name,
          Competência: formatMonthShort(ym),
          'Custo Efetivo (R$)': c.hasCost ? c.effectiveCost : '',
          'Origem Custo': c.isManualCost ? 'Manual' : 'Automático',
          'Preço de Venda (R$)': c.hasPrice ? c.sellingPrice : '',
          'CMV (%)': c.hasPrice && c.hasCost ? c.cmvPct : '',
          'Margem (R$)': c.hasPrice && c.hasCost ? c.marginValue : '',
          'Margem (%)': c.hasPrice && c.hasCost ? c.marginPct : '',
        });
      }
    }
    if (monthlyCmvRows.length > 0) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(monthlyCmvRows), 'Projeção Mensal CMV');
    }
  }

  const safeSlug = (params.storeName || 'Loja').replace(/[^a-zA-Z0-9_-]/g, '_');
  XLSX.writeFile(wb, `CustoBase_${safeSlug}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export async function parseLocalSpreadsheetFile(
  file: File,
): Promise<{ sheetName: string; rows: (string | number)[][] }> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<(string | number)[]>(sheet, { header: 1, defval: '' });
  return { sheetName, rows };
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
