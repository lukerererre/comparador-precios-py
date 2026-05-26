import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { CategorySlug, Currency, StoreSlug } from "./types";

type TargetStoreSlug = Extract<
  StoreSlug,
  "cellshop" | "tupi" | "megaelectronicos"
>;

type MatchClassification =
  | "cross_store_exact_match"
  | "exact_match_same_store_duplicate"
  | "variant_color"
  | "variant_capacity"
  | "different_model"
  | "false_positive";

type ActionSuggestion =
  | "safe_exact_candidate"
  | "needs_color_confirmation"
  | "needs_capacity_confirmation"
  | "different_model"
  | "false_positive";

type AttributeSummary = {
  brand: string;
  category: CategorySlug;
  modelKey: string;
  exactKey: string;
  sku: string | null;
  commercialModel: string | null;
  colors: string[];
  ram: string[];
  storage: string[];
  connectivity: string[];
  sim: string[];
  versionVariant: string[];
  accessorySpecs: string[];
  normalizationNotes: string[];
  evidence?: AttributeEvidence[];
};

type EvidenceSource =
  | "title"
  | "url"
  | "html_detail"
  | "json_ld"
  | "specs_table"
  | "meta_tags"
  | "target_query";

type EvidenceAttribute =
  | "brand"
  | "category"
  | "model"
  | "model_code"
  | "sku"
  | "commercial_model"
  | "color"
  | "ram"
  | "storage"
  | "connectivity"
  | "sim"
  | "version_variant";

type AttributeEvidence = {
  attribute: EvidenceAttribute;
  value: string;
  source: EvidenceSource;
  snippet: string;
};

type DiagnosticPair = {
  target: string;
  storeA: TargetStoreSlug;
  productA: string;
  priceA: number | null;
  currencyA: Currency;
  urlA: string | null;
  attributesA: AttributeSummary;
  storeB: TargetStoreSlug;
  productB: string;
  priceB: number | null;
  currencyB: Currency;
  urlB: string | null;
  attributesB: AttributeSummary;
  classification: MatchClassification;
  reason: string;
  sharedSignals: string[];
  blockingDifferences: string[];
  missingAttributes: string[];
  suggestion: ActionSuggestion;
  score: number;
  scoreExplanation: string[];
};

type DiagnoseReport = {
  generatedAt: string;
  dryRun: true;
  source: string;
  stores: TargetStoreSlug[];
  limit: number;
  totals: {
    targetsEvaluated: number;
    pairComparisons: number;
    variantColor: number;
    variantCapacity: number;
    differentModel: number;
    falsePositive: number;
    safeExactCandidate: number;
    needsColorConfirmation: number;
    needsCapacityConfirmation: number;
    warnings: number;
    errors: number;
  };
  pairs: DiagnosticPair[];
};

type Options = {
  stores: TargetStoreSlug[];
  limit: number;
};

type ReviewDecisionSuggestion =
  | "approve_match"
  | "needs_manual_review"
  | "keep_separate_variant"
  | "reject_match";

type ReviewRow = {
  target: string;
  tienda_a: TargetStoreSlug;
  producto_a: string;
  precio_a: string;
  url_a: string;
  atributos_a: string;
  atributos_confirmados_a: string;
  atributos_inferidos_a: string;
  evidencia_a: string;
  fuentes_a: string;
  tienda_b: TargetStoreSlug;
  producto_b: string;
  precio_b: string;
  url_b: string;
  atributos_b: string;
  atributos_confirmados_b: string;
  atributos_inferidos_b: string;
  evidencia_b: string;
  fuentes_b: string;
  clasificacion_actual: MatchClassification;
  razon: string;
  diferencias_bloqueantes: string;
  atributos_faltantes: string;
  score_explicable: string;
  decision_sugerida: ReviewDecisionSuggestion;
  manual_decision: "";
  score: number;
  sharedSignals: string[];
};

type ManualReviewReport = {
  generatedAt: string;
  dryRun: true;
  source: string;
  stores: TargetStoreSlug[];
  limit: number;
  totals: {
    pairsRead: number;
    falsePositiveExcluded: number;
    lowConfidenceExcluded: number;
    reviewRows: number;
    variantColor: number;
    variantCapacity: number;
    differentModel: number;
    possibleMatchSuggestions: number;
    attributeReviewSuggestions: number;
    keepSeparateVariantSuggestions: number;
    likelyRejectSuggestions: number;
  };
  rows: ReviewRow[];
  summaries: TargetReviewSummary[];
};

type TargetReviewSummary = {
  target: string;
  rows: number;
  bestScore: number;
  stores: TargetStoreSlug[];
  classifications: string;
  suggestedDecisions: string;
  topBlockingDifferences: string;
};

const REPORT_DIR = path.join(process.cwd(), "data", "import");
const SOURCE_PATH = path.join(REPORT_DIR, "match-diagnose-report.json");
const MIN_REVIEW_SCORE = 25;

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const source = await readDiagnoseReport(SOURCE_PATH);
  const pairs = source.pairs.filter(
    (pair) =>
      options.stores.includes(pair.storeA) && options.stores.includes(pair.storeB),
  );
  const reviewRows = pairs
    .filter(isReviewCandidate)
    .sort((left, right) => reviewScore(right) - reviewScore(left))
    .slice(0, options.limit)
    .map(toReviewRow);
  const report = buildReport({
    options,
    pairs,
    rows: reviewRows,
  });

  await writeReport(report);
  printReport(report);
}

function isReviewCandidate(pair: DiagnosticPair) {
  if (pair.classification === "false_positive") return false;
  if (pair.classification === "exact_match_same_store_duplicate") return false;
  if (pair.score >= MIN_REVIEW_SCORE) return true;
  return (
    pair.suggestion === "safe_exact_candidate" ||
    pair.suggestion === "needs_color_confirmation" ||
    pair.suggestion === "needs_capacity_confirmation"
  );
}

function toReviewRow(pair: DiagnosticPair): ReviewRow {
  return {
    target: pair.target,
    tienda_a: pair.storeA,
    producto_a: pair.productA,
    precio_a: formatPrice(pair.priceA, pair.currencyA),
    url_a: pair.urlA ?? "",
    atributos_a: serializeAttributes(pair.attributesA),
    atributos_confirmados_a: serializeEvidenceAttributes(
      pair.attributesA,
      "confirmed",
    ),
    atributos_inferidos_a: serializeEvidenceAttributes(pair.attributesA, "inferred"),
    evidencia_a: serializeEvidenceSnippets(pair.attributesA, "confirmed"),
    fuentes_a: serializeEvidenceSources(pair.attributesA),
    tienda_b: pair.storeB,
    producto_b: pair.productB,
    precio_b: formatPrice(pair.priceB, pair.currencyB),
    url_b: pair.urlB ?? "",
    atributos_b: serializeAttributes(pair.attributesB),
    atributos_confirmados_b: serializeEvidenceAttributes(
      pair.attributesB,
      "confirmed",
    ),
    atributos_inferidos_b: serializeEvidenceAttributes(pair.attributesB, "inferred"),
    evidencia_b: serializeEvidenceSnippets(pair.attributesB, "confirmed"),
    fuentes_b: serializeEvidenceSources(pair.attributesB),
    clasificacion_actual: pair.classification,
    razon: pair.reason,
    diferencias_bloqueantes: pair.blockingDifferences.join(" | "),
    atributos_faltantes: pair.missingAttributes.join(" | "),
    score_explicable: `score=${pair.score}; ${pair.scoreExplanation.join(" | ")}`,
    decision_sugerida: suggestDecision(pair),
    manual_decision: "",
    score: pair.score,
    sharedSignals: pair.sharedSignals,
  };
}

function suggestDecision(pair: DiagnosticPair): ReviewDecisionSuggestion {
  if (hasRealCompatibleCoreEvidence(pair)) {
    return "approve_match";
  }

  if (hasConfirmedVariantConflict(pair)) {
    return "keep_separate_variant";
  }

  if (pair.classification === "different_model" && pair.score < 55) {
    return "reject_match";
  }

  if (
    pair.suggestion === "needs_color_confirmation" ||
    pair.suggestion === "needs_capacity_confirmation" ||
    pair.classification === "variant_color" ||
    pair.classification === "variant_capacity" ||
    pair.classification === "different_model"
  ) {
    return "needs_manual_review";
  }

  return "reject_match";
}

function buildReport({
  options,
  pairs,
  rows,
}: {
  options: Options;
  pairs: DiagnosticPair[];
  rows: ReviewRow[];
}): ManualReviewReport {
  const lowConfidenceExcluded = pairs.filter(
    (pair) =>
      pair.classification !== "false_positive" &&
      pair.classification !== "exact_match_same_store_duplicate" &&
      !isReviewCandidate(pair),
  ).length;

  return {
    generatedAt: new Date().toISOString(),
    dryRun: true,
    source: "data/import/match-diagnose-report.json",
    stores: options.stores,
    limit: options.limit,
    totals: {
      pairsRead: pairs.length,
      falsePositiveExcluded: pairs.filter(
        (pair) => pair.classification === "false_positive",
      ).length,
      lowConfidenceExcluded,
      reviewRows: rows.length,
      variantColor: rows.filter((row) => row.clasificacion_actual === "variant_color")
        .length,
      variantCapacity: rows.filter(
        (row) => row.clasificacion_actual === "variant_capacity",
      ).length,
      differentModel: rows.filter(
        (row) => row.clasificacion_actual === "different_model",
      ).length,
      possibleMatchSuggestions: rows.filter(
        (row) => row.decision_sugerida === "approve_match",
      ).length,
      attributeReviewSuggestions: rows.filter(
        (row) => row.decision_sugerida === "needs_manual_review",
      ).length,
      keepSeparateVariantSuggestions: rows.filter(
        (row) => row.decision_sugerida === "keep_separate_variant",
      ).length,
      likelyRejectSuggestions: rows.filter(
        (row) => row.decision_sugerida === "reject_match",
      ).length,
    },
    rows,
    summaries: buildSummaries(rows),
  };
}

function buildSummaries(rows: ReviewRow[]) {
  const rowsByTarget = groupBy(rows, (row) => row.target);
  return Array.from(rowsByTarget.entries())
    .map(([target, targetRows]) => ({
      target,
      rows: targetRows.length,
      bestScore: Math.max(...targetRows.map((row) => row.score)),
      stores: uniqueSorted(
        targetRows.flatMap((row) => [row.tienda_a, row.tienda_b]),
      ),
      classifications: serializeCounts(
        countValues(targetRows.map((row) => row.clasificacion_actual)),
      ),
      suggestedDecisions: serializeCounts(
        countValues(targetRows.map((row) => row.decision_sugerida)),
      ),
      topBlockingDifferences: topBlockingDifferences(targetRows),
    }))
    .sort((left, right) => right.bestScore - left.bestScore || right.rows - left.rows);
}

function topBlockingDifferences(rows: ReviewRow[]) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const difference of row.diferencias_bloqueantes.split(" | ")) {
      if (!difference) continue;
      const key = difference.split(":")[0] ?? difference;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, 6)
    .map(([key, count]) => `${key}:${count}`)
    .join(" | ");
}

async function readDiagnoseReport(filePath: string): Promise<DiagnoseReport> {
  const raw = await readFile(filePath, "utf8");
  const parsed = JSON.parse(raw) as DiagnoseReport;
  if (!Array.isArray(parsed.pairs)) {
    throw new Error(
      "No se encontro data/import/match-diagnose-report.json valido. Ejecuta primero ingest:match-diagnose-report.",
    );
  }
  return parsed;
}

async function writeReport(report: ManualReviewReport) {
  await mkdir(REPORT_DIR, { recursive: true });
  await Promise.all([
    writeFile(
      path.join(REPORT_DIR, "manual-match-review.json"),
      `${JSON.stringify(report, null, 2)}\n`,
    ),
    writeFile(
      path.join(REPORT_DIR, "manual-match-review.csv"),
      manualReviewCsv(report.rows),
    ),
    writeFile(
      path.join(REPORT_DIR, "manual-match-review-summary.csv"),
      manualReviewSummaryCsv(report.summaries),
    ),
  ]);
}

function manualReviewCsv(rows: ReviewRow[]) {
  return toCsv(
    [
      "target",
      "tienda_a",
      "producto_a",
      "precio_a",
      "url_a",
      "atributos_a",
      "atributos_confirmados_a",
      "atributos_inferidos_a",
      "evidencia_a",
      "fuentes_a",
      "tienda_b",
      "producto_b",
      "precio_b",
      "url_b",
      "atributos_b",
      "atributos_confirmados_b",
      "atributos_inferidos_b",
      "evidencia_b",
      "fuentes_b",
      "clasificacion_actual",
      "razon",
      "diferencias_bloqueantes",
      "atributos_faltantes",
      "score_explicable",
      "decision_sugerida",
      "manual_decision",
    ],
    rows.map((row) => [
      row.target,
      row.tienda_a,
      row.producto_a,
      row.precio_a,
      row.url_a,
      row.atributos_a,
      row.atributos_confirmados_a,
      row.atributos_inferidos_a,
      row.evidencia_a,
      row.fuentes_a,
      row.tienda_b,
      row.producto_b,
      row.precio_b,
      row.url_b,
      row.atributos_b,
      row.atributos_confirmados_b,
      row.atributos_inferidos_b,
      row.evidencia_b,
      row.fuentes_b,
      row.clasificacion_actual,
      row.razon,
      row.diferencias_bloqueantes,
      row.atributos_faltantes,
      row.score_explicable,
      row.decision_sugerida,
      row.manual_decision,
    ]),
  );
}

function manualReviewSummaryCsv(summaries: TargetReviewSummary[]) {
  return toCsv(
    [
      "target",
      "rows",
      "best_score",
      "stores",
      "classifications",
      "suggested_decisions",
      "top_blocking_differences",
    ],
    summaries.map((summary) => [
      summary.target,
      String(summary.rows),
      String(summary.bestScore),
      summary.stores.join("|"),
      summary.classifications,
      summary.suggestedDecisions,
      summary.topBlockingDifferences,
    ]),
  );
}

function printReport(report: ManualReviewReport) {
  console.log("Revision manual de matches candidatos (dry-run)");
  console.log(`- fuente: ${report.source}`);
  console.log(`- tiendas: ${report.stores.join(", ")}`);
  console.log(`- limite filas revision: ${report.limit}`);
  console.log(`- pares leidos: ${report.totals.pairsRead}`);
  console.log(`- falsos positivos excluidos: ${report.totals.falsePositiveExcluded}`);
  console.log(`- baja confianza excluidos: ${report.totals.lowConfidenceExcluded}`);
  console.log(`- filas para revision: ${report.totals.reviewRows}`);
  console.log(`- variant_color: ${report.totals.variantColor}`);
  console.log(`- variant_capacity: ${report.totals.variantCapacity}`);
  console.log(`- different_model: ${report.totals.differentModel}`);
  console.log(
    `- approve_match sugerido: ${report.totals.possibleMatchSuggestions}`,
  );
  console.log(
    `- needs_manual_review: ${report.totals.attributeReviewSuggestions}`,
  );
  console.log(
    `- keep_separate_variant: ${report.totals.keepSeparateVariantSuggestions}`,
  );
  console.log(`- reject_match: ${report.totals.likelyRejectSuggestions}`);
  console.log("- JSON: data/import/manual-match-review.json");
  console.log("- CSV: data/import/manual-match-review.csv");
  console.log("- resumen CSV: data/import/manual-match-review-summary.csv");
}

function serializeAttributes(attributes: AttributeSummary) {
  return [
    `brand=${attributes.brand}`,
    `category=${attributes.category}`,
    `model=${attributes.modelKey}`,
    `sku=${attributes.sku ?? ""}`,
    `commercial_model=${attributes.commercialModel ?? ""}`,
    `color=${attributes.colors.join("|")}`,
    `ram=${attributes.ram.join("|")}`,
    `storage=${attributes.storage.join("|")}`,
    `connectivity=${attributes.connectivity.join("|")}`,
    `sim=${attributes.sim.join("|")}`,
    `version=${attributes.versionVariant.join("|")}`,
    `spec=${attributes.accessorySpecs.join("|")}`,
    `notes=${attributes.normalizationNotes.join("|")}`,
  ].join("; ");
}

function serializeEvidenceAttributes(
  attributes: AttributeSummary,
  mode: "confirmed" | "inferred",
) {
  const grouped = groupEvidenceByAttribute(filterEvidence(attributes, mode));
  return Array.from(grouped.entries())
    .map(([attribute, values]) => `${attribute}=${values.join("|")}`)
    .join("; ");
}

function serializeEvidenceSnippets(
  attributes: AttributeSummary,
  mode: "confirmed" | "inferred",
) {
  return filterEvidence(attributes, mode)
    .slice(0, 12)
    .map(
      (item) =>
        `${item.attribute}:${item.value}@${item.source} -> ${item.snippet.slice(0, 140)}`,
    )
    .join(" | ");
}

function serializeEvidenceSources(attributes: AttributeSummary) {
  const sources = uniqueSorted(
    (attributes.evidence ?? [])
      .filter((item) => item.source !== "target_query")
      .map((item) => item.source),
  );
  return sources.join("|");
}

function filterEvidence(
  attributes: AttributeSummary,
  mode: "confirmed" | "inferred",
) {
  return (attributes.evidence ?? []).filter((item) =>
    mode === "confirmed"
      ? item.source !== "target_query"
      : item.source === "target_query",
  );
}

function groupEvidenceByAttribute(evidence: AttributeEvidence[]) {
  const grouped = new Map<string, string[]>();
  for (const item of evidence) {
    const values = grouped.get(item.attribute) ?? [];
    if (!values.includes(item.value)) values.push(item.value);
    grouped.set(item.attribute, values);
  }
  return grouped;
}

function hasRealCompatibleCoreEvidence(pair: DiagnosticPair) {
  if (
    pair.classification !== "cross_store_exact_match" &&
    pair.suggestion !== "safe_exact_candidate"
  ) {
    return false;
  }
  return (
    hasCompatibleConfirmedValue(pair.attributesA, pair.attributesB, "model") &&
    hasCompatibleConfirmedValue(pair.attributesA, pair.attributesB, "storage") &&
    hasCompatibleConfirmedValue(pair.attributesA, pair.attributesB, "color") &&
    !hasConfirmedVariantConflict(pair)
  );
}

function hasConfirmedVariantConflict(pair: DiagnosticPair) {
  return (
    hasConfirmedConflict(pair.attributesA, pair.attributesB, "color") ||
    hasConfirmedConflict(pair.attributesA, pair.attributesB, "storage") ||
    hasConfirmedAndroidRamConflict(pair) ||
    hasConfirmedConflict(pair.attributesA, pair.attributesB, "connectivity") ||
    hasConfirmedConflict(pair.attributesA, pair.attributesB, "version_variant") ||
    hasHardSimConflict(pair)
  );
}

function hasConfirmedAndroidRamConflict(pair: DiagnosticPair) {
  if (
    pair.attributesA.category === "celulares" &&
    pair.attributesB.category === "celulares" &&
    normalizeKey(pair.attributesA.brand) === "apple" &&
    normalizeKey(pair.attributesB.brand) === "apple"
  ) {
    return false;
  }
  return hasConfirmedConflict(pair.attributesA, pair.attributesB, "ram");
}

function hasHardSimConflict(pair: DiagnosticPair) {
  return pair.blockingDifferences.some((difference) =>
    difference.startsWith("sim_conflict"),
  );
}

function hasCompatibleConfirmedValue(
  left: AttributeSummary,
  right: AttributeSummary,
  attribute: EvidenceAttribute,
) {
  const leftValues = confirmedEvidenceValues(left, attribute);
  const rightValues = confirmedEvidenceValues(right, attribute);
  if (leftValues.length === 0 || rightValues.length === 0) return false;
  return intersection(leftValues, rightValues).length > 0;
}

function hasConfirmedConflict(
  left: AttributeSummary,
  right: AttributeSummary,
  attribute: EvidenceAttribute,
) {
  const leftValues = confirmedEvidenceValues(left, attribute);
  const rightValues = confirmedEvidenceValues(right, attribute);
  if (leftValues.length === 0 || rightValues.length === 0) return false;
  return intersection(leftValues, rightValues).length === 0;
}

function confirmedEvidenceValues(
  attributes: AttributeSummary,
  attribute: EvidenceAttribute,
) {
  const direct = filterEvidence(attributes, "confirmed")
    .filter((item) => item.attribute === attribute)
    .map((item) => normalizeEvidenceValue(attribute, item.value))
    .filter(Boolean);
  if (attribute === "model") {
    direct.push(
      ...filterEvidence(attributes, "confirmed")
        .filter(
          (item) =>
            item.attribute === "model_code" ||
            item.attribute === "commercial_model",
        )
        .map((item) => normalizeEvidenceValue(attribute, item.value))
        .filter(Boolean),
    );
  }
  return uniqueSorted(direct);
}

function normalizeEvidenceValue(attribute: EvidenceAttribute, value: string) {
  const normalized = normalizeKey(value);
  if (!normalized) return "";
  if (attribute === "model") {
    return normalized
      .split("-")
      .filter((token) => token.length > 1 || /\d/.test(token))
      .join("-");
  }
  return normalized;
}

function formatPrice(price: number | null, currency: Currency) {
  return price === null ? "" : `${currency} ${price}`;
}

function parseArgs(args: string[]): Options {
  const optionMap = new Map<string, string | boolean>();
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith("--")) continue;
    const key = arg.replace(/^--/, "");
    const next = args[index + 1];
    if (!next || next.startsWith("--")) {
      optionMap.set(key, true);
      continue;
    }
    optionMap.set(key, next);
    index += 1;
  }

  return {
    stores: parseStores(optionMap.get("stores")),
    limit: parseLimit(optionMap.get("limit")),
  };
}

function parseStores(value: string | boolean | undefined): TargetStoreSlug[] {
  const rawStores =
    typeof value === "string"
      ? value.split(",")
      : ["cellshop", "tupi", "megaelectronicos"];
  return rawStores.map((store) => {
    const trimmed = store.trim();
    if (
      trimmed === "cellshop" ||
      trimmed === "tupi" ||
      trimmed === "megaelectronicos"
    ) {
      return trimmed;
    }
    throw new Error(`Tienda no soportada para manual-match-review: ${trimmed}`);
  });
}

function parseLimit(value: string | boolean | undefined) {
  if (typeof value !== "string") return 50;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new Error("--limit debe ser un entero entre 1 y 500.");
  }
  return limit;
}

function reviewScore(pair: DiagnosticPair) {
  const classificationScore: Record<MatchClassification, number> = {
    cross_store_exact_match: 1000,
    variant_color: 700,
    variant_capacity: 650,
    different_model: 350,
    exact_match_same_store_duplicate: 0,
    false_positive: 0,
  };
  const suggestionScore: Record<ActionSuggestion, number> = {
    safe_exact_candidate: 200,
    needs_color_confirmation: 120,
    needs_capacity_confirmation: 100,
    different_model: 20,
    false_positive: 0,
  };
  return (
    classificationScore[pair.classification] +
    suggestionScore[pair.suggestion] +
    pair.score +
    pair.sharedSignals.length
  );
}

function groupBy<T>(items: T[], getKey: (item: T) => string) {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = getKey(item);
    const group = map.get(key) ?? [];
    group.push(item);
    map.set(key, group);
  }
  return map;
}

function uniqueSorted<T extends string>(values: T[]) {
  return Array.from(new Set(values)).sort();
}

function intersection(left: string[], right: string[]) {
  const rightSet = new Set(right);
  return Array.from(new Set(left.filter((value) => rightSet.has(value))));
}

function normalizeKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function countValues(values: string[]) {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
}

function serializeCounts(counts: Map<string, number>) {
  return Array.from(counts.entries())
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([key, count]) => `${key}:${count}`)
    .join(" | ");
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
