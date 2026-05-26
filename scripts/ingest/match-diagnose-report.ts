import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type {
  CategorySlug,
  Currency,
  ProductMatchIdentity,
  StoreSlug,
} from "./types";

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

type Options = {
  stores: TargetStoreSlug[];
  limit: number;
};

type EnrichedAttributes = {
  sku: string | null;
  commercialModel: string | null;
  color: string[];
  ram: string[];
  storage: string[];
  connectivity: string[];
  sim: string[];
  versionVariant: string[];
  shortDescription: string | null;
  specifications: Record<string, string>;
  normalizationNotes?: string[];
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

type SourceCandidate = {
  target: string;
  query: string;
  store: TargetStoreSlug;
  productNormalizedName: string;
  price: number | null;
  currency: Currency;
  url: string | null;
};

type SourceRow = {
  candidate: SourceCandidate;
  enrichedProduct: string;
  brand: string;
  category: CategorySlug;
  price: number | null;
  currency: Currency;
  imageUrl: string | null;
  attributes: EnrichedAttributes;
  detectedAttributes: string[];
  missingAttributes: string[];
  warnings: string[];
  errors: string[];
  match: ProductMatchIdentity;
  classification: string;
  reason: string;
  sharedSignals: string[];
  differences: string[];
};

type SourceReport = {
  generatedAt: string;
  source: string;
  stores: TargetStoreSlug[];
  limit: number;
  results: SourceRow[];
};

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
  evidence: AttributeEvidence[];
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

type TargetSummary = {
  target: string;
  storesCompared: TargetStoreSlug[];
  candidatesCompared: number;
  pairComparisons: number;
  crossStoreExactMatch: number;
  exactMatchSameStoreDuplicate: number;
  variantColor: number;
  variantCapacity: number;
  differentModel: number;
  falsePositive: number;
  safeExactCandidate: number;
  needsColorConfirmation: number;
  needsCapacityConfirmation: number;
  topBlockingDifferences: string[];
  bestPairs: Array<{
    storeA: TargetStoreSlug;
    productA: string;
    storeB: TargetStoreSlug;
    productB: string;
    classification: MatchClassification;
    suggestion: ActionSuggestion;
    score: number;
    reason: string;
  }>;
  bestPairsNeedingConfirmation: Array<{
    storeA: TargetStoreSlug;
    productA: string;
    storeB: TargetStoreSlug;
    productB: string;
    suggestion: ActionSuggestion;
    score: number;
    blockingDifferences: string[];
  }>;
  previousNeedsCapacityConfirmation: number | null;
  needsCapacityConfirmationDelta: number | null;
  diagnosis: string;
};

type DiagnoseReport = {
  generatedAt: string;
  dryRun: true;
  source: string;
  stores: TargetStoreSlug[];
  limit: number;
  totals: {
    sourceRowsRead: number;
    uniqueCandidates: number;
    duplicateRowsCollapsed: number;
    targetsEvaluated: number;
    pairComparisons: number;
    crossStoreExactMatch: number;
    exactMatchSameStoreDuplicate: number;
    variantColor: number;
    variantCapacity: number;
    differentModel: number;
    falsePositive: number;
    safeExactCandidate: number;
    needsColorConfirmation: number;
    needsCapacityConfirmation: number;
    previousNeedsCapacityConfirmation: number | null;
    needsCapacityConfirmationDelta: number | null;
    warnings: number;
    errors: number;
  };
  targetSummaries: TargetSummary[];
  pairs: DiagnosticPair[];
};

type ClassificationResult = {
  classification: MatchClassification;
  reason: string;
  sharedSignals: string[];
  blockingDifferences: string[];
  missingAttributes: string[];
  suggestion: ActionSuggestion;
  score: number;
  scoreExplanation: string[];
};

const REPORT_DIR = path.join(process.cwd(), "data", "import");
const SOURCE_REPORT_PATH = path.join(REPORT_DIR, "target-enrich-report.json");

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const source = await readSourceReport(SOURCE_REPORT_PATH);
  const previousReport = await readPreviousDiagnoseReport();
  const filtered = source.results.filter((row) =>
    options.stores.includes(row.candidate.store),
  );
  const uniqueCandidates = selectUniqueCandidates(filtered, options);
  const pairs = buildDiagnosticPairs(uniqueCandidates);
  const report = buildReport({
    options,
    uniqueCandidates,
    pairs,
    sourceRowsRead: filtered.length,
    previousReport,
  });

  await writeReport(report);
  printReport(report);
}

function buildDiagnosticPairs(rows: SourceRow[]) {
  const pairs: DiagnosticPair[] = [];
  const rowsByTarget = groupBy(rows, (row) => row.candidate.target);

  for (const targetRows of rowsByTarget.values()) {
    const sortedRows = [...targetRows].sort((left, right) =>
      left.candidate.store.localeCompare(right.candidate.store),
    );

    for (let leftIndex = 0; leftIndex < sortedRows.length; leftIndex += 1) {
      for (
        let rightIndex = leftIndex + 1;
        rightIndex < sortedRows.length;
        rightIndex += 1
      ) {
        const left = sortedRows[leftIndex];
        const right = sortedRows[rightIndex];
        if (left.candidate.store === right.candidate.store) continue;

        const classification = classifyPair(left, right);
        pairs.push({
          target: left.candidate.target,
          storeA: left.candidate.store,
          productA: displayProductName(left),
          priceA: rowPrice(left),
          currencyA: rowCurrency(left),
          urlA: left.candidate.url,
          attributesA: summarizeAttributes(left),
          storeB: right.candidate.store,
          productB: displayProductName(right),
          priceB: rowPrice(right),
          currencyB: rowCurrency(right),
          urlB: right.candidate.url,
          attributesB: summarizeAttributes(right),
          ...classification,
        });
      }
    }
  }

  return pairs.sort((left, right) => pairScore(right) - pairScore(left));
}

function classifyPair(left: SourceRow, right: SourceRow): ClassificationResult {
  const sharedSignals = sharedSignalsFor(left, right);
  const blockingDifferences = blockingDifferencesFor(left, right);
  const missingAttributes = missingAttributesFor(left, right);
  const score = scorePair(left, right, sharedSignals, blockingDifferences);
  const hasComparableSignal = sharedSignals.some((signal) =>
    signal.startsWith("model:") ||
    signal.startsWith("token:") ||
    signal.startsWith("sku:") ||
    signal.startsWith("commercial_model:"),
  );

  if (left.candidate.store === right.candidate.store) {
    return {
      classification: "exact_match_same_store_duplicate",
      reason:
        "Misma tienda. Sirve para diagnosticar duplicados internos, no comparacion entre tiendas.",
      sharedSignals,
      blockingDifferences,
      missingAttributes,
      suggestion: "false_positive",
      score: score.value,
      scoreExplanation: score.explanation,
    };
  }

  if (left.match.exactKey === right.match.exactKey) {
    return {
      classification: "cross_store_exact_match",
      reason:
        "Coinciden marca, categoria, modelo, RAM, almacenamiento, conectividad, SIM, color y variante enriquecida.",
      sharedSignals,
      blockingDifferences,
      missingAttributes,
      suggestion: "safe_exact_candidate",
      score: score.value,
      scoreExplanation: score.explanation,
    };
  }

  if (normalizeKey(left.category) !== normalizeKey(right.category)) {
    return {
      classification: "false_positive",
      reason: `Categorias distintas (${left.category} vs ${right.category}).`,
      sharedSignals,
      blockingDifferences,
      missingAttributes,
      suggestion: "false_positive",
      score: score.value,
      scoreExplanation: score.explanation,
    };
  }

  if (normalizeKey(left.brand) !== normalizeKey(right.brand)) {
    return {
      classification: "false_positive",
      reason: `Marcas distintas (${left.brand} vs ${right.brand}).`,
      sharedSignals,
      blockingDifferences,
      missingAttributes,
      suggestion: "false_positive",
      score: score.value,
      scoreExplanation: score.explanation,
    };
  }

  if (left.match.modelKey === right.match.modelKey) {
    if (hasCapacityDifference(left, right)) {
      return {
        classification: "variant_capacity",
        reason:
          "Mismo modelo base, pero cambia o falta RAM, almacenamiento, conectividad, SIM o variante.",
        sharedSignals,
        blockingDifferences,
        missingAttributes,
        suggestion: needsCapacityConfirmation(left, right, blockingDifferences)
          ? "needs_capacity_confirmation"
          : "different_model",
        score: score.value,
        scoreExplanation: score.explanation,
      };
    }

    if (hasColorDifference(left.match.colors, right.match.colors)) {
      return {
        classification: "variant_color",
        reason:
          "Mismo modelo base, pero cambia el color o falta color en uno de los productos.",
        sharedSignals,
        blockingDifferences,
        missingAttributes,
        suggestion: hasColorMissing(blockingDifferences)
          ? "needs_color_confirmation"
          : "different_model",
        score: score.value,
        scoreExplanation: score.explanation,
      };
    }
  }

  if (isSameFamilyDifferentModel(left, right)) {
    return {
      classification: "different_model",
      reason:
        "Comparten marca/categoria y familia, pero el modelo o version exacta cambia.",
      sharedSignals,
      blockingDifferences,
      missingAttributes,
      suggestion: needsCapacityConfirmation(left, right, blockingDifferences)
        ? "needs_capacity_confirmation"
        : "different_model",
      score: score.value,
      scoreExplanation: score.explanation,
    };
  }

  return {
    classification: hasComparableSignal ? "different_model" : "false_positive",
    reason: hasComparableSignal
      ? "Comparten alguna senal fuerte, pero el modelo exacto no coincide."
      : "La similitud viene de terminos genericos o insuficientes; no es comparable con seguridad.",
    sharedSignals,
    blockingDifferences,
    missingAttributes,
    suggestion: hasComparableSignal ? "different_model" : "false_positive",
    score: score.value,
    scoreExplanation: score.explanation,
  };
}

function buildReport({
  options,
  uniqueCandidates,
  pairs,
  sourceRowsRead,
  previousReport,
}: {
  options: Options;
  uniqueCandidates: SourceRow[];
  pairs: DiagnosticPair[];
  sourceRowsRead: number;
  previousReport: DiagnoseReport | null;
}): DiagnoseReport {
  const counts = countPairs(pairs);
  const suggestionCounts = countSuggestions(pairs);
  const targetsEvaluated = new Set(uniqueCandidates.map((row) => row.candidate.target));
  const warnings = uniqueCandidates.reduce(
    (total, row) => total + row.warnings.length,
    0,
  );
  const errors = uniqueCandidates.reduce((total, row) => total + row.errors.length, 0);

  return {
    generatedAt: new Date().toISOString(),
    dryRun: true,
    source: "data/import/target-enrich-report.json",
    stores: options.stores,
    limit: options.limit,
    totals: {
      sourceRowsRead,
      uniqueCandidates: uniqueCandidates.length,
      duplicateRowsCollapsed: sourceRowsRead - uniqueCandidates.length,
      targetsEvaluated: targetsEvaluated.size,
      pairComparisons: pairs.length,
      crossStoreExactMatch: counts.cross_store_exact_match,
      exactMatchSameStoreDuplicate: counts.exact_match_same_store_duplicate,
      variantColor: counts.variant_color,
      variantCapacity: counts.variant_capacity,
      differentModel: counts.different_model,
      falsePositive: counts.false_positive,
      safeExactCandidate: suggestionCounts.safe_exact_candidate,
      needsColorConfirmation: suggestionCounts.needs_color_confirmation,
      needsCapacityConfirmation: suggestionCounts.needs_capacity_confirmation,
      previousNeedsCapacityConfirmation:
        previousReport?.totals.needsCapacityConfirmation ?? null,
      needsCapacityConfirmationDelta:
        previousReport === null
          ? null
          : suggestionCounts.needs_capacity_confirmation -
            previousReport.totals.needsCapacityConfirmation,
      warnings,
      errors,
    },
    targetSummaries: buildTargetSummaries(uniqueCandidates, pairs, previousReport),
    pairs,
  };
}

function buildTargetSummaries(
  rows: SourceRow[],
  pairs: DiagnosticPair[],
  previousReport: DiagnoseReport | null,
) {
  const rowsByTarget = groupBy(rows, (row) => row.candidate.target);
  const pairsByTarget = groupBy(pairs, (pair) => pair.target);
  const previousSummaryByTarget = new Map(
    (previousReport?.targetSummaries ?? []).map((summary) => [
      summary.target,
      summary,
    ]),
  );

  return Array.from(rowsByTarget.entries())
    .map(([target, targetRows]): TargetSummary => {
      const targetPairs = pairsByTarget.get(target) ?? [];
      const pairCounts = countPairs(targetPairs);
      const suggestionCounts = countSuggestions(targetPairs);
      const previousNeeds =
        previousSummaryByTarget.get(target)?.needsCapacityConfirmation ?? null;
      const storesCompared = uniqueSorted(
        targetRows.map((row) => row.candidate.store),
      );

      return {
        target,
        storesCompared,
        candidatesCompared: targetRows.length,
        pairComparisons: targetPairs.length,
        crossStoreExactMatch: pairCounts.cross_store_exact_match,
        exactMatchSameStoreDuplicate: pairCounts.exact_match_same_store_duplicate,
        variantColor: pairCounts.variant_color,
        variantCapacity: pairCounts.variant_capacity,
        differentModel: pairCounts.different_model,
        falsePositive: pairCounts.false_positive,
        safeExactCandidate: suggestionCounts.safe_exact_candidate,
        needsColorConfirmation: suggestionCounts.needs_color_confirmation,
        needsCapacityConfirmation: suggestionCounts.needs_capacity_confirmation,
        topBlockingDifferences: topBlockingDifferences(targetPairs),
        bestPairs: targetPairs.slice(0, 5).map((pair) => ({
          storeA: pair.storeA,
          productA: pair.productA,
          storeB: pair.storeB,
          productB: pair.productB,
          classification: pair.classification,
          suggestion: pair.suggestion,
          score: pair.score,
          reason: pair.reason,
        })),
        bestPairsNeedingConfirmation: targetPairs
          .filter(
            (pair) =>
              pair.suggestion === "needs_capacity_confirmation" ||
              pair.suggestion === "needs_color_confirmation",
          )
          .slice(0, 5)
          .map((pair) => ({
            storeA: pair.storeA,
            productA: pair.productA,
            storeB: pair.storeB,
            productB: pair.productB,
            suggestion: pair.suggestion,
            score: pair.score,
            blockingDifferences: pair.blockingDifferences,
          })),
        previousNeedsCapacityConfirmation: previousNeeds,
        needsCapacityConfirmationDelta:
          previousNeeds === null
            ? null
            : suggestionCounts.needs_capacity_confirmation - previousNeeds,
        diagnosis: targetDiagnosis(targetPairs),
      };
    })
    .sort((left, right) => right.pairComparisons - left.pairComparisons);
}

function selectUniqueCandidates(rows: SourceRow[], options: Options) {
  const byStoreCount = new Map<TargetStoreSlug, number>();
  const selected: SourceRow[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const url = normalizeUrl(row.candidate.url ?? "");
    if (!url) continue;
    const key = `${row.candidate.target}|${row.candidate.store}|${url}`;
    if (seen.has(key)) continue;

    const storeCount = byStoreCount.get(row.candidate.store) ?? 0;
    if (storeCount >= options.limit) continue;

    seen.add(key);
    byStoreCount.set(row.candidate.store, storeCount + 1);
    selected.push(row);
  }

  return selected;
}

function summarizeAttributes(row: SourceRow): AttributeSummary {
  return {
    brand: row.brand,
    category: row.category,
    modelKey: row.match.modelKey,
    exactKey: row.match.exactKey,
    sku: row.attributes.sku,
    commercialModel: row.attributes.commercialModel,
    colors: row.match.colors,
    ram: row.match.ram,
    storage: row.match.storage,
    connectivity: row.match.connectivity,
    sim: row.match.sim,
    versionVariant: row.attributes.versionVariant,
    accessorySpecs: row.match.accessorySpecs,
    normalizationNotes: row.attributes.normalizationNotes ?? [],
    evidence: row.attributes.evidence ?? [],
  };
}

function sharedSignalsFor(left: SourceRow, right: SourceRow) {
  const signals = new Set<string>();
  if (normalizeKey(left.brand) === normalizeKey(right.brand)) {
    signals.add(`brand:${left.brand}`);
  }
  if (normalizeKey(left.category) === normalizeKey(right.category)) {
    signals.add(`category:${left.category}`);
  }
  if (left.match.modelKey === right.match.modelKey) {
    signals.add(`model:${left.match.modelKey}`);
  }
  if (
    left.attributes.sku &&
    right.attributes.sku &&
    normalizeKey(left.attributes.sku) === normalizeKey(right.attributes.sku)
  ) {
    signals.add(`sku:${left.attributes.sku}`);
  }
  if (
    left.attributes.commercialModel &&
    right.attributes.commercialModel &&
    normalizeKey(left.attributes.commercialModel) ===
      normalizeKey(right.attributes.commercialModel)
  ) {
    signals.add(`commercial_model:${left.attributes.commercialModel}`);
  }
  for (const code of intersection(modelCodesFor(left), modelCodesFor(right))) {
    signals.add(`model_code:${code}`);
  }
  for (const token of intersection(modelTokens(left.match), modelTokens(right.match))) {
    signals.add(`token:${token}`);
  }
  for (const value of intersection(left.match.storage, right.match.storage)) {
    signals.add(`storage:${value}`);
  }
  for (const value of intersection(left.match.ram, right.match.ram)) {
    signals.add(`ram:${value}`);
  }
  for (const value of intersection(left.match.colors, right.match.colors)) {
    signals.add(`color:${value}`);
  }
  for (const value of intersection(left.match.connectivity, right.match.connectivity)) {
    signals.add(`connectivity:${value}`);
  }
  for (const value of intersection(left.match.sim, right.match.sim)) {
    signals.add(`sim:${value}`);
  }
  if (sameSet(left.match.sim, right.match.sim) && left.match.sim.length > 0) {
    signals.add("sim_equivalent_normalized");
  } else if (isSimEquivalentOrNeedsConfirmation(left.match.sim, right.match.sim)) {
    signals.add("sim_needs_confirmation");
  }
  for (const note of intersection(
    left.attributes.normalizationNotes ?? [],
    right.attributes.normalizationNotes ?? [],
  )) {
    signals.add(note);
  }
  for (const value of intersection(left.match.accessorySpecs, right.match.accessorySpecs)) {
    signals.add(`variant:${value}`);
  }
  return Array.from(signals).slice(0, 30);
}

function blockingDifferencesFor(left: SourceRow, right: SourceRow) {
  const differences: string[] = [];
  pushDifference(differences, "brand", [left.brand], [right.brand]);
  pushDifference(differences, "category", [left.category], [right.category]);
  pushDifference(differences, "model", [left.match.modelKey], [right.match.modelKey]);
  pushDifference(differences, "color", left.match.colors, right.match.colors);
  pushDifference(differences, "storage", left.match.storage, right.match.storage);
  if (!isIgnorableAppleRamDifference(left, right)) {
    pushDifference(differences, "ram", left.match.ram, right.match.ram);
  }
  pushDifference(
    differences,
    "connectivity",
    left.match.connectivity,
    right.match.connectivity,
  );
  pushSimDifference(differences, left.match.sim, right.match.sim);
  pushDifference(differences, "variant", left.match.accessorySpecs, right.match.accessorySpecs);
  pushModelCodeDifference(differences, left, right);
  return differences;
}

function missingAttributesFor(left: SourceRow, right: SourceRow) {
  const missing: string[] = [];
  addMissing(missing, "sku", "A", valueList(left.attributes.sku));
  addMissing(missing, "sku", "B", valueList(right.attributes.sku));
  addMissing(
    missing,
    "commercial_model",
    "A",
    valueList(left.attributes.commercialModel),
  );
  addMissing(
    missing,
    "commercial_model",
    "B",
    valueList(right.attributes.commercialModel),
  );
  addMissing(missing, "color", "A", left.match.colors);
  addMissing(missing, "color", "B", right.match.colors);
  addMissing(missing, "ram", "A", left.match.ram);
  addMissing(missing, "ram", "B", right.match.ram);
  addMissing(missing, "storage", "A", left.match.storage);
  addMissing(missing, "storage", "B", right.match.storage);
  addMissing(missing, "connectivity", "A", left.match.connectivity);
  addMissing(missing, "connectivity", "B", right.match.connectivity);
  addMissing(missing, "sim", "A", left.match.sim);
  addMissing(missing, "sim", "B", right.match.sim);
  addMissing(missing, "variant", "A", left.match.accessorySpecs);
  addMissing(missing, "variant", "B", right.match.accessorySpecs);
  return missing;
}

function addMissing(
  missing: string[],
  field: string,
  side: "A" | "B",
  values: string[],
) {
  if (values.length > 0) return;
  missing.push(`${field}_missing_in_${side.toLowerCase()}`);
}

function scorePair(
  left: SourceRow,
  right: SourceRow,
  sharedSignals: string[],
  blockingDifferences: string[],
) {
  let score = 0;
  const explanation: string[] = [];

  const add = (points: number, reason: string) => {
    score += points;
    explanation.push(`${points > 0 ? "+" : ""}${points} ${reason}`);
  };

  if (normalizeKey(left.brand) === normalizeKey(right.brand)) {
    add(15, "misma marca");
  } else {
    add(-30, "marca distinta");
  }

  if (normalizeKey(left.category) === normalizeKey(right.category)) {
    add(15, "misma categoria");
  } else {
    add(-30, "categoria distinta");
  }

  if (left.match.exactKey === right.match.exactKey) {
    add(40, "exactKey enriquecido igual");
  }

  if (left.match.modelKey === right.match.modelKey) {
    add(25, "modelo normalizado igual");
  } else {
    const sharedStrongTokens = intersection(
      modelTokens(left.match),
      modelTokens(right.match),
    ).filter(isStrongModelToken);
    if (sharedStrongTokens.length > 0) {
      add(Math.min(20, sharedStrongTokens.length * 5), "tokens fuertes compartidos");
    } else {
      add(-20, "modelo normalizado distinto sin token fuerte");
    }
  }

  scoreAttribute(left.match.storage, right.match.storage, "almacenamiento", add, 10, -12);
  if (isIgnorableAppleRamDifference(left, right)) {
    add(0, "RAM de iPhone ausente en una tienda; no bloquea");
  } else {
    scoreAttribute(left.match.ram, right.match.ram, "RAM", add, 8, -10);
  }
  scoreAttribute(left.match.colors, right.match.colors, "color", add, 10, -14);
  scoreAttribute(
    left.match.connectivity,
    right.match.connectivity,
    "conectividad",
    add,
    5,
    -6,
  );
  scoreSim(left.match.sim, right.match.sim, add);

  if (
    left.attributes.sku &&
    right.attributes.sku &&
    normalizeKey(left.attributes.sku) === normalizeKey(right.attributes.sku)
  ) {
    add(15, "SKU igual");
  }

  if (
    left.attributes.commercialModel &&
    right.attributes.commercialModel &&
    normalizeKey(left.attributes.commercialModel) ===
      normalizeKey(right.attributes.commercialModel)
  ) {
    add(10, "modelo comercial igual");
  }

  if (blockingDifferences.length > 5) add(-5, "muchas diferencias bloqueantes");
  if (sharedSignals.length === 0) add(-10, "sin senales compartidas");

  return {
    value: Math.max(0, Math.min(100, score)),
    explanation,
  };
}

function scoreAttribute(
  left: string[],
  right: string[],
  label: string,
  add: (points: number, reason: string) => void,
  samePoints: number,
  diffPenalty: number,
) {
  if (left.length === 0 && right.length === 0) return;
  if (sameSet(left, right)) {
    add(samePoints, `${label} igual`);
    return;
  }
  add(diffPenalty, `${label} distinto o incompleto`);
}

function scoreSim(
  left: string[],
  right: string[],
  add: (points: number, reason: string) => void,
) {
  if (left.length === 0 && right.length === 0) return;
  if (sameSet(left, right)) {
    add(5, "SIM igual");
    return;
  }
  if (isSimEquivalentOrNeedsConfirmation(left, right)) {
    add(0, "SIM requiere confirmacion");
    return;
  }
  add(-6, "SIM incompatible o incompleto");
}

function isSameFamilyDifferentModel(left: SourceRow, right: SourceRow) {
  if (normalizeKey(left.category) !== normalizeKey(right.category)) return false;
  if (normalizeKey(left.brand) !== normalizeKey(right.brand)) return false;
  const shared = intersection(modelTokens(left.match), modelTokens(right.match));
  return shared.some(isStrongModelToken);
}

function hasCapacityDifference(leftRow: SourceRow, rightRow: SourceRow) {
  const left = leftRow.match;
  const right = rightRow.match;
  const ramDiffers =
    !sameSet(left.ram, right.ram) &&
    !isIgnorableAppleRamDifference(leftRow, rightRow);

  return (
    !sameSet(left.storage, right.storage) ||
    ramDiffers ||
    !sameSet(left.connectivity, right.connectivity) ||
    !isSimEquivalentOrNeedsConfirmation(left.sim, right.sim) ||
    !sameSet(left.accessorySpecs, right.accessorySpecs)
  );
}

function hasColorDifference(left: string[], right: string[]) {
  return !sameSet(left, right);
}

function needsCapacityConfirmation(
  left: SourceRow,
  right: SourceRow,
  differences: string[],
) {
  return differences.some((difference) => {
    if (difference.startsWith("connectivity_missing_")) return false;
    if (difference.startsWith("ram_missing_") && isApplePhonePair(left, right)) {
      return false;
    }
    return isCapacityMissingDifference(difference);
  });
}

function hasColorMissing(differences: string[]) {
  return differences.some((difference) => difference.startsWith("color_missing_"));
}

function isCapacityMissingDifference(value: string) {
  return (
    value.startsWith("storage_missing_") ||
    value.startsWith("ram_missing_") ||
    value.startsWith("variant_missing_")
  );
}

function isApplePhonePair(left: SourceRow, right: SourceRow) {
  return (
    left.category === "celulares" &&
    right.category === "celulares" &&
    normalizeKey(left.brand) === "apple" &&
    normalizeKey(right.brand) === "apple" &&
    left.match.modelKey.includes("iphone") &&
    right.match.modelKey.includes("iphone")
  );
}

function isIgnorableAppleRamDifference(left: SourceRow, right: SourceRow) {
  if (!isApplePhonePair(left, right)) return false;
  if (sameSet(left.match.ram, right.match.ram)) return false;
  return left.match.ram.length === 0 || right.match.ram.length === 0;
}

function modelCodesFor(row: SourceRow) {
  return extractModelCodes(
    [
      row.enrichedProduct,
      row.candidate.productNormalizedName,
      row.attributes.commercialModel,
      row.match.modelKey,
    ]
      .filter(Boolean)
      .join(" "),
  );
}

function extractModelCodes(source: string) {
  const codes = new Set<string>();
  const normalized = stripDiacritics(source).toLowerCase();
  const patterns = [
    /\b(sm-[a-z]\d{3}[a-z0-9]*)\b/gi,
    /\b(a\d{4})\b/gi,
    /\b([a-z]{2,5}\d{2,5}[a-z0-9]{0,4})\b/gi,
    /\b(rtx\s*\d{4})\b/gi,
    /\b(\d{2}[a-z]{2}\d{2}[a-z0-9]{4})\b/gi,
  ];

  for (const pattern of patterns) {
    for (const match of normalized.matchAll(pattern)) {
      const code = match[1].replace(/\s+/g, "");
      if (isUsefulModelCode(code)) codes.add(code);
    }
  }

  return Array.from(codes).sort();
}

function isUsefulModelCode(code: string) {
  if (/^\d+$/.test(code)) return false;
  if (/^(iphone|galaxy|redmi|poco|tune|wifi|esim|nano|ram|gb|tb)$/.test(code)) {
    return false;
  }
  return /\d/.test(code) && code.length >= 4;
}

function pushDifference(
  differences: string[],
  label: string,
  left: string[],
  right: string[],
) {
  const cleanLeft = cleanValues(left);
  const cleanRight = cleanValues(right);
  if (sameSet(cleanLeft, cleanRight)) return;
  const code = differenceCode(label, cleanLeft, cleanRight);
  differences.push(`${code}: ${cleanLeft.join("+") || "none"} != ${cleanRight.join("+") || "none"}`);
}

function pushModelCodeDifference(
  differences: string[],
  left: SourceRow,
  right: SourceRow,
) {
  const leftCodes = modelCodesFor(left);
  const rightCodes = modelCodesFor(right);
  if (leftCodes.length === 0 && rightCodes.length === 0) return;
  if (intersection(leftCodes, rightCodes).length > 0) return;
  pushDifference(differences, "model_code", leftCodes, rightCodes);
}

function pushSimDifference(differences: string[], left: string[], right: string[]) {
  const cleanLeft = cleanValues(left);
  const cleanRight = cleanValues(right);
  if (sameSet(cleanLeft, cleanRight)) return;
  if (isSimEquivalentOrNeedsConfirmation(cleanLeft, cleanRight)) {
    differences.push(
      `sim_needs_confirmation: ${cleanLeft.join("+") || "none"} != ${cleanRight.join("+") || "none"}`,
    );
    return;
  }
  pushDifference(differences, "sim", cleanLeft, cleanRight);
}

function isSimEquivalentOrNeedsConfirmation(left: string[], right: string[]) {
  const leftSet = new Set(left);
  const rightSet = new Set(right);
  if (left.length === 0 || right.length === 0) return true;
  if (isSubset(leftSet, rightSet) || isSubset(rightSet, leftSet)) return true;
  return (
    hasNanoEsim(leftSet) &&
    hasNanoEsim(rightSet) &&
    (leftSet.has("dual-sim") || rightSet.has("dual-sim"))
  );
}

function hasNanoEsim(values: Set<string>) {
  return values.has("nano-sim") && values.has("esim");
}

function isSubset(left: Set<string>, right: Set<string>) {
  for (const value of left) {
    if (!right.has(value)) return false;
  }
  return true;
}

function differenceCode(label: string, left: string[], right: string[]) {
  if (left.length === 0 && right.length > 0) return `${label}_missing_in_a`;
  if (right.length === 0 && left.length > 0) return `${label}_missing_in_b`;
  if (label === "model" || label === "model_code" || label === "commercial_model") {
    return "model_code_conflict";
  }
  return `${label}_conflict`;
}

function topBlockingDifferences(pairs: DiagnosticPair[]) {
  const counts = new Map<string, number>();
  for (const pair of pairs) {
    for (const difference of pair.blockingDifferences) {
      const field = difference.split(":")[0] ?? difference;
      counts.set(field, (counts.get(field) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, 6)
    .map(([field, count]) => `${field}:${count}`);
}

function targetDiagnosis(pairs: DiagnosticPair[]) {
  if (pairs.length === 0) {
    return "No hubo pares entre tiendas para este objetivo.";
  }
  if (pairs.some((pair) => pair.classification === "cross_store_exact_match")) {
    return "Hay candidatos exactos entre tiendas para revisar manualmente.";
  }
  const suggestions = countSuggestions(pairs);
  if (suggestions.needs_color_confirmation > 0) {
    return "No hay exact_match porque el color cambia o falta en al menos una tienda.";
  }
  if (suggestions.needs_capacity_confirmation > 0) {
    return "No hay exact_match porque RAM, almacenamiento, conectividad, SIM o variante cambian o estan incompletos.";
  }
  const counts = countPairs(pairs);
  if (counts.different_model > counts.false_positive) {
    return "Los mejores candidatos comparten familia, pero el modelo/version exacta no coincide.";
  }
  return "Predominan falsos positivos por palabras genericas o senales insuficientes.";
}

function countPairs(pairs: DiagnosticPair[]) {
  const counts: Record<MatchClassification, number> = {
    cross_store_exact_match: 0,
    exact_match_same_store_duplicate: 0,
    variant_color: 0,
    variant_capacity: 0,
    different_model: 0,
    false_positive: 0,
  };
  for (const pair of pairs) counts[pair.classification] += 1;
  return counts;
}

function countSuggestions(pairs: DiagnosticPair[]) {
  const counts: Record<ActionSuggestion, number> = {
    safe_exact_candidate: 0,
    needs_color_confirmation: 0,
    needs_capacity_confirmation: 0,
    different_model: 0,
    false_positive: 0,
  };
  for (const pair of pairs) counts[pair.suggestion] += 1;
  return counts;
}

async function readSourceReport(filePath: string): Promise<SourceReport> {
  const raw = await readFile(filePath, "utf8");
  const parsed = JSON.parse(raw) as SourceReport;
  if (!Array.isArray(parsed.results)) {
    throw new Error(
      "No se encontro data/import/target-enrich-report.json valido. Ejecuta primero ingest:target-enrich-report.",
    );
  }
  return parsed;
}

async function readPreviousDiagnoseReport(): Promise<DiagnoseReport | null> {
  try {
    const raw = await readFile(
      path.join(REPORT_DIR, "match-diagnose-report.json"),
      "utf8",
    );
    const parsed = JSON.parse(raw) as DiagnoseReport;
    return parsed?.totals ? parsed : null;
  } catch {
    return null;
  }
}

async function writeReport(report: DiagnoseReport) {
  await mkdir(REPORT_DIR, { recursive: true });
  await Promise.all([
    writeFile(
      path.join(REPORT_DIR, "match-diagnose-report.json"),
      `${JSON.stringify(report, null, 2)}\n`,
    ),
    writeFile(
      path.join(REPORT_DIR, "match-diagnose-report.csv"),
      diagnoseReportCsv(report),
    ),
    writeFile(
      path.join(REPORT_DIR, "match-diagnose-summary.csv"),
      diagnoseSummaryCsv(report),
    ),
  ]);
}

function diagnoseReportCsv(report: DiagnoseReport) {
  return toCsv(
    [
      "target",
      "store_a",
      "product_a",
      "price_a",
      "currency_a",
      "url_a",
      "attributes_a",
      "store_b",
      "product_b",
      "price_b",
      "currency_b",
      "url_b",
      "attributes_b",
      "classification",
      "reason",
      "shared_signals",
      "blocking_differences",
      "missing_attributes",
      "suggestion",
      "score",
      "score_explanation",
    ],
    report.pairs.map((pair) => [
      pair.target,
      pair.storeA,
      pair.productA,
      String(pair.priceA ?? ""),
      pair.currencyA,
      pair.urlA ?? "",
      serializeAttributes(pair.attributesA),
      pair.storeB,
      pair.productB,
      String(pair.priceB ?? ""),
      pair.currencyB,
      pair.urlB ?? "",
      serializeAttributes(pair.attributesB),
      pair.classification,
      pair.reason,
      pair.sharedSignals.join("|"),
      pair.blockingDifferences.join("|"),
      pair.missingAttributes.join("|"),
      pair.suggestion,
      String(pair.score),
      pair.scoreExplanation.join("|"),
    ]),
  );
}

function diagnoseSummaryCsv(report: DiagnoseReport) {
  return toCsv(
    [
      "target",
      "stores_compared",
      "candidates_compared",
      "pair_comparisons",
      "cross_store_exact_match",
      "exact_match_same_store_duplicate",
      "variant_color",
      "variant_capacity",
      "different_model",
      "false_positive",
      "safe_exact_candidate",
      "needs_color_confirmation",
      "needs_capacity_confirmation",
      "previous_needs_capacity_confirmation",
      "needs_capacity_confirmation_delta",
      "top_blocking_differences",
      "best_pairs",
      "best_pairs_needing_confirmation",
      "diagnosis",
    ],
    report.targetSummaries.map((summary) => [
      summary.target,
      summary.storesCompared.join("|"),
      String(summary.candidatesCompared),
      String(summary.pairComparisons),
      String(summary.crossStoreExactMatch),
      String(summary.exactMatchSameStoreDuplicate),
      String(summary.variantColor),
      String(summary.variantCapacity),
      String(summary.differentModel),
      String(summary.falsePositive),
      String(summary.safeExactCandidate),
      String(summary.needsColorConfirmation),
      String(summary.needsCapacityConfirmation),
      String(summary.previousNeedsCapacityConfirmation ?? ""),
      String(summary.needsCapacityConfirmationDelta ?? ""),
      summary.topBlockingDifferences.join("|"),
      summary.bestPairs
        .map(
          (pair) =>
            `${pair.storeA}: ${pair.productA} <> ${pair.storeB}: ${pair.productB} (${pair.classification}, ${pair.suggestion}, score ${pair.score})`,
        )
        .join(" | "),
      summary.bestPairsNeedingConfirmation
        .map(
          (pair) =>
            `${pair.storeA}: ${pair.productA} <> ${pair.storeB}: ${pair.productB} (${pair.suggestion}, score ${pair.score}, blocks ${pair.blockingDifferences.join(";")})`,
        )
        .join(" | "),
      summary.diagnosis,
    ]),
  );
}

function printReport(report: DiagnoseReport) {
  console.log("Diagnostico de matching enriquecido (dry-run)");
  console.log(`- fuente: ${report.source}`);
  console.log(`- tiendas: ${report.stores.join(", ")}`);
  console.log(`- limite candidatos unicos por tienda: ${report.limit}`);
  console.log(`- productos objetivo evaluados: ${report.totals.targetsEvaluated}`);
  console.log(`- candidatos unicos: ${report.totals.uniqueCandidates}`);
  console.log(`- duplicados de filas colapsados: ${report.totals.duplicateRowsCollapsed}`);
  console.log(`- pares comparados entre tiendas: ${report.totals.pairComparisons}`);
  console.log(`- cross_store_exact_match: ${report.totals.crossStoreExactMatch}`);
  console.log(
    `- exact_match_same_store_duplicate: ${report.totals.exactMatchSameStoreDuplicate}`,
  );
  console.log(`- variant_color: ${report.totals.variantColor}`);
  console.log(`- variant_capacity: ${report.totals.variantCapacity}`);
  console.log(`- different_model: ${report.totals.differentModel}`);
  console.log(`- false_positive: ${report.totals.falsePositive}`);
  console.log(`- safe_exact_candidate: ${report.totals.safeExactCandidate}`);
  console.log(
    `- needs_color_confirmation: ${report.totals.needsColorConfirmation}`,
  );
  console.log(
    `- needs_capacity_confirmation: ${report.totals.needsCapacityConfirmation}`,
  );
  if (report.totals.previousNeedsCapacityConfirmation !== null) {
    console.log(
      `- needs_capacity_confirmation anterior: ${report.totals.previousNeedsCapacityConfirmation}`,
    );
    console.log(
      `- cambio needs_capacity_confirmation: ${report.totals.needsCapacityConfirmationDelta}`,
    );
  }
  console.log(`- warnings: ${report.totals.warnings}`);
  console.log(`- errores: ${report.totals.errors}`);
  console.log("- JSON: data/import/match-diagnose-report.json");
  console.log("- CSV: data/import/match-diagnose-report.csv");
  console.log("- resumen CSV: data/import/match-diagnose-summary.csv");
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
    `evidence=${serializeAttributeEvidence(attributes.evidence)}`,
  ].join("; ");
}

function serializeAttributeEvidence(evidence: AttributeEvidence[]) {
  return evidence
    .slice(0, 24)
    .map((item) => `${item.attribute}:${item.value}@${item.source}`)
    .join("|");
}

function displayProductName(row: SourceRow) {
  return row.enrichedProduct || row.candidate.productNormalizedName;
}

function rowPrice(row: SourceRow) {
  return row.price ?? row.candidate.price;
}

function rowCurrency(row: SourceRow) {
  return row.currency ?? row.candidate.currency;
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
    throw new Error(`Tienda no soportada para match-diagnose-report: ${trimmed}`);
  });
}

function parseLimit(value: string | boolean | undefined) {
  if (typeof value !== "string") return 50;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 300) {
    throw new Error("--limit debe ser un entero entre 1 y 300.");
  }
  return limit;
}

function pairScore(pair: DiagnosticPair) {
  const classificationScore: Record<MatchClassification, number> = {
    cross_store_exact_match: 700,
    exact_match_same_store_duplicate: 600,
    variant_color: 500,
    variant_capacity: 450,
    different_model: 250,
    false_positive: 100,
  };
  return classificationScore[pair.classification] + pair.score;
}

function modelTokens(match: ProductMatchIdentity) {
  return match.modelKey
    .split("-")
    .filter((token) => token.length > 1 || /\d/.test(token))
    .filter((token) => !genericTokens.has(token));
}

const genericTokens = new Set([
  "para",
  "con",
  "sin",
  "de",
  "del",
  "notebook",
  "celular",
  "smartphone",
  "tablet",
  "cable",
  "adaptador",
  "cargador",
  "power",
  "bank",
  "control",
  "soporte",
  "funda",
  "estuche",
]);

const strongModelTokens = new Set([
  "iphone",
  "ipad",
  "macbook",
  "galaxy",
  "redmi",
  "poco",
  "playstation",
  "ps5",
  "switch",
  "xbox",
  "tune",
  "buds",
  "ideapad",
  "vivobook",
  "lenovo",
  "asus",
]);

function isStrongModelToken(token: string) {
  return strongModelTokens.has(token) || /\d/.test(token);
}

function normalizeUrl(value: string) {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.toString().replace(/\/+$/g, "").toLowerCase();
  } catch {
    return value.trim().toLowerCase();
  }
}

function normalizeKey(value: string) {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function stripDiacritics(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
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

function sameSet(left: string[], right: string[]) {
  const cleanLeft = cleanValues(left);
  const cleanRight = cleanValues(right);
  if (cleanLeft.length !== cleanRight.length) return false;
  return cleanLeft.sort().join("|") === cleanRight.sort().join("|");
}

function cleanValues(values: string[]) {
  return values
    .map((value) => value.trim())
    .filter(Boolean)
    .sort();
}

function valueList(value: string | null) {
  return value ? [value] : [];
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
