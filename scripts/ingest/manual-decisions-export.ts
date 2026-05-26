import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

type ManualDecision = "approve_match" | "keep_separate_variant" | "reject_match";

type ReviewRow = {
  tienda_a: string;
  producto_a: string;
  url_a: string;
  tienda_b: string;
  producto_b: string;
  url_b: string;
  clasificacion_actual: string;
  decision_sugerida: string;
};

type DecisionRow = ReviewRow & {
  match_key: string;
  manual_decision: ManualDecision | "";
  notas: string;
};

const REPORT_DIR = path.join(process.cwd(), "data", "import");
const REVIEW_PATH = path.join(REPORT_DIR, "manual-match-review.csv");
const DECISIONS_PATH = path.join(REPORT_DIR, "manual-match-decisions.csv");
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
  const reviewRows = await readReviewRows();
  const existingRows = await readExistingDecisionRows();
  const existingByKey = consolidateExistingRows(existingRows);
  const reviewKeys = new Set<string>();
  const mergedRows: DecisionRow[] = [];
  let added = 0;
  let updated = 0;

  for (const review of reviewRows) {
    const matchKey = buildMatchKey(review);
    reviewKeys.add(matchKey);
    const existing = existingByKey.get(matchKey);
    if (existing) {
      mergedRows.push({
        ...review,
        match_key: matchKey,
        manual_decision: existing.manual_decision,
        notas: existing.notas,
      });
      updated += 1;
      continue;
    }

    mergedRows.push({
      ...review,
      match_key: matchKey,
      manual_decision: "",
      notas: "",
    });
    added += 1;
  }

  const preservedOldRows = Array.from(existingByKey.values()).filter(
    (row) => !reviewKeys.has(row.match_key),
  );
  const outputRows = [...mergedRows, ...preservedOldRows].sort(compareDecisionRows);

  await mkdir(REPORT_DIR, { recursive: true });
  await writeFile(DECISIONS_PATH, decisionsCsv(outputRows));

  printReport({
    reviewRows: reviewRows.length,
    existingRows: existingRows.length,
    outputRows: outputRows.length,
    added,
    updated,
    preservedOldRows: preservedOldRows.length,
    manualDecisions: outputRows.filter((row) => row.manual_decision).length,
  });
}

async function readReviewRows() {
  let raw = "";
  try {
    raw = await readFile(REVIEW_PATH, "utf8");
  } catch {
    throw new Error(
      "No existe data/import/manual-match-review.csv. Ejecuta primero: npm.cmd run ingest:manual-match-review -- --stores cellshop,tupi,megaelectronicos --limit 50",
    );
  }

  const rows = parseCsv(raw);
  const [headers, ...body] = rows;
  const index = indexHeaders(headers);
  const required = [
    "tienda_a",
    "producto_a",
    "url_a",
    "tienda_b",
    "producto_b",
    "url_b",
    "clasificacion_actual",
    "decision_sugerida",
  ];
  assertRequiredHeaders(index, required, REVIEW_PATH);

  return body
    .map((row): ReviewRow => ({
      tienda_a: cell(row, index, "tienda_a"),
      producto_a: cell(row, index, "producto_a"),
      url_a: cell(row, index, "url_a"),
      tienda_b: cell(row, index, "tienda_b"),
      producto_b: cell(row, index, "producto_b"),
      url_b: cell(row, index, "url_b"),
      clasificacion_actual: cell(row, index, "clasificacion_actual"),
      decision_sugerida: cell(row, index, "decision_sugerida"),
    }))
    .filter((row) => row.tienda_a && row.tienda_b && row.url_a && row.url_b);
}

async function readExistingDecisionRows() {
  try {
    const raw = await readFile(DECISIONS_PATH, "utf8");
    const [headers, ...body] = parseCsv(raw);
    const index = indexHeaders(headers);
    assertRequiredHeaders(index, DECISION_HEADERS, DECISIONS_PATH);
    return body
      .map((row): DecisionRow => ({
        match_key: cell(row, index, "match_key"),
        tienda_a: cell(row, index, "tienda_a"),
        producto_a: cell(row, index, "producto_a"),
        url_a: cell(row, index, "url_a"),
        tienda_b: cell(row, index, "tienda_b"),
        producto_b: cell(row, index, "producto_b"),
        url_b: cell(row, index, "url_b"),
        clasificacion_actual: cell(row, index, "clasificacion_actual"),
        decision_sugerida: cell(row, index, "decision_sugerida"),
        manual_decision: parseManualDecision(cell(row, index, "manual_decision")),
        notas: cell(row, index, "notas"),
      }))
      .filter((row) => row.match_key);
  } catch (error) {
    if (error instanceof Error && error.message.includes("ENOENT")) return [];
    throw error;
  }
}

function consolidateExistingRows(rows: DecisionRow[]) {
  const rowsByKey = new Map<string, DecisionRow>();
  const duplicateKeys = new Set<string>();

  for (const row of rows) {
    const existing = rowsByKey.get(row.match_key);
    if (!existing) {
      rowsByKey.set(row.match_key, row);
      continue;
    }
    duplicateKeys.add(row.match_key);
    rowsByKey.set(row.match_key, choosePreservedRow(existing, row));
  }

  if (duplicateKeys.size > 0) {
    console.warn(
      `Aviso: se consolidaron ${duplicateKeys.size} match_key duplicados en manual-match-decisions.csv.`,
    );
  }

  return rowsByKey;
}

function choosePreservedRow(left: DecisionRow, right: DecisionRow) {
  if (left.manual_decision && right.manual_decision && left.manual_decision !== right.manual_decision) {
    throw new Error(
      `match_key duplicado con decisiones conflictivas: ${left.match_key} (${left.manual_decision} vs ${right.manual_decision})`,
    );
  }
  if (!left.manual_decision && right.manual_decision) return right;
  if (!left.notas && right.notas) return { ...left, notas: right.notas };
  return left;
}

function buildMatchKey(row: ReviewRow) {
  const endpoints = [
    `${row.tienda_a}|${normalizeUrl(row.url_a)}`,
    `${row.tienda_b}|${normalizeUrl(row.url_b)}`,
  ].sort();
  return `match_${createHash("sha256").update(endpoints.join("||")).digest("hex").slice(0, 20)}`;
}

function normalizeUrl(value: string) {
  try {
    const url = new URL(value);
    url.hash = "";
    url.search = "";
    return url.toString().replace(/\/+$/g, "").toLowerCase();
  } catch {
    return value.trim().replace(/\/+$/g, "").toLowerCase();
  }
}

function parseManualDecision(value: string): ManualDecision | "" {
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
    `manual_decision invalida: "${value}". Valores permitidos: approve_match, keep_separate_variant, reject_match o vacio.`,
  );
}

function decisionsCsv(rows: DecisionRow[]) {
  return toCsv(
    DECISION_HEADERS,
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
      row.notas,
    ]),
  );
}

function compareDecisionRows(left: DecisionRow, right: DecisionRow) {
  const leftPending = left.manual_decision ? 1 : 0;
  const rightPending = right.manual_decision ? 1 : 0;
  return (
    leftPending - rightPending ||
    left.tienda_a.localeCompare(right.tienda_a) ||
    left.tienda_b.localeCompare(right.tienda_b) ||
    left.producto_a.localeCompare(right.producto_a) ||
    left.producto_b.localeCompare(right.producto_b)
  );
}

function printReport(summary: {
  reviewRows: number;
  existingRows: number;
  outputRows: number;
  added: number;
  updated: number;
  preservedOldRows: number;
  manualDecisions: number;
}) {
  console.log("Export de decisiones manuales (local)");
  console.log(`- candidatos en manual-match-review.csv: ${summary.reviewRows}`);
  console.log(`- filas existentes leidas: ${summary.existingRows}`);
  console.log(`- candidatos nuevos agregados: ${summary.added}`);
  console.log(`- candidatos actualizados conservando decision: ${summary.updated}`);
  console.log(`- decisiones antiguas preservadas: ${summary.preservedOldRows}`);
  console.log(`- filas totales en decisions: ${summary.outputRows}`);
  console.log(`- decisiones manuales cargadas: ${summary.manualDecisions}`);
  console.log("- CSV: data/import/manual-match-decisions.csv");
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
