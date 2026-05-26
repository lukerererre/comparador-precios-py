import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

type SuggestedDecision =
  | "safe_approve_candidate"
  | "keep_separate_candidate"
  | "reject_candidate"
  | "needs_manual_review";

type ManualDecision = "approve_match" | "keep_separate_variant" | "reject_match";

type AttributeSummary = {
  brand?: string;
  category?: string;
  modelKey?: string;
  exactKey?: string;
  sku?: string | null;
  commercialModel?: string | null;
  colors?: string[];
  ram?: string[];
  storage?: string[];
  connectivity?: string[];
  sim?: string[];
  versionVariant?: string[];
  accessorySpecs?: string[];
};

type DiagnosticPair = {
  target: string;
  storeA: string;
  productA: string;
  priceA: number | null;
  currencyA: string;
  urlA: string | null;
  attributesA: AttributeSummary;
  storeB: string;
  productB: string;
  priceB: number | null;
  currencyB: string;
  urlB: string | null;
  attributesB: AttributeSummary;
  classification: string;
  reason: string;
  sharedSignals: string[];
  blockingDifferences: string[];
  missingAttributes: string[];
  suggestion: string;
  score: number;
  scoreExplanation: string[];
};

type DiagnoseReport = {
  pairs?: DiagnosticPair[];
};

type TargetEnrichRow = {
  candidate: {
    target: string;
    store: string;
    productNormalizedName: string;
    price: number | null;
    currency: string;
    url: string | null;
  };
  enrichedProduct: string;
  brand: string;
  category: string;
  price: number | null;
  currency: string;
  attributes: {
    color?: string[];
    ram?: string[];
    storage?: string[];
    connectivity?: string[];
    sim?: string[];
    versionVariant?: string[];
  };
  match: {
    exactKey: string;
    modelKey: string;
    colors: string[];
    ram: string[];
    storage: string[];
    connectivity: string[];
    sim: string[];
    accessorySpecs: string[];
  };
};

type TargetEnrichReport = {
  results?: TargetEnrichRow[];
};

type ManualDecisionRow = {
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

type LatestProductRow = {
  store: string;
  normalizedName: string;
  originalName: string;
  matchExactKey: string;
  matchVariantKey: string;
  colors: string[];
  ram: string[];
  storage: string[];
  connectivity: string[];
  sim: string[];
  brand: string;
  category: string;
  price: string;
  currency: string;
  offerUrl: string;
};

type Candidate = {
  target: string;
  storeA: string;
  productA: string;
  priceA: string;
  urlA: string;
  attributesA: AttributeSummary;
  storeB: string;
  productB: string;
  priceB: string;
  urlB: string;
  attributesB: AttributeSummary;
  classification: string;
  blockingDifferences: string[];
  matchingSignals: string[];
  score: number;
  source: "manual_decision" | "diagnose_pair" | "latest_exact_key";
  manualDecision: ManualDecision | "";
};

type SuggestionRow = {
  target: string;
  tienda_a: string;
  producto_a: string;
  precio_a: string;
  tienda_b: string;
  producto_b: string;
  precio_b: string;
  clasificacion_actual: string;
  suggested_decision: SuggestedDecision;
  confidence: number;
  reason_short: string;
  blocking_differences: string;
  matching_signals: string;
  url_a: string;
  url_b: string;
};

type SuggestionReport = {
  generatedAt: string;
  dryRun: true;
  inputs: {
    manualDecisions: string;
    targetEnrichReport: string;
    matchDiagnoseReport: string;
    latestProducts: string;
  };
  totals: {
    manualDecisionsRead: number;
    targetEnrichRowsRead: number;
    diagnosePairsRead: number;
    latestProductsRead: number;
    candidatesEvaluated: number;
    safeApproveCandidates: number;
    keepSeparateCandidates: number;
    rejectCandidates: number;
    needsManualReview: number;
    issues: number;
  };
  suggestions: SuggestionRow[];
  issues: string[];
};

const REPORT_DIR = path.join(process.cwd(), "data", "import");
const MANUAL_DECISIONS_PATH = path.join(REPORT_DIR, "manual-match-decisions.csv");
const TARGET_ENRICH_PATH = path.join(REPORT_DIR, "target-enrich-report.json");
const MATCH_DIAGNOSE_PATH = path.join(REPORT_DIR, "match-diagnose-report.json");
const LATEST_PRODUCTS_PATH = path.join(REPORT_DIR, "latest-products.csv");
const OUTPUT_JSON_PATH = path.join(REPORT_DIR, "auto-match-suggestions.json");
const OUTPUT_CSV_PATH = path.join(REPORT_DIR, "auto-match-suggestions.csv");
const OUTPUT_SUMMARY_PATH = path.join(REPORT_DIR, "auto-match-suggestions-summary.csv");

async function main() {
  const issues: string[] = [];
  const manualDecisions = await readManualDecisions();
  const targetEnrichRows = await readTargetEnrichRows(issues);
  const diagnosePairs = await readDiagnosePairs(issues);
  const latestProducts = await readLatestProducts(issues);
  const candidates = buildCandidates({
    manualDecisions,
    targetEnrichRows,
    diagnosePairs,
    latestProducts,
  });
  const suggestions = candidates.map(toSuggestionRow).sort(compareSuggestions);
  const report = buildReport({
    manualDecisions,
    targetEnrichRows,
    diagnosePairs,
    latestProducts,
    suggestions,
    issues,
  });

  await writeReport(report);
  printReport(report);
}

async function readManualDecisions() {
  let raw = "";
  try {
    raw = await readFile(MANUAL_DECISIONS_PATH, "utf8");
  } catch {
    throw new Error(
      "No existe data/import/manual-match-decisions.csv. Ejecuta primero: npm.cmd run ingest:manual-decisions-export",
    );
  }

  const [headers, ...rows] = parseCsv(raw);
  const index = indexHeaders(headers);
  assertRequiredHeaders(
    index,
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
      "notas",
    ],
    MANUAL_DECISIONS_PATH,
  );

  return rows.map((row, rowIndex): ManualDecisionRow => {
    const matchKey = cell(row, index, "match_key");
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

async function readTargetEnrichRows(issues: string[]) {
  try {
    const raw = await readFile(TARGET_ENRICH_PATH, "utf8");
    const parsed = JSON.parse(raw) as TargetEnrichReport;
    return Array.isArray(parsed.results) ? parsed.results : [];
  } catch (error) {
    if (error instanceof Error && error.message.includes("ENOENT")) {
      issues.push("missing_target_enrich_report");
      return [];
    }
    throw error;
  }
}

async function readDiagnosePairs(issues: string[]) {
  try {
    const raw = await readFile(MATCH_DIAGNOSE_PATH, "utf8");
    const parsed = JSON.parse(raw) as DiagnoseReport;
    return Array.isArray(parsed.pairs) ? parsed.pairs : [];
  } catch (error) {
    if (error instanceof Error && error.message.includes("ENOENT")) {
      issues.push("missing_match_diagnose_report");
      return [];
    }
    throw error;
  }
}

async function readLatestProducts(issues: string[]) {
  try {
    const raw = await readFile(LATEST_PRODUCTS_PATH, "utf8");
    const [headers, ...rows] = parseCsv(raw);
    const index = indexHeaders(headers);
    assertRequiredHeaders(
      index,
      [
        "store",
        "original_name",
        "normalized_name",
        "match_exact_key",
        "match_variant_key",
        "brand",
        "category",
        "price",
        "currency",
        "offer_url",
      ],
      LATEST_PRODUCTS_PATH,
    );
    return rows
      .map((row): LatestProductRow => ({
        store: cell(row, index, "store"),
        originalName: cell(row, index, "original_name"),
        normalizedName: cell(row, index, "normalized_name"),
        matchExactKey: cell(row, index, "match_exact_key"),
        matchVariantKey: cell(row, index, "match_variant_key"),
        colors: splitList(cell(row, index, "colors")),
        ram: splitList(cell(row, index, "ram")),
        storage: splitList(cell(row, index, "storage")),
        connectivity: splitList(cell(row, index, "connectivity")),
        sim: splitList(cell(row, index, "sim")),
        brand: cell(row, index, "brand"),
        category: cell(row, index, "category"),
        price: cell(row, index, "price"),
        currency: cell(row, index, "currency"),
        offerUrl: cell(row, index, "offer_url"),
      }))
      .filter((row) => row.store && row.offerUrl);
  } catch (error) {
    if (error instanceof Error && error.message.includes("ENOENT")) {
      issues.push("missing_latest_products");
      return [];
    }
    throw error;
  }
}

function buildCandidates({
  manualDecisions,
  targetEnrichRows,
  diagnosePairs,
  latestProducts,
}: {
  manualDecisions: ManualDecisionRow[];
  targetEnrichRows: TargetEnrichRow[];
  diagnosePairs: DiagnosticPair[];
  latestProducts: LatestProductRow[];
}) {
  const candidatesByPair = new Map<string, Candidate>();
  const diagnoseByPairKey = new Map(
    diagnosePairs.map((pair) => [pairKey(pair.storeA, pair.urlA ?? "", pair.storeB, pair.urlB ?? ""), pair]),
  );
  const targetByEndpoint = new Map(
    targetEnrichRows
      .filter((row) => row.candidate.url)
      .map((row) => [endpointKey(row.candidate.store, row.candidate.url ?? ""), row]),
  );
  const latestByEndpoint = new Map(
    latestProducts.map((row) => [endpointKey(row.store, row.offerUrl), row]),
  );

  for (const manual of manualDecisions) {
    const key = pairKey(manual.tienda_a, manual.url_a, manual.tienda_b, manual.url_b);
    const diagnosePair = diagnoseByPairKey.get(key);
    candidatesByPair.set(
      key,
      candidateFromManualDecision({
        manual,
        diagnosePair,
        targetByEndpoint,
        latestByEndpoint,
      }),
    );
  }

  for (const pair of diagnosePairs) {
    const key = pairKey(pair.storeA, pair.urlA ?? "", pair.storeB, pair.urlB ?? "");
    if (candidatesByPair.has(key)) continue;
    candidatesByPair.set(key, candidateFromDiagnosePair(pair));
  }

  for (const candidate of candidatesFromLatestProducts(latestProducts)) {
    const key = pairKey(candidate.storeA, candidate.urlA, candidate.storeB, candidate.urlB);
    if (candidatesByPair.has(key)) continue;
    candidatesByPair.set(key, candidate);
  }

  return Array.from(candidatesByPair.values());
}

function candidateFromManualDecision({
  manual,
  diagnosePair,
  targetByEndpoint,
  latestByEndpoint,
}: {
  manual: ManualDecisionRow;
  diagnosePair: DiagnosticPair | undefined;
  targetByEndpoint: Map<string, TargetEnrichRow>;
  latestByEndpoint: Map<string, LatestProductRow>;
}): Candidate {
  if (diagnosePair) {
    return {
      ...candidateFromDiagnosePair(diagnosePair),
      source: "manual_decision",
      manualDecision: manual.manual_decision,
      classification: manual.clasificacion_actual || diagnosePair.classification,
    };
  }

  const left = enrichedOrLatestAttributes({
    store: manual.tienda_a,
    url: manual.url_a,
    productName: manual.producto_a,
    targetByEndpoint,
    latestByEndpoint,
  });
  const right = enrichedOrLatestAttributes({
    store: manual.tienda_b,
    url: manual.url_b,
    productName: manual.producto_b,
    targetByEndpoint,
    latestByEndpoint,
  });

  return {
    target: "",
    storeA: manual.tienda_a,
    productA: manual.producto_a,
    priceA: left.price,
    urlA: manual.url_a,
    attributesA: left.attributes,
    storeB: manual.tienda_b,
    productB: manual.producto_b,
    priceB: right.price,
    urlB: manual.url_b,
    attributesB: right.attributes,
    classification: manual.clasificacion_actual,
    blockingDifferences: blockingDifferencesFor(left.attributes, right.attributes),
    matchingSignals: matchingSignalsFor(left.attributes, right.attributes),
    score: 0,
    source: "manual_decision",
    manualDecision: manual.manual_decision,
  };
}

function candidateFromDiagnosePair(pair: DiagnosticPair): Candidate {
  return {
    target: pair.target,
    storeA: pair.storeA,
    productA: pair.productA,
    priceA: formatPrice(pair.priceA, pair.currencyA),
    urlA: pair.urlA ?? "",
    attributesA: pair.attributesA,
    storeB: pair.storeB,
    productB: pair.productB,
    priceB: formatPrice(pair.priceB, pair.currencyB),
    urlB: pair.urlB ?? "",
    attributesB: pair.attributesB,
    classification: pair.classification,
    blockingDifferences: pair.blockingDifferences,
    matchingSignals: pair.sharedSignals,
    score: pair.score,
    source: "diagnose_pair",
    manualDecision: "",
  };
}

function candidatesFromLatestProducts(rows: LatestProductRow[]) {
  const byExactKey = groupBy(
    rows.filter((row) => row.matchExactKey),
    (row) => row.matchExactKey,
  );
  const candidates: Candidate[] = [];
  for (const group of byExactKey.values()) {
    for (let leftIndex = 0; leftIndex < group.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < group.length; rightIndex += 1) {
        const left = group[leftIndex];
        const right = group[rightIndex];
        if (left.store === right.store) continue;
        candidates.push(candidateFromLatestPair(left, right));
      }
    }
  }
  return candidates;
}

function candidateFromLatestPair(left: LatestProductRow, right: LatestProductRow): Candidate {
  const attributesA = attributesFromLatest(left);
  const attributesB = attributesFromLatest(right);
  return {
    target: "",
    storeA: left.store,
    productA: left.normalizedName || left.originalName,
    priceA: formatCsvPrice(left.price, left.currency),
    urlA: left.offerUrl,
    attributesA,
    storeB: right.store,
    productB: right.normalizedName || right.originalName,
    priceB: formatCsvPrice(right.price, right.currency),
    urlB: right.offerUrl,
    attributesB,
    classification: "latest_exact_key",
    blockingDifferences: blockingDifferencesFor(attributesA, attributesB),
    matchingSignals: matchingSignalsFor(attributesA, attributesB),
    score: 92,
    source: "latest_exact_key",
    manualDecision: "",
  };
}

function enrichedOrLatestAttributes({
  store,
  url,
  productName,
  targetByEndpoint,
  latestByEndpoint,
}: {
  store: string;
  url: string;
  productName: string;
  targetByEndpoint: Map<string, TargetEnrichRow>;
  latestByEndpoint: Map<string, LatestProductRow>;
}) {
  const key = endpointKey(store, url);
  const enriched = targetByEndpoint.get(key);
  if (enriched) {
    return {
      price: formatPrice(enriched.price ?? enriched.candidate.price, enriched.currency || enriched.candidate.currency),
      attributes: attributesFromTargetEnrich(enriched),
    };
  }
  const latest = latestByEndpoint.get(key);
  if (latest) {
    return {
      price: formatCsvPrice(latest.price, latest.currency),
      attributes: attributesFromLatest(latest),
    };
  }
  return {
    price: "",
    attributes: {
      modelKey: normalizeKey(productName),
      brand: "",
      category: "",
      colors: [],
      ram: [],
      storage: [],
      connectivity: [],
      sim: [],
      versionVariant: [],
      accessorySpecs: [],
    },
  };
}

function attributesFromTargetEnrich(row: TargetEnrichRow): AttributeSummary {
  return {
    brand: row.brand,
    category: row.category,
    modelKey: row.match.modelKey,
    exactKey: row.match.exactKey,
    colors: row.match.colors,
    ram: row.match.ram,
    storage: row.match.storage,
    connectivity: row.match.connectivity,
    sim: row.match.sim,
    versionVariant: row.attributes.versionVariant ?? [],
    accessorySpecs: row.match.accessorySpecs,
  };
}

function attributesFromLatest(row: LatestProductRow): AttributeSummary {
  return {
    brand: row.brand,
    category: row.category,
    modelKey: modelKeyFromExactKey(row.matchExactKey),
    exactKey: row.matchExactKey,
    colors: row.colors,
    ram: row.ram,
    storage: row.storage,
    connectivity: row.connectivity,
    sim: row.sim,
    versionVariant: [],
    accessorySpecs: [],
  };
}

function toSuggestionRow(candidate: Candidate): SuggestionRow {
  const classification = classifyCandidate(candidate);
  return {
    target: candidate.target,
    tienda_a: candidate.storeA,
    producto_a: candidate.productA,
    precio_a: candidate.priceA,
    tienda_b: candidate.storeB,
    producto_b: candidate.productB,
    precio_b: candidate.priceB,
    clasificacion_actual: candidate.classification,
    suggested_decision: classification.suggestedDecision,
    confidence: classification.confidence,
    reason_short: classification.reason,
    blocking_differences: candidate.blockingDifferences.join("|"),
    matching_signals: candidate.matchingSignals.join("|"),
    url_a: candidate.urlA,
    url_b: candidate.urlB,
  };
}

function classifyCandidate(candidate: Candidate) {
  if (candidate.manualDecision) {
    return classificationFromManualDecision(candidate.manualDecision);
  }

  const left = candidate.attributesA;
  const right = candidate.attributesB;
  const hardConflicts = hardConflictDifferences(candidate.blockingDifferences);
  const missingCritical = missingCriticalAttributes(left, right);
  const sameBrand = sameValue(left.brand, right.brand);
  const sameCategory = sameValue(left.category, right.category);
  const sameModel =
    sameValue(left.modelKey, right.modelKey) ||
    candidate.matchingSignals.some((signal) => signal.startsWith("model:"));
  const sameStorage = sameSet(left.storage ?? [], right.storage ?? []);
  const sameRam =
    sameSet(left.ram ?? [], right.ram ?? []) ||
    isIgnorableAppleRamMissing(left, right);
  const colorCompatible = colorsCompatible(left.colors ?? [], right.colors ?? []);
  const simCompatible = !candidate.blockingDifferences.some((difference) =>
    difference.startsWith("sim_conflict"),
  );
  const exactKeySame =
    Boolean(left.exactKey && right.exactKey) && left.exactKey === right.exactKey;

  if (
    sameBrand &&
    sameCategory &&
    sameModel &&
    sameStorage &&
    sameRam &&
    colorCompatible &&
    simCompatible &&
    hardConflicts.length === 0 &&
    (exactKeySame || candidate.score >= 80) &&
    missingCritical.length === 0
  ) {
    return {
      suggestedDecision: "safe_approve_candidate" as const,
      confidence: Math.max(90, Math.min(99, candidate.score || 92)),
      reason:
        exactKeySame
          ? "match_exact_key compatible y sin conflictos fuertes"
          : "modelo, marca, categoria, storage/RAM/color compatibles y score alto",
    };
  }

  if (shouldKeepSeparate(candidate)) {
    return {
      suggestedDecision: "keep_separate_candidate" as const,
      confidence: Math.max(70, Math.min(95, candidate.score || 75)),
      reason: keepSeparateReason(candidate.blockingDifferences),
    };
  }

  if (shouldReject(candidate)) {
    return {
      suggestedDecision: "reject_candidate" as const,
      confidence: Math.max(60, Math.min(95, 100 - candidate.score || 70)),
      reason: rejectReason(candidate),
    };
  }

  return {
    suggestedDecision: "needs_manual_review" as const,
    confidence: Math.max(30, Math.min(75, candidate.score || 50)),
    reason:
      missingCritical.length > 0
        ? `falta evidencia critica: ${missingCritical.join(", ")}`
        : "evidencia insuficiente para aprobar o separar automaticamente",
  };
}

function classificationFromManualDecision(decision: ManualDecision) {
  if (decision === "approve_match") {
    return {
      suggestedDecision: "safe_approve_candidate" as const,
      confidence: 100,
      reason: "decision manual existente: approve_match",
    };
  }
  if (decision === "keep_separate_variant") {
    return {
      suggestedDecision: "keep_separate_candidate" as const,
      confidence: 100,
      reason: "decision manual existente: keep_separate_variant",
    };
  }
  return {
    suggestedDecision: "reject_candidate" as const,
    confidence: 100,
    reason: "decision manual existente: reject_match",
  };
}

function shouldKeepSeparate(candidate: Candidate) {
  if (
    candidate.classification === "variant_color" ||
    candidate.classification === "variant_capacity"
  ) {
    return true;
  }
  return candidate.blockingDifferences.some((difference) =>
    /color_conflict|storage_conflict|ram_conflict|connectivity_conflict|variant_conflict|model_code_conflict|region_conflict|sim_conflict/.test(
      difference,
    ),
  );
}

function shouldReject(candidate: Candidate) {
  if (candidate.classification === "false_positive") return true;
  const hasModelSignal = candidate.matchingSignals.some(
    (signal) =>
      signal.startsWith("model:") ||
      signal.startsWith("model_code:") ||
      signal.startsWith("commercial_model:"),
  );
  return (
    candidate.classification === "different_model" &&
    candidate.score < 55 &&
    !hasModelSignal
  );
}

function keepSeparateReason(differences: string[]) {
  const conflict = differences.find((difference) =>
    /color_conflict|storage_conflict|ram_conflict|connectivity_conflict|variant_conflict|model_code_conflict|region_conflict|sim_conflict/.test(
      difference,
    ),
  );
  return conflict
    ? `cambia atributo bloqueante: ${conflict.split(":")[0]}`
    : "mismo modelo base, pero hay variante/capacidad distinta";
}

function rejectReason(candidate: Candidate) {
  if (candidate.classification === "false_positive") {
    return "falso positivo segun diagnostico";
  }
  return "otro modelo o sin senales fuertes suficientes";
}

function hardConflictDifferences(differences: string[]) {
  return differences.filter((difference) =>
    /brand_conflict|category_conflict|model_code_conflict|storage_conflict|ram_conflict|color_conflict|connectivity_conflict|variant_conflict|region_conflict|sim_conflict/.test(
      difference,
    ),
  );
}

function missingCriticalAttributes(left: AttributeSummary, right: AttributeSummary) {
  const missing: string[] = [];
  if (!left.brand || !right.brand) missing.push("brand");
  if (!left.category || !right.category) missing.push("category");
  if (!left.modelKey || !right.modelKey) missing.push("model");
  if ((left.storage ?? []).length === 0 || (right.storage ?? []).length === 0) {
    missing.push("storage");
  }
  if (!isIgnorableAppleRamMissing(left, right)) {
    if ((left.ram ?? []).length === 0 && (right.ram ?? []).length > 0) missing.push("ram_a");
    if ((right.ram ?? []).length === 0 && (left.ram ?? []).length > 0) missing.push("ram_b");
  }
  return uniqueSorted(missing);
}

function isIgnorableAppleRamMissing(left: AttributeSummary, right: AttributeSummary) {
  const isApplePhone =
    normalizeKey(left.brand ?? "") === "apple" &&
    normalizeKey(right.brand ?? "") === "apple" &&
    left.modelKey?.includes("iphone") &&
    right.modelKey?.includes("iphone");
  if (!isApplePhone) return false;
  return (left.ram ?? []).length === 0 || (right.ram ?? []).length === 0;
}

function colorsCompatible(left: string[], right: string[]) {
  if (left.length === 0 && right.length === 0) return true;
  return sameSet(left, right);
}

function matchingSignalsFor(left: AttributeSummary, right: AttributeSummary) {
  const signals: string[] = [];
  if (sameValue(left.brand, right.brand)) signals.push(`brand:${left.brand}`);
  if (sameValue(left.category, right.category)) signals.push(`category:${left.category}`);
  if (sameValue(left.modelKey, right.modelKey)) signals.push(`model:${left.modelKey}`);
  for (const value of intersection(left.storage ?? [], right.storage ?? [])) {
    signals.push(`storage:${value}`);
  }
  for (const value of intersection(left.ram ?? [], right.ram ?? [])) {
    signals.push(`ram:${value}`);
  }
  for (const value of intersection(left.colors ?? [], right.colors ?? [])) {
    signals.push(`color:${value}`);
  }
  for (const value of intersection(left.sim ?? [], right.sim ?? [])) {
    signals.push(`sim:${value}`);
  }
  return signals;
}

function blockingDifferencesFor(left: AttributeSummary, right: AttributeSummary) {
  const differences: string[] = [];
  pushDifference(differences, "brand", [left.brand ?? ""], [right.brand ?? ""]);
  pushDifference(differences, "category", [left.category ?? ""], [right.category ?? ""]);
  pushDifference(differences, "model", [left.modelKey ?? ""], [right.modelKey ?? ""]);
  pushDifference(differences, "color", left.colors ?? [], right.colors ?? []);
  pushDifference(differences, "storage", left.storage ?? [], right.storage ?? []);
  if (!isIgnorableAppleRamMissing(left, right)) {
    pushDifference(differences, "ram", left.ram ?? [], right.ram ?? []);
  }
  pushDifference(differences, "connectivity", left.connectivity ?? [], right.connectivity ?? []);
  if (!isSimEquivalentOrNeedsConfirmation(left.sim ?? [], right.sim ?? [])) {
    pushDifference(differences, "sim", left.sim ?? [], right.sim ?? []);
  }
  pushDifference(differences, "variant", left.versionVariant ?? [], right.versionVariant ?? []);
  return differences;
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
  differences.push(
    `${differenceCode(label, cleanLeft, cleanRight)}: ${cleanLeft.join("+") || "none"} != ${cleanRight.join("+") || "none"}`,
  );
}

function differenceCode(label: string, left: string[], right: string[]) {
  if (left.length === 0 && right.length > 0) return `${label}_missing_in_a`;
  if (right.length === 0 && left.length > 0) return `${label}_missing_in_b`;
  if (label === "model") return "model_code_conflict";
  return `${label}_conflict`;
}

function isSimEquivalentOrNeedsConfirmation(left: string[], right: string[]) {
  const cleanLeft = cleanValues(left);
  const cleanRight = cleanValues(right);
  if (sameSet(cleanLeft, cleanRight)) return true;
  if (cleanLeft.length === 0 || cleanRight.length === 0) return true;
  const leftSet = new Set(cleanLeft);
  const rightSet = new Set(cleanRight);
  return (
    isSubset(leftSet, rightSet) ||
    isSubset(rightSet, leftSet) ||
    (hasNanoEsim(leftSet) && hasNanoEsim(rightSet))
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

function buildReport({
  manualDecisions,
  targetEnrichRows,
  diagnosePairs,
  latestProducts,
  suggestions,
  issues,
}: {
  manualDecisions: ManualDecisionRow[];
  targetEnrichRows: TargetEnrichRow[];
  diagnosePairs: DiagnosticPair[];
  latestProducts: LatestProductRow[];
  suggestions: SuggestionRow[];
  issues: string[];
}): SuggestionReport {
  return {
    generatedAt: new Date().toISOString(),
    dryRun: true,
    inputs: {
      manualDecisions: path.relative(process.cwd(), MANUAL_DECISIONS_PATH),
      targetEnrichReport: path.relative(process.cwd(), TARGET_ENRICH_PATH),
      matchDiagnoseReport: path.relative(process.cwd(), MATCH_DIAGNOSE_PATH),
      latestProducts: path.relative(process.cwd(), LATEST_PRODUCTS_PATH),
    },
    totals: {
      manualDecisionsRead: manualDecisions.length,
      targetEnrichRowsRead: targetEnrichRows.length,
      diagnosePairsRead: diagnosePairs.length,
      latestProductsRead: latestProducts.length,
      candidatesEvaluated: suggestions.length,
      safeApproveCandidates: suggestions.filter(
        (row) => row.suggested_decision === "safe_approve_candidate",
      ).length,
      keepSeparateCandidates: suggestions.filter(
        (row) => row.suggested_decision === "keep_separate_candidate",
      ).length,
      rejectCandidates: suggestions.filter(
        (row) => row.suggested_decision === "reject_candidate",
      ).length,
      needsManualReview: suggestions.filter(
        (row) => row.suggested_decision === "needs_manual_review",
      ).length,
      issues: issues.length,
    },
    suggestions,
    issues,
  };
}

async function writeReport(report: SuggestionReport) {
  await mkdir(REPORT_DIR, { recursive: true });
  await Promise.all([
    writeFile(OUTPUT_JSON_PATH, `${JSON.stringify(report, null, 2)}\n`),
    writeFile(OUTPUT_CSV_PATH, suggestionsCsv(report.suggestions)),
    writeFile(OUTPUT_SUMMARY_PATH, summaryCsv(report)),
  ]);
}

function suggestionsCsv(rows: SuggestionRow[]) {
  return toCsv(
    [
      "target",
      "tienda_a",
      "producto_a",
      "precio_a",
      "tienda_b",
      "producto_b",
      "precio_b",
      "clasificacion_actual",
      "suggested_decision",
      "confidence",
      "reason_short",
      "blocking_differences",
      "matching_signals",
      "url_a",
      "url_b",
    ],
    rows.map((row) => [
      row.target,
      row.tienda_a,
      row.producto_a,
      row.precio_a,
      row.tienda_b,
      row.producto_b,
      row.precio_b,
      row.clasificacion_actual,
      row.suggested_decision,
      String(row.confidence),
      row.reason_short,
      row.blocking_differences,
      row.matching_signals,
      row.url_a,
      row.url_b,
    ]),
  );
}

function summaryCsv(report: SuggestionReport) {
  return toCsv(
    ["metric", "value"],
    Object.entries(report.totals).map(([key, value]) => [key, String(value)]),
  );
}

function printReport(report: SuggestionReport) {
  console.log("Auto match suggestions (dry-run local)");
  console.log(`- manual decisions leidas: ${report.totals.manualDecisionsRead}`);
  console.log(`- target enrich rows leidas: ${report.totals.targetEnrichRowsRead}`);
  console.log(`- diagnose pairs leidos: ${report.totals.diagnosePairsRead}`);
  console.log(`- latest products leidos: ${report.totals.latestProductsRead}`);
  console.log(`- candidatos evaluados: ${report.totals.candidatesEvaluated}`);
  console.log(`- safe_approve_candidate: ${report.totals.safeApproveCandidates}`);
  console.log(`- keep_separate_candidate: ${report.totals.keepSeparateCandidates}`);
  console.log(`- reject_candidate: ${report.totals.rejectCandidates}`);
  console.log(`- needs_manual_review: ${report.totals.needsManualReview}`);
  console.log(`- issues: ${report.totals.issues}`);
  console.log("- JSON: data/import/auto-match-suggestions.json");
  console.log("- CSV: data/import/auto-match-suggestions.csv");
  console.log("- resumen CSV: data/import/auto-match-suggestions-summary.csv");
}

function compareSuggestions(left: SuggestionRow, right: SuggestionRow) {
  const rank: Record<SuggestedDecision, number> = {
    safe_approve_candidate: 0,
    needs_manual_review: 1,
    keep_separate_candidate: 2,
    reject_candidate: 3,
  };
  return (
    rank[left.suggested_decision] - rank[right.suggested_decision] ||
    right.confidence - left.confidence ||
    left.producto_a.localeCompare(right.producto_a)
  );
}

function modelKeyFromExactKey(exactKey: string) {
  const parts = exactKey.split("|");
  return parts[2] ?? "";
}

function pairKey(storeA: string, urlA: string, storeB: string, urlB: string) {
  return [endpointKey(storeA, urlA), endpointKey(storeB, urlB)].sort().join("||");
}

function endpointKey(store: string, url: string) {
  return `${store.trim().toLowerCase()}|${normalizeUrl(url)}`;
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

function formatPrice(price: number | null, currency: string) {
  return price === null ? "" : `${currency} ${price}`;
}

function formatCsvPrice(price: string, currency: string) {
  return price ? `${currency} ${price}` : "";
}

function sameValue(left: string | null | undefined, right: string | null | undefined) {
  return Boolean(left && right && normalizeKey(left) === normalizeKey(right));
}

function sameSet(left: string[], right: string[]) {
  const cleanLeft = cleanValues(left);
  const cleanRight = cleanValues(right);
  if (cleanLeft.length !== cleanRight.length) return false;
  return cleanLeft.join("|") === cleanRight.join("|");
}

function cleanValues(values: string[]) {
  return values
    .map((value) => value.trim())
    .filter(Boolean)
    .sort();
}

function intersection(left: string[], right: string[]) {
  const rightSet = new Set(right);
  return Array.from(new Set(left.filter((value) => rightSet.has(value))));
}

function splitList(value: string) {
  return value
    .split("|")
    .map((item) => item.trim())
    .filter(Boolean);
}

function uniqueSorted(values: string[]) {
  return Array.from(new Set(values.filter(Boolean))).sort();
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

function normalizeKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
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
