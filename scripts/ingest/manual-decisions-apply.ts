import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

type ManualDecision = "approve_match" | "keep_separate_variant" | "reject_match";

type DecisionRow = {
  match_key: string;
  tienda_a: string;
  producto_a: string;
  url_a: string;
  tienda_b: string;
  producto_b: string;
  url_b: string;
  clasificacion_actual: string;
  decision_sugerida: string;
  manual_decision: ManualDecision | "";
  notas: string;
};

type AppliedOutcome =
  | "manual_approve_match"
  | "manual_keep_separate_variant"
  | "manual_reject_match"
  | "automatic_classification";

type AppliedRow = DecisionRow & {
  effective_classification: string;
  effective_source: "manual" | "automatic";
  outcome: AppliedOutcome;
};

type AppliedReport = {
  generatedAt: string;
  dryRun: true;
  source: string;
  totals: {
    rowsRead: number;
    rowsConsolidated: number;
    duplicateRowsConsolidated: number;
    manualDecisions: number;
    approveMatch: number;
    keepSeparateVariant: number;
    rejectMatch: number;
    pending: number;
    wouldJoinProducts: number;
    wouldKeepSeparate: number;
  };
  wouldJoinProducts: AppliedRow[];
  wouldKeepSeparate: AppliedRow[];
  pending: AppliedRow[];
  rows: AppliedRow[];
};

const REPORT_DIR = path.join(process.cwd(), "data", "import");
const DECISIONS_PATH = path.join(REPORT_DIR, "manual-match-decisions.csv");
const REPORT_JSON_PATH = path.join(REPORT_DIR, "manual-decisions-applied-report.json");
const REPORT_CSV_PATH = path.join(REPORT_DIR, "manual-decisions-applied-report.csv");
const SUMMARY_CSV_PATH = path.join(REPORT_DIR, "manual-decisions-applied-summary.csv");
const DECISION_HEADERS = [
  "match_key",
  "tienda_a",
  "producto_a",
  "url_a",
  "tienda_b",
  "producto_b",
  "url_b",
  "clasificacion_actual",
  "decision_sugerida",
  "manual_decision",
  "notas",
];

async function main() {
  const rowsRead = await readDecisionRows();
  const consolidated = consolidateRows(rowsRead);
  const appliedRows = consolidated.rows.map(applyDecision);
  const report = buildReport({
    rowsRead: rowsRead.length,
    duplicateRowsConsolidated: consolidated.duplicateRowsConsolidated,
    rows: appliedRows,
  });

  await writeReport(report);
  printReport(report);
}

async function readDecisionRows() {
  let raw = "";
  try {
    raw = await readFile(DECISIONS_PATH, "utf8");
  } catch {
    throw new Error(
      "No existe data/import/manual-match-decisions.csv. Ejecuta primero: npm.cmd run ingest:manual-decisions-export",
    );
  }

  const [headers, ...body] = parseCsv(raw);
  const index = indexHeaders(headers);
  assertRequiredHeaders(index, DECISION_HEADERS, DECISIONS_PATH);

  return body.map((row, rowIndex): DecisionRow => {
    const matchKey = cell(row, index, "match_key").trim();
    if (!matchKey) {
      throw new Error(`Falta match_key en manual-match-decisions.csv fila ${rowIndex + 2}.`);
    }
    return {
      match_key: matchKey,
      tienda_a: cell(row, index, "tienda_a"),
      producto_a: cell(row, index, "producto_a"),
      url_a: cell(row, index, "url_a"),
      tienda_b: cell(row, index, "tienda_b"),
      producto_b: cell(row, index, "producto_b"),
      url_b: cell(row, index, "url_b"),
      clasificacion_actual: cell(row, index, "clasificacion_actual"),
      decision_sugerida: cell(row, index, "decision_sugerida"),
      manual_decision: parseManualDecision(
        cell(row, index, "manual_decision"),
        rowIndex + 2,
      ),
      notas: cell(row, index, "notas"),
    };
  });
}

function consolidateRows(rows: DecisionRow[]) {
  const byKey = new Map<string, DecisionRow>();
  let duplicateRowsConsolidated = 0;

  for (const row of rows) {
    const existing = byKey.get(row.match_key);
    if (!existing) {
      byKey.set(row.match_key, row);
      continue;
    }

    duplicateRowsConsolidated += 1;
    byKey.set(row.match_key, mergeDuplicateRows(existing, row));
  }

  return {
    rows: Array.from(byKey.values()).sort((left, right) =>
      left.match_key.localeCompare(right.match_key),
    ),
    duplicateRowsConsolidated,
  };
}

function mergeDuplicateRows(left: DecisionRow, right: DecisionRow) {
  if (
    left.manual_decision &&
    right.manual_decision &&
    left.manual_decision !== right.manual_decision
  ) {
    throw new Error(
      `match_key duplicado con decisiones conflictivas: ${left.match_key} (${left.manual_decision} vs ${right.manual_decision})`,
    );
  }

  const manualDecision = left.manual_decision || right.manual_decision;
  const notas = [left.notas, right.notas].filter(Boolean).join(" | ");
  return {
    ...left,
    manual_decision: manualDecision,
    notas,
  };
}

function applyDecision(row: DecisionRow): AppliedRow {
  if (row.manual_decision === "approve_match") {
    return {
      ...row,
      effective_classification: "manual_approve_match",
      effective_source: "manual",
      outcome: "manual_approve_match",
    };
  }
  if (row.manual_decision === "keep_separate_variant") {
    return {
      ...row,
      effective_classification: "manual_keep_separate_variant",
      effective_source: "manual",
      outcome: "manual_keep_separate_variant",
    };
  }
  if (row.manual_decision === "reject_match") {
    return {
      ...row,
      effective_classification: "manual_reject_match",
      effective_source: "manual",
      outcome: "manual_reject_match",
    };
  }
  return {
    ...row,
    effective_classification: row.clasificacion_actual,
    effective_source: "automatic",
    outcome: "automatic_classification",
  };
}

function buildReport({
  rowsRead,
  duplicateRowsConsolidated,
  rows,
}: {
  rowsRead: number;
  duplicateRowsConsolidated: number;
  rows: AppliedRow[];
}): AppliedReport {
  const wouldJoinProducts = rows.filter(
    (row) => row.outcome === "manual_approve_match",
  );
  const wouldKeepSeparate = rows.filter(
    (row) =>
      row.outcome === "manual_keep_separate_variant" ||
      row.outcome === "manual_reject_match",
  );
  const pending = rows.filter((row) => !row.manual_decision);

  return {
    generatedAt: new Date().toISOString(),
    dryRun: true,
    source: "data/import/manual-match-decisions.csv",
    totals: {
      rowsRead,
      rowsConsolidated: rows.length,
      duplicateRowsConsolidated,
      manualDecisions: rows.filter((row) => row.manual_decision).length,
      approveMatch: wouldJoinProducts.length,
      keepSeparateVariant: rows.filter(
        (row) => row.manual_decision === "keep_separate_variant",
      ).length,
      rejectMatch: rows.filter((row) => row.manual_decision === "reject_match")
        .length,
      pending: pending.length,
      wouldJoinProducts: wouldJoinProducts.length,
      wouldKeepSeparate: wouldKeepSeparate.length,
    },
    wouldJoinProducts,
    wouldKeepSeparate,
    pending,
    rows,
  };
}

async function writeReport(report: AppliedReport) {
  await mkdir(REPORT_DIR, { recursive: true });
  await Promise.all([
    writeFile(REPORT_JSON_PATH, `${JSON.stringify(report, null, 2)}\n`),
    writeFile(REPORT_CSV_PATH, appliedReportCsv(report.rows)),
    writeFile(SUMMARY_CSV_PATH, appliedSummaryCsv(report)),
  ]);
}

function appliedReportCsv(rows: AppliedRow[]) {
  return toCsv(
    [
      "match_key",
      "tienda_a",
      "producto_a",
      "url_a",
      "tienda_b",
      "producto_b",
      "url_b",
      "clasificacion_actual",
      "decision_sugerida",
      "manual_decision",
      "effective_classification",
      "effective_source",
      "outcome",
      "notas",
    ],
    rows.map((row) => [
      row.match_key,
      row.tienda_a,
      row.producto_a,
      row.url_a,
      row.tienda_b,
      row.producto_b,
      row.url_b,
      row.clasificacion_actual,
      row.decision_sugerida,
      row.manual_decision,
      row.effective_classification,
      row.effective_source,
      row.outcome,
      row.notas,
    ]),
  );
}

function appliedSummaryCsv(report: AppliedReport) {
  return toCsv(
    ["metric", "value"],
    [
      ["rows_read", String(report.totals.rowsRead)],
      ["rows_consolidated", String(report.totals.rowsConsolidated)],
      [
        "duplicate_rows_consolidated",
        String(report.totals.duplicateRowsConsolidated),
      ],
      ["manual_decisions", String(report.totals.manualDecisions)],
      ["approve_match", String(report.totals.approveMatch)],
      ["keep_separate_variant", String(report.totals.keepSeparateVariant)],
      ["reject_match", String(report.totals.rejectMatch)],
      ["pending", String(report.totals.pending)],
      ["would_join_products", String(report.totals.wouldJoinProducts)],
      ["would_keep_separate", String(report.totals.wouldKeepSeparate)],
    ],
  );
}

function printReport(report: AppliedReport) {
  console.log("Aplicacion local de decisiones manuales (dry-run)");
  console.log(`- filas leidas: ${report.totals.rowsRead}`);
  console.log(`- filas consolidadas: ${report.totals.rowsConsolidated}`);
  console.log(
    `- duplicados consolidados: ${report.totals.duplicateRowsConsolidated}`,
  );
  console.log(`- decisiones manuales: ${report.totals.manualDecisions}`);
  console.log(`- approve_match: ${report.totals.approveMatch}`);
  console.log(`- keep_separate_variant: ${report.totals.keepSeparateVariant}`);
  console.log(`- reject_match: ${report.totals.rejectMatch}`);
  console.log(`- pendientes: ${report.totals.pending}`);
  console.log(`- productos que se unirian: ${report.totals.wouldJoinProducts}`);
  console.log(`- productos que quedarian separados: ${report.totals.wouldKeepSeparate}`);
  console.log("- JSON: data/import/manual-decisions-applied-report.json");
  console.log("- CSV: data/import/manual-decisions-applied-report.csv");
  console.log("- resumen CSV: data/import/manual-decisions-applied-summary.csv");
}

function parseManualDecision(value: string, rowNumber: number): ManualDecision | "" {
  const clean = value.trim();
  if (!clean) return "";
  if (
    clean === "approve_match" ||
    clean === "keep_separate_variant" ||
    clean === "reject_match"
  ) {
    return clean;
  }
  throw new Error(
    `manual_decision invalida en fila ${rowNumber}: "${value}". Valores permitidos: approve_match, keep_separate_variant, reject_match o vacio.`,
  );
}

function parseCsv(csv: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < csv.length; index += 1) {
    const char = csv[index];
    const next = csv[index + 1];
    if (quoted && char === '"' && next === '"') {
      value += '"';
      index += 1;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (!quoted && char === ",") {
      row.push(value);
      value = "";
      continue;
    }
    if (!quoted && (char === "\n" || char === "\r")) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(value);
      if (row.some((cellValue) => cellValue.length > 0)) rows.push(row);
      row = [];
      value = "";
      continue;
    }
    value += char;
  }
  if (value || row.length > 0) {
    row.push(value);
    rows.push(row);
  }
  return rows;
}

function indexHeaders(headers: string[]) {
  return new Map(headers.map((header, position) => [header, position]));
}

function assertRequiredHeaders(
  index: Map<string, number>,
  headers: string[],
  filePath: string,
) {
  const missing = headers.filter((header) => !index.has(header));
  if (missing.length > 0) {
    throw new Error(`${filePath} no tiene columnas requeridas: ${missing.join(", ")}`);
  }
}

function cell(row: string[], index: Map<string, number>, key: string) {
  const position = index.get(key);
  return position === undefined ? "" : (row[position] ?? "");
}

function toCsv(headers: string[], rows: string[][]) {
  return `${[headers, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\n")}\n`;
}

function escapeCsv(value: string) {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

main().catch((error) => {
  console.error(
    JSON.stringify(
      error instanceof Error
        ? { name: error.name, message: error.message }
        : error,
      null,
      2,
    ),
  );
  process.exitCode = 1;
});
