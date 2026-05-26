import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import * as cheerio from "cheerio";

import { absoluteUrl } from "./http";
import {
  buildProductMatchIdentity,
  detectBrand,
  detectCategory,
  detectCurrency,
  normalizeProductName,
  parsePrice,
  slugify,
} from "./normalize";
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
  | "exact_match"
  | "cross_store_exact_match"
  | "exact_match_same_store_duplicate"
  | "variant_color"
  | "variant_capacity"
  | "different_model"
  | "false_positive";

type TargetEnrichOptions = {
  stores: TargetStoreSlug[];
  limit: number;
};

type TargetCandidate = {
  target: string;
  query: string;
  targetNormalizedName: string;
  store: TargetStoreSlug;
  productFound: string;
  productNormalizedName: string;
  price: number | null;
  currency: Currency;
  url: string | null;
  sourceClassification: string;
  sourceReason: string;
  sourceUrl: string;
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
  normalizationNotes: string[];
  evidence: AttributeEvidence[];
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

type EvidenceText = {
  source: EvidenceSource;
  text: string;
};

type EnrichedCandidate = {
  candidate: TargetCandidate;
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
};

type TargetProduct = {
  target: string;
  name: string;
  brand: string;
  category: CategorySlug;
  match: ProductMatchIdentity;
};

type ClassifiedCandidate = EnrichedCandidate & {
  classification: MatchClassification;
  reason: string;
  matchKey: string;
  sameStoreDuplicate: boolean;
  usefulCrossStoreExact: boolean;
  sharedSignals: string[];
  differences: string[];
};

type TargetSummary = {
  target: string;
  queriesRun: string[];
  storesWithResults: TargetStoreSlug[];
  uniqueCandidates: number;
  crossStoreExactMatchCount: number;
  exactMatchSameStoreDuplicateCount: number;
  variantColorCount: number;
  variantCapacityCount: number;
  differentModelCount: number;
  falsePositiveCount: number;
  bestCandidateByStore: Array<{
    store: TargetStoreSlug;
    product: string;
    query: string;
    price: number | null;
    currency: Currency;
    url: string | null;
    classification: MatchClassification;
    reason: string;
  }>;
};

type TargetEnrichReport = {
  generatedAt: string;
  dryRun: true;
  source: string;
  stores: TargetStoreSlug[];
  limit: number;
  totals: {
    targetsEvaluated: number;
    candidateRowsRead: number;
    candidateRowsSelected: number;
    uniqueCandidatesToEnrich: number;
    candidatesEnriched: number;
    candidateFetchErrors: number;
    crossStoreExactMatches: number;
    crossStoreExactMatchRows: number;
    exactMatchSameStoreDuplicate: number;
    variantColor: number;
    variantCapacity: number;
    differentModel: number;
    falsePositive: number;
    targetsWithExactMatchesFromMultipleStores: number;
    warnings: number;
    errors: number;
  };
  targetSummaries: TargetSummary[];
  results: ClassifiedCandidate[];
};

type DetailData = {
  name: string | null;
  brand: string | null;
  category: CategorySlug | null;
  price: number | null;
  currency: Currency | null;
  imageUrl: string | null;
  shortDescription: string | null;
  specifications: Record<string, string>;
  evidenceTexts: EvidenceText[];
  warnings: string[];
};

type ClassificationResult = {
  classification: MatchClassification;
  reason: string;
  sharedSignals: string[];
  differences: string[];
};

const REQUEST_TIMEOUT_MS = 10_000;
const REQUEST_DELAY_MS = 400;
const REQUEST_RETRY_DELAY_MS = 900;
const REPORT_DIR = path.join(process.cwd(), "data", "import");
const TARGET_REPORT_CSV = path.join(REPORT_DIR, "target-report.csv");

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const allCandidates = await readTargetCandidates(TARGET_REPORT_CSV, options.stores);
  const selectedCandidates = selectCandidates(allCandidates, options);
  const uniqueCandidates = uniqueBy(
    selectedCandidates,
    (candidate) => `${candidate.store}|${normalizeResultUrl(candidate.url ?? "")}`,
  );
  const enrichedByKey = new Map<string, EnrichedCandidate>();
  let processed = 0;

  for (const candidate of uniqueCandidates) {
    processed += 1;
    console.log(
      `[${processed}/${uniqueCandidates.length}] ${candidate.store} | ${candidate.target} | ${candidate.productNormalizedName}`,
    );
    const enriched = await enrichCandidate(candidate);
    enrichedByKey.set(fetchKey(candidate), enriched);
    await delay(REQUEST_DELAY_MS);
  }

  const enrichedRows = selectedCandidates
    .map((candidate) => enrichedByKey.get(fetchKey(candidate)))
    .filter((candidate): candidate is EnrichedCandidate => Boolean(candidate));
  const classified = finalizeClassifications(classifyCandidates(enrichedRows));
  const report = buildReport({
    options,
    candidateRowsRead: allCandidates.length,
    candidateRowsSelected: selectedCandidates.length,
    uniqueCandidatesToEnrich: uniqueCandidates.length,
    results: classified,
  });

  await writeReport(report);
  printReport(report);
}

function classifyCandidates(candidates: EnrichedCandidate[]) {
  return candidates.map((candidate) => {
    const target = buildTargetProduct(candidate.candidate);
    const classification = classifyTargetCandidate(target, candidate);

    return {
      ...candidate,
      classification: classification.classification,
      reason: classification.reason,
      matchKey: candidate.match.exactKey,
      sameStoreDuplicate: false,
      usefulCrossStoreExact: false,
      sharedSignals: classification.sharedSignals,
      differences: classification.differences,
    };
  });
}

function finalizeClassifications(rows: ClassifiedCandidate[]) {
  const finalized = rows.map((row) => ({ ...row }));
  const rowsByResult = groupBy(finalized, resultDedupeKey);
  const uniqueRows: ClassifiedCandidate[] = [];

  for (const group of rowsByResult.values()) {
    uniqueRows.push(group[0]);
    for (const duplicate of group.slice(1)) duplicate.sameStoreDuplicate = true;
  }

  const exactRowsByKey = groupBy(
    uniqueRows.filter((row) => row.classification === "exact_match"),
    (row) => `${row.candidate.target}|${row.matchKey}`,
  );
  const crossStoreExactKeys = new Set<string>();

  for (const [key, group] of exactRowsByKey.entries()) {
    const stores = new Set(group.map((row) => row.candidate.store));
    if (stores.size > 1) crossStoreExactKeys.add(key);
  }

  for (const row of finalized) {
    if (row.classification !== "exact_match") continue;
    const exactKey = `${row.candidate.target}|${row.matchKey}`;
    const usefulCrossStoreExact =
      crossStoreExactKeys.has(exactKey) && !row.sameStoreDuplicate;

    if (usefulCrossStoreExact) {
      row.classification = "cross_store_exact_match";
      row.usefulCrossStoreExact = true;
      row.reason =
        "Producto exacto enriquecido encontrado en dos o mas tiendas distintas.";
      continue;
    }

    row.classification = "exact_match_same_store_duplicate";
    row.reason = row.sameStoreDuplicate
      ? "Producto exacto repetido en la misma tienda por otra query. No cuenta como comparacion util."
      : "Producto exacto enriquecido encontrado solo en una tienda. No cuenta como match entre tiendas.";
  }

  return finalized;
}

function buildReport({
  options,
  candidateRowsRead,
  candidateRowsSelected,
  uniqueCandidatesToEnrich,
  results,
}: {
  options: TargetEnrichOptions;
  candidateRowsRead: number;
  candidateRowsSelected: number;
  uniqueCandidatesToEnrich: number;
  results: ClassifiedCandidate[];
}): TargetEnrichReport {
  const uniqueRows = uniqueBy(results, resultDedupeKey);
  const counts = countClassifications(uniqueRows);
  const crossStoreExactGroups = new Set(
    uniqueRows
      .filter((row) => row.classification === "cross_store_exact_match")
      .map((row) => `${row.candidate.target}|${row.matchKey}`),
  );
  const targetsWithExact = new Set(
    uniqueRows
      .filter((row) => row.classification === "cross_store_exact_match")
      .map((row) => row.candidate.target),
  );

  return {
    generatedAt: new Date().toISOString(),
    dryRun: true,
    source: "data/import/target-report.csv",
    stores: options.stores,
    limit: options.limit,
    totals: {
      targetsEvaluated: new Set(results.map((row) => row.candidate.target)).size,
      candidateRowsRead,
      candidateRowsSelected,
      uniqueCandidatesToEnrich,
      candidatesEnriched: uniqueRows.filter((row) => row.errors.length === 0).length,
      candidateFetchErrors: uniqueRows.filter((row) => row.errors.length > 0).length,
      crossStoreExactMatches: crossStoreExactGroups.size,
      crossStoreExactMatchRows: counts.cross_store_exact_match,
      exactMatchSameStoreDuplicate: counts.exact_match_same_store_duplicate,
      variantColor: counts.variant_color,
      variantCapacity: counts.variant_capacity,
      differentModel: counts.different_model,
      falsePositive: counts.false_positive,
      targetsWithExactMatchesFromMultipleStores: targetsWithExact.size,
      warnings: uniqueRows.reduce((total, row) => total + row.warnings.length, 0),
      errors: uniqueRows.reduce((total, row) => total + row.errors.length, 0),
    },
    targetSummaries: buildTargetSummaries(uniqueRows),
    results: results.sort((left, right) => rowScore(right) - rowScore(left)),
  };
}

async function enrichCandidate(candidate: TargetCandidate): Promise<EnrichedCandidate> {
  const warnings: string[] = [];
  const errors: string[] = [];
  let detail: DetailData = {
    name: null,
    brand: null,
    category: null,
    price: null,
    currency: null,
    imageUrl: null,
    shortDescription: null,
    specifications: {},
    evidenceTexts: [],
    warnings: [],
  };

  if (!candidate.url) {
    errors.push("missing_offer_url");
  } else {
    try {
      const html = await fetchDetailHtml(candidate.url);
      detail = parseDetailPage(cheerio.load(html), candidate);
      warnings.push(...detail.warnings);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }

  const normalizedDetailName = normalizeProductName(
    detail.name ?? candidate.productNormalizedName,
  );
  const enrichedName =
    normalizedDetailName.name ||
    candidate.productNormalizedName;
  const brand =
    detail.brand ??
    detectBrand(`${enrichedName} ${candidate.productNormalizedName}`) ??
    "Sin marca";
  const category =
    detail.category ??
    detectCategory(enrichedName, inferTargetCategory(candidate.target)) ??
    inferTargetCategory(candidate.target);
  const price = detail.price ?? candidate.price;
  const currency = detail.currency ?? candidate.currency;
  const specifications = detail.specifications;
  const evidenceTexts = buildEvidenceTexts(candidate, detail, enrichedName);
  const attributes = extractAttributes({
    name: enrichedName,
    brand,
    category,
    specifications,
    shortDescription: detail.shortDescription,
    url: candidate.url,
    nameWarnings: normalizedDetailName.warnings,
    evidenceTexts,
  });
  const matchSource = [
    enrichedName,
    attributes.commercialModel,
    attributes.color.join(" "),
    attributes.ram.map((value) => `${value} ram`).join(" "),
    attributes.storage.join(" "),
    attributes.connectivity.join(" "),
    attributes.sim.join(" "),
    attributes.versionVariant.join(" "),
    specValue(specifications, ["modelo", "model"]),
    specValue(specifications, ["almacenamiento", "capacidad", "memoria interna"]),
    specValue(specifications, ["memoria ram", "ram"]),
    specValue(specifications, ["color"]),
    specValue(specifications, ["sim"]),
    specValue(specifications, ["conectividad"]),
  ]
    .filter(Boolean)
    .join(" ");
  const match = buildProductMatchIdentity({
    name: matchSource || enrichedName,
    brandName: brand,
    categorySlug: category,
  });

  return {
    candidate,
    enrichedProduct: enrichedName,
    brand,
    category,
    price,
    currency,
    imageUrl: detail.imageUrl,
    attributes,
    detectedAttributes: detectedAttributeKeys(attributes),
    missingAttributes: missingAttributeKeys(attributes),
    warnings,
    errors,
    match,
  };
}

function parseDetailPage(
  $: cheerio.CheerioAPI,
  candidate: TargetCandidate,
): DetailData {
  const jsonProduct = parseJsonLdProduct($);
  const specifications = extractSpecifications($);
  const metaTexts = extractMetaTexts($);
  const htmlDetailTexts = extractHtmlDetailTexts($);
  const name =
    textFromSelectors($, [
      "h1.page-title span",
      "h1.home-title",
      "h2.title-product",
      "h1",
      "title",
    ]) ?? stringFromJson(jsonProduct?.name);
  const brand =
    specValue(specifications, ["marca", "brand"]) ??
    stringFromJson(jsonObjectValue(jsonProduct?.brand, "name")) ??
    stringFromJson(jsonProduct?.brand);
  const categoryText =
    specValue(specifications, ["categoria", "category"]) ??
    stringFromJson(jsonProduct?.category);
  const priceText =
    stringFromJson(jsonObjectValue(jsonProduct?.offers, "price")) ??
    textFromSelectors($, [
      "[data-price-amount]",
      ".price-final_price .price",
      ".price",
      ".precio",
      ".principal-py",
      ".price-container",
    ]);
  const imageUrl =
    absoluteUrl(
      candidate.url ?? "",
      stringFromJson(jsonArrayValue(jsonProduct?.image, 0)) ?? undefined,
    ) ??
    absoluteUrl(candidate.url ?? "", stringFromJson(jsonProduct?.image) ?? undefined) ??
    absoluteUrl(
      candidate.url ?? "",
      $("meta[property='og:image']").first().attr("content"),
    ) ??
    absoluteUrl(
      candidate.url ?? "",
      $("img.gallery-placeholder__image, img.fotorama__img, img.slider-product-image")
        .first()
        .attr("src"),
    );
  const shortDescription =
    cleanNullable(
      $("meta[name='description']").first().attr("content") ??
        stringFromJson(jsonProduct?.description) ??
        textFromSelectors($, [
          ".product.attribute.overview .value",
          ".product.attribute.description .value",
          ".info-description-section",
          ".description",
        ]),
    ) ?? null;
  const evidenceTexts = compactEvidenceTexts([
    { source: "json_ld", text: jsonLdProductText(jsonProduct) },
    { source: "meta_tags", text: metaTexts.join(" | ") },
    { source: "html_detail", text: htmlDetailTexts.join(" | ") },
    {
      source: "specs_table",
      text: Object.entries(specifications)
        .map(([key, value]) => `${key}: ${value}`)
        .join(" | "),
    },
  ]);
  const warnings: string[] = [];

  if (!name) warnings.push("missing_detail_name");
  if (Object.keys(specifications).length === 0) {
    warnings.push("missing_visible_specifications");
  }

  return {
    name,
    brand,
    category: categoryText
      ? detectCategory(categoryText, inferTargetCategory(candidate.target))
      : null,
    price: parsePrice(priceText ?? undefined),
    currency: detectCurrency(priceText ?? undefined),
    imageUrl: imageUrl ?? null,
    shortDescription,
    specifications,
    evidenceTexts,
    warnings,
  };
}

function classifyTargetCandidate(
  target: TargetProduct,
  candidate: EnrichedCandidate,
): ClassificationResult {
  const sharedSignals = sharedSignalsFor(target, candidate);
  const differences = differencesFor(target, candidate);

  if (!hasComparableSignal(target, candidate)) {
    return {
      classification: "false_positive",
      reason: "No comparte senales fuertes suficientes con el producto objetivo.",
      sharedSignals,
      differences,
    };
  }

  if (target.category !== candidate.category) {
    return {
      classification: "false_positive",
      reason: `Categoria distinta (${target.category} vs ${candidate.category}).`,
      sharedSignals,
      differences,
    };
  }

  if (slugify(target.brand) !== slugify(candidate.brand)) {
    return {
      classification: "false_positive",
      reason: `Marca distinta (${target.brand} vs ${candidate.brand}).`,
      sharedSignals,
      differences,
    };
  }

  if (target.match.exactKey === candidate.match.exactKey) {
    return {
      classification: "exact_match",
      reason:
        "Coinciden marca, categoria, modelo, RAM, almacenamiento, conectividad, SIM, color y variante enriquecida.",
      sharedSignals,
      differences,
    };
  }

  if (target.match.modelKey === candidate.match.modelKey) {
    if (hasCapacityDifference(target.match, candidate.match)) {
      return {
        classification: "variant_capacity",
        reason:
          "Mismo modelo base, pero cambia o falta RAM, almacenamiento, conectividad, SIM o variante.",
        sharedSignals,
        differences,
      };
    }

    if (hasColorDifference(target.match.colors, candidate.match.colors)) {
      return {
        classification: "variant_color",
        reason:
          "Mismo modelo base, pero cambia el color o falta color en uno de los nombres.",
        sharedSignals,
        differences,
      };
    }
  }

  if (isSameFamilyDifferentModel(target, candidate)) {
    return {
      classification: "different_model",
      reason:
        "Comparten marca/categoria y familia, pero el modelo o version exacta cambia.",
      sharedSignals,
      differences,
    };
  }

  return {
    classification: "false_positive",
    reason:
      "La similitud viene de terminos genericos o insuficientes; no es comparable con seguridad.",
    sharedSignals,
    differences,
  };
}

function buildTargetProduct(candidate: TargetCandidate): TargetProduct {
  const name =
    normalizeProductName(candidate.targetNormalizedName || candidate.target).name ||
    candidate.target;
  const brand = detectTargetBrand(name);
  const category = inferTargetCategory(name);
  const match = buildProductMatchIdentity({
    name,
    brandName: brand,
    categorySlug: category,
  });

  return {
    target: candidate.target,
    name,
    brand,
    category,
    match,
  };
}

function inferTargetCategory(value: string): CategorySlug {
  const normalized = ` ${stripDiacritics(value).toLowerCase()} `;
  if (/\bipad\b|\btablet\b/.test(normalized)) return "tablets";
  if (/\bnotebook\b|\blaptop\b|\bmacbook\b|\bideapad\b|\bvivobook\b/.test(normalized)) {
    return "notebooks";
  }
  if (/\bwatch\b|\bsmartwatch\b|\bband\b|\breloj\b/.test(normalized)) {
    return "smartwatches";
  }
  if (/\bbuds\b|\btune\b|\bauricular\b|\bheadset\b|\bairpods\b/.test(normalized)) {
    return "auriculares";
  }
  if (/\bps5\b|\bplaystation\b|\bxbox\b|\bnintendo\b|\bswitch\b/.test(normalized)) {
    return "consolas";
  }
  if (/\bpower\s*bank\b|\bcargador\b|\bcable\b|\badaptador\b/.test(normalized)) {
    return "accesorios";
  }
  if (detectCategory(value)) return detectCategory(value) ?? "accesorios";
  return "celulares";
}

function detectTargetBrand(name: string) {
  const normalized = ` ${stripDiacritics(name).toLowerCase()} `;
  if (/\b(redmi|poco)\b/.test(normalized)) return "Xiaomi";
  if (/\bplaystation\b|\bps5\b|\bps4\b/.test(normalized)) return "Sony";
  return detectBrand(name);
}

function hasComparableSignal(target: TargetProduct, candidate: EnrichedCandidate) {
  const sharedTokens = intersection(modelTokens(target.match), modelTokens(candidate.match));
  const hasStrongToken = sharedTokens.some(isStrongModelToken);

  if (target.match.exactKey === candidate.match.exactKey) return true;
  if (
    target.category === candidate.category &&
    slugify(target.brand) === slugify(candidate.brand) &&
    target.match.modelKey === candidate.match.modelKey
  ) {
    return true;
  }
  if (
    target.category === candidate.category &&
    slugify(target.brand) === slugify(candidate.brand) &&
    hasStrongToken
  ) {
    return true;
  }

  return false;
}

function sharedSignalsFor(target: TargetProduct, candidate: EnrichedCandidate) {
  const signals = new Set<string>();
  if (slugify(target.brand) === slugify(candidate.brand)) {
    signals.add(`brand:${target.brand}`);
  }
  if (target.category === candidate.category) signals.add(`category:${target.category}`);
  if (target.match.modelKey === candidate.match.modelKey) {
    signals.add(`model:${target.match.modelKey}`);
  }
  for (const token of intersection(modelTokens(target.match), modelTokens(candidate.match))) {
    signals.add(`token:${token}`);
  }
  for (const value of intersection(target.match.storage, candidate.match.storage)) {
    signals.add(`storage:${value}`);
  }
  for (const value of intersection(target.match.ram, candidate.match.ram)) {
    signals.add(`ram:${value}`);
  }
  for (const value of intersection(target.match.colors, candidate.match.colors)) {
    signals.add(`color:${value}`);
  }
  return Array.from(signals).slice(0, 20);
}

function differencesFor(target: TargetProduct, candidate: EnrichedCandidate) {
  const differences: string[] = [];
  pushDifference(differences, "category", [target.category], [candidate.category]);
  pushDifference(differences, "brand", [target.brand], [candidate.brand]);
  pushDifference(
    differences,
    "model",
    [target.match.modelKey],
    [candidate.match.modelKey],
  );
  pushDifference(differences, "color", target.match.colors, candidate.match.colors);
  pushDifference(differences, "storage", target.match.storage, candidate.match.storage);
  pushDifference(differences, "ram", target.match.ram, candidate.match.ram);
  pushDifference(
    differences,
    "connectivity",
    target.match.connectivity,
    candidate.match.connectivity,
  );
  pushDifference(differences, "sim", target.match.sim, candidate.match.sim);
  pushDifference(
    differences,
    "variant",
    target.match.accessorySpecs,
    candidate.match.accessorySpecs,
  );
  return differences;
}

function pushDifference(
  differences: string[],
  label: string,
  left: string[],
  right: string[],
) {
  if (sameSet(left, right)) return;
  differences.push(`${label}: ${left.join("+") || "none"} != ${right.join("+") || "none"}`);
}

function hasCapacityDifference(left: ProductMatchIdentity, right: ProductMatchIdentity) {
  return (
    !sameSet(left.storage, right.storage) ||
    !sameSet(left.ram, right.ram) ||
    !sameSet(left.connectivity, right.connectivity) ||
    !sameSet(left.sim, right.sim) ||
    !sameSet(left.accessorySpecs, right.accessorySpecs)
  );
}

function hasColorDifference(leftColors: string[], rightColors: string[]) {
  return !sameSet(leftColors, rightColors);
}

function isSameFamilyDifferentModel(
  target: TargetProduct,
  candidate: EnrichedCandidate,
) {
  if (target.category !== candidate.category) return false;
  if (slugify(target.brand) !== slugify(candidate.brand)) return false;
  const shared = intersection(modelTokens(target.match), modelTokens(candidate.match));
  return shared.some(isStrongModelToken);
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
  "airpods",
  "watch",
  "band",
  "galaxy",
  "redmi",
  "poco",
  "playstation",
  "ps5",
  "ps4",
  "xbox",
  "nintendo",
  "switch",
  "buds",
  "tune",
  "jbl",
  "ideapad",
  "vivobook",
  "thinkpad",
]);

function isStrongModelToken(token: string) {
  return /\d/.test(token) || strongModelTokens.has(token);
}

function extractSpecifications($: cheerio.CheerioAPI) {
  const specs = new Map<string, string>();
  $("tr").each((_, row) => {
    const cells = $(row)
      .children("th,td")
      .toArray()
      .map((cell) => cleanText($(cell).text()));
    if (cells.length >= 2) addSpec(specs, cells[0], cells.slice(1).join(" "));
  });
  $(".additional-attributes-wrapper li, .product.attribute, .attributes li").each(
    (_, element) => {
      const label = cleanText(
        $(element).find(".label, .type, strong, b").first().text(),
      );
      const value = cleanText(
        $(element).find(".value").first().text() ||
          cleanText($(element).text()).replace(label, ""),
      );
      if (label && value) addSpec(specs, label, value);
    },
  );
  $("li, p, div.codigo-stock").each((_, element) => {
    const loose = parseLooseSpecLine(cleanText($(element).text()));
    if (loose) addSpec(specs, loose.label, loose.value);
  });
  return Object.fromEntries(Array.from(specs.entries()).slice(0, 60));
}

function extractMetaTexts($: cheerio.CheerioAPI) {
  const selectors = [
    "meta[name='description']",
    "meta[property='og:title']",
    "meta[property='og:description']",
    "meta[name='twitter:title']",
    "meta[name='twitter:description']",
    "meta[property='product:color']",
    "meta[property='product:retailer_item_id']",
  ];
  return selectors
    .map((selector) => cleanNullable($(selector).first().attr("content")))
    .filter((value): value is string => Boolean(value));
}

function extractHtmlDetailTexts($: cheerio.CheerioAPI) {
  const selectors = [
    ".product.attribute.overview .value",
    ".product.attribute.description .value",
    ".info-description-section",
    ".description",
    ".product-options-wrapper",
    ".swatch-attribute",
    ".swatch-attribute-options",
    ".product-info-main",
    ".codigo-stock",
    ".sku",
    ".stock",
    "[data-option-label]",
  ];
  return selectors
    .flatMap((selector) =>
      $(selector)
        .toArray()
        .map((element) => cleanNullable($(element).attr("data-option-label") ?? $(element).text())),
    )
    .filter((value): value is string => Boolean(value))
    .filter((value, index, values) => values.indexOf(value) === index)
    .slice(0, 30);
}

function jsonLdProductText(product: Record<string, JsonValue> | null) {
  if (!product) return "";
  return [
    stringFromJson(product.name),
    stringFromJson(product.description),
    stringFromJson(product.sku),
    stringFromJson(product.mpn),
    stringFromJson(product.model),
    stringFromJson(product.color),
    stringFromJson(product.category),
    stringFromJson(jsonObjectValue(product.brand, "name")),
    stringFromJson(product.brand),
  ]
    .filter(Boolean)
    .join(" | ");
}

function parseLooseSpecLine(text: string) {
  if (!text || text.length > 180) return null;
  const colonMatch = text.match(/^([A-Za-z0-9 /._-]{2,40})\s*:\s*(.+)$/);
  if (colonMatch) return { label: colonMatch[1], value: colonMatch[2] };
  const labels = [
    "SKU",
    "Marca",
    "Modelo",
    "Color",
    "Memoria RAM",
    "RAM",
    "Almacenamiento interno",
    "Almacenamiento",
    "Capacidad",
    "Conectividad",
    "SIM",
    "Version",
    "Cod.",
    "Codigo",
  ];
  const normalized = stripDiacritics(text).toLowerCase();
  for (const label of labels) {
    const normalizedLabel = stripDiacritics(label).toLowerCase().replace(/\.$/, "");
    if (!normalized.startsWith(normalizedLabel)) continue;
    const value = cleanText(text.slice(label.length).replace(/^[:.\s]+/, ""));
    if (value) return { label, value };
  }
  return null;
}

function addSpec(map: Map<string, string>, label: string, value: string) {
  const cleanLabel = cleanText(label).replace(/:$/, "");
  const cleanValue = cleanText(value);
  if (!cleanLabel || !cleanValue || cleanLabel === cleanValue) return;
  const key = normalizeSpecKey(cleanLabel);
  if (!key || map.has(key)) return;
  map.set(key, cleanValue.slice(0, 500));
}

function extractAttributes({
  name,
  brand,
  category,
  specifications,
  shortDescription,
  url,
  nameWarnings,
  evidenceTexts,
}: {
  name: string;
  brand: string;
  category: CategorySlug;
  specifications: Record<string, string>;
  shortDescription: string | null;
  url: string | null;
  nameWarnings: string[];
  evidenceTexts: EvidenceText[];
}): EnrichedAttributes {
  const decodedUrl = safeDecodeURIComponent(url ?? "");
  const realEvidenceText = evidenceTexts
    .filter((item) => item.source !== "target_query")
    .map((item) => item.text)
    .join(" ");
  const source = ` ${stripDiacritics(`${name} ${realEvidenceText} ${decodedUrl}`).toLowerCase()} `;
  const nameSource = ` ${stripDiacritics(
    [
      name,
      shortDescription,
      decodedUrl,
      specValue(specifications, ["modelo", "model"]),
      specValue(specifications, ["color"]),
      specValue(specifications, ["sim"]),
    ]
      .filter(Boolean)
      .join(" "),
  ).toLowerCase()} `;
  const sim = extractSim(source, specifications);
  const evidence = extractAttributeEvidence({
    evidenceTexts,
    brand,
    category,
    specifications,
  });
  const normalizationNotes = uniqueSorted([
    ...normalizationNotesForSource(source),
    ...nameWarnings.filter((warning) => warning === "cleaned_store_prefix"),
    ...(sim.includes("esim") && sim.includes("nano-sim")
      ? ["sim_equivalent_normalized"]
      : []),
  ]);
  return {
    sku:
      specValue(specifications, ["sku", "codigo", "cod", "cod."]) ??
      extractSku(`${name} ${decodedUrl}`),
    commercialModel:
      specValue(specifications, ["modelo", "model"]) ??
      extractCommercialModel(`${name} ${decodedUrl}`, brand),
    color: extractColors(nameSource, specifications),
    ram: extractRam(source, specifications, category),
    storage: extractStorage(source, specifications, category),
    connectivity: extractConnectivity(source, specifications, category),
    sim,
    versionVariant: extractVersionVariant(nameSource),
    shortDescription,
    specifications,
    normalizationNotes,
    evidence,
  };
}

function buildEvidenceTexts(
  candidate: TargetCandidate,
  detail: DetailData,
  enrichedName: string,
) {
  return compactEvidenceTexts([
    {
      source: "title",
      text: [enrichedName, candidate.productFound, candidate.productNormalizedName]
        .filter(Boolean)
        .join(" | "),
    },
    { source: "url", text: buildEvidenceText(candidate.url ?? "") },
    ...detail.evidenceTexts,
    {
      source: "target_query",
      text: [candidate.target, candidate.query, candidate.targetNormalizedName]
        .filter(Boolean)
        .join(" | "),
    },
  ]);
}

function extractAttributeEvidence({
  evidenceTexts,
  brand,
  category,
  specifications,
}: {
  evidenceTexts: EvidenceText[];
  brand: string;
  category: CategorySlug;
  specifications: Record<string, string>;
}) {
  const evidence: AttributeEvidence[] = [];
  const seen = new Set<string>();

  const addEvidence = (
    attribute: EvidenceAttribute,
    value: string | null | undefined,
    source: EvidenceSource,
    snippetSource: string,
  ) => {
    const cleanValue = cleanNullable(value);
    if (!cleanValue) return;
    const key = `${attribute}|${cleanValue.toLowerCase()}|${source}`;
    if (seen.has(key)) return;
    seen.add(key);
    evidence.push({
      attribute,
      value: cleanValue,
      source,
      snippet: evidenceSnippet(snippetSource, cleanValue),
    });
  };

  for (const item of evidenceTexts) {
    const text = item.text;
    const source = ` ${stripDiacritics(text).toLowerCase()} `;
    const sourceSpecs = item.source === "specs_table" ? specifications : {};
    const identity = buildProductMatchIdentity({
      name: text,
      brandName: brand,
      categorySlug: category,
    });

    if (hasUsefulModelEvidence(identity.modelKey)) {
      addEvidence("model", identity.modelKey, item.source, text);
    }
    for (const code of extractModelCodes(text)) {
      addEvidence("model_code", code.toUpperCase(), item.source, text);
    }
    addEvidence("sku", extractSku(text), item.source, text);
    if (item.source === "specs_table") {
      addEvidence(
        "commercial_model",
        specValue(specifications, ["modelo", "model"]),
        item.source,
        text,
      );
      addEvidence("brand", specValue(specifications, ["marca", "brand"]), item.source, text);
      addEvidence(
        "category",
        specValue(specifications, ["categoria", "category"]),
        item.source,
        text,
      );
    }

    for (const value of extractColors(source, sourceSpecs)) {
      addEvidence("color", value, item.source, text);
    }
    for (const value of extractRam(source, sourceSpecs, category)) {
      addEvidence("ram", value, item.source, text);
    }
    for (const value of extractStorage(source, sourceSpecs, category)) {
      addEvidence("storage", value, item.source, text);
    }
    for (const value of extractConnectivity(source, sourceSpecs, category)) {
      addEvidence("connectivity", value, item.source, text);
    }
    for (const value of extractSim(source, sourceSpecs)) {
      addEvidence("sim", value, item.source, text);
    }
    for (const value of extractVersionVariant(source)) {
      addEvidence("version_variant", value, item.source, text);
    }
  }

  return evidence;
}

function compactEvidenceTexts(items: EvidenceText[]) {
  const seen = new Set<string>();
  const compact: EvidenceText[] = [];
  for (const item of items) {
    const text = cleanNullable(item.text);
    if (!text) continue;
    const key = `${item.source}|${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    compact.push({ source: item.source, text: text.slice(0, 1200) });
  }
  return compact;
}

function evidenceSnippet(text: string, value: string) {
  const clean = cleanText(text);
  const index = stripDiacritics(clean)
    .toLowerCase()
    .indexOf(stripDiacritics(value).toLowerCase());
  if (index === -1) return clean.slice(0, 180);
  return clean.slice(Math.max(0, index - 55), index + value.length + 90).trim();
}

function hasUsefulModelEvidence(modelKey: string) {
  const tokens = modelKey
    .split("-")
    .filter((token) => token.length > 1 || /\d/.test(token))
    .filter((token) => !genericTokens.has(token));
  return tokens.some(isStrongModelToken);
}

function extractColors(source: string, specifications: Record<string, string>) {
  const colorSource = ` ${stripDiacritics(
    `${specValue(specifications, ["color"]) ?? ""} ${source}`,
  ).toLowerCase()} `;
  const colors = new Set<string>();
  const colorAliases: Array<{ canonical: string; aliases: string[] }> = [
    { canonical: "black", aliases: ["black", "negro", "negra", "preto"] },
    { canonical: "white", aliases: ["white", "blanco", "blanca", "branco"] },
    { canonical: "blue", aliases: ["blue", "azul", "marino", "ultramarine"] },
    { canonical: "purple", aliases: ["purple", "purpura", "violeta", "violet"] },
    { canonical: "pink", aliases: ["pink", "rosa", "rose"] },
    { canonical: "gray", aliases: ["gray", "grey", "gris", "grafito", "graphite"] },
    { canonical: "silver", aliases: ["silver", "plata", "plateado"] },
    { canonical: "gold", aliases: ["gold", "dorado"] },
    { canonical: "green", aliases: ["green", "verde"] },
    { canonical: "red", aliases: ["red", "rojo", "roja"] },
    { canonical: "yellow", aliases: ["yellow", "amarillo", "amarilla"] },
    { canonical: "orange", aliases: ["orange", "naranja"] },
    { canonical: "titanium", aliases: ["titanium", "titanio"] },
    { canonical: "natural", aliases: ["natural"] },
    { canonical: "midnight", aliases: ["midnight"] },
    { canonical: "starlight", aliases: ["starlight"] },
  ];
  for (const color of colorAliases) {
    if (color.aliases.some((alias) => hasWord(colorSource, alias))) {
      colors.add(color.canonical);
    }
  }
  return Array.from(colors).sort();
}

function extractRam(
  source: string,
  specifications: Record<string, string>,
  category: CategorySlug,
) {
  if (category === "accesorios") return [];
  const values = new Set<string>();
  const ramSource = normalizeCapacityText(`${source} ${stripDiacritics(
    specValue(specifications, ["memoria ram", "ram"]) ?? "",
  ).toLowerCase()}`);
  collectComboRam(values, ramSource, category);
  for (const match of ramSource.matchAll(/\b(64|128|256|512)\s*gb\s*(4|6|8|12|16|24|32)\s*gb[-_\s]*ram\b/gi)) {
    addRam(values, match[2]);
  }
  for (const match of ramSource.matchAll(/\b(\d{1,2})\s*gb[-_\s]*(?:ram|memoria ram|de ram)\b/gi)) {
    addRam(values, match[1]);
  }
  for (const match of ramSource.matchAll(/\b(?:ram|memoria ram)\s*(\d{1,2})\s*gb\b/gi)) {
    addRam(values, match[1]);
  }
  return Array.from(values).sort(sortSpecValues);
}

function extractStorage(
  source: string,
  specifications: Record<string, string>,
  category: CategorySlug,
) {
  const values = new Set<string>();
  const directStorageSource = stripDiacritics(
    specValue(specifications, [
      "almacenamiento",
      "almacenamiento interno",
      "capacidad",
      "memoria interna",
      "disco",
      "ssd",
    ]) ?? "",
  ).toLowerCase();
  collectStorageValues(values, directStorageSource, category);
  if (values.size > 0) return Array.from(values).sort(sortSpecValues);

  const storageSource = normalizeCapacityText(`${source} ${directStorageSource}`);
  collectStorageValues(values, storageSource, category);
  return Array.from(values).sort(sortSpecValues);
}

function collectStorageValues(
  values: Set<string>,
  storageSource: string,
  category: CategorySlug,
) {
  collectComboStorage(values, storageSource, category);
  for (const match of storageSource.matchAll(/\b(64|128|256|512)\s*gb\s*(4|6|8|12|16|24|32)\s*gb[-_\s]*ram\b/gi)) {
    values.add(`${Number(match[1])}gb`);
  }
  for (const match of storageSource.matchAll(/\b(\d+)\s*(tb|gb)\b/gi)) {
    const amount = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (unit === "tb") {
      values.add(`${amount}tb`);
    } else if (category === "accesorios" || amount >= 32) {
      values.add(`${amount}gb`);
    }
  }
  if (category === "accesorios") {
    for (const match of storageSource.matchAll(/\b(\d{1,3}(?:[.,]\d{3})+|\d{4,6})\s*mah\b/gi)) {
      values.add(`${Number(match[1].replace(/[.,]/g, ""))}mah`);
    }
  }
}

function extractConnectivity(
  source: string,
  specifications: Record<string, string>,
  category: CategorySlug,
) {
  const value = `${source} ${stripDiacritics(
    specValue(specifications, ["conectividad"]) ?? "",
  ).toLowerCase()}`;
  const values = new Set<string>();
  if (/\b5g\b/i.test(value)) values.add("5g");
  if (/\b4g\b/i.test(value)) values.add("4g");
  if (/\blte\b/i.test(value)) values.add("lte");
  if (category !== "celulares" && /\bwifi\b|\bwi-fi\b/i.test(value)) {
    values.add("wifi");
  }
  return Array.from(values).sort();
}

function extractSim(source: string, specifications: Record<string, string>) {
  const value = `${source} ${stripDiacritics(
    specValue(specifications, ["sim"]) ?? "",
  ).toLowerCase()}`;
  const values = new Set<string>();
  if (/\bdual\s*sim\b/i.test(value)) values.add("dual-sim");
  if (/\bnano(?:\s*sim)?\b|\bnano\s*[+/.-]\s*e\s*sim\b|\bchip\s*fisico\b|\bchip\s*fi?sico\b/i.test(value)) {
    values.add("nano-sim");
  }
  if (/\bsingle\s*sim\b/i.test(value)) values.add("single-sim");
  if (/\besim\b|\be-sim\b|\be\s*sim\b|\bnano\s*[+/.-]\s*e\s*sim\b/i.test(value)) values.add("esim");
  return Array.from(values).sort();
}

function extractVersionVariant(source: string) {
  const variants = new Set<string>();
  const variantPatterns: Array<[string, RegExp]> = [
    ["pro-max", /\bpro\s*max\b/i],
    ["pro", /\bpro\b/i],
    ["plus", /\bplus\b/i],
    ["ultra", /\bultra\b/i],
    ["max", /\bmax\b/i],
    ["slim", /\bslim\b/i],
    ["digital", /\bdigital\b/i],
    ["disc", /\b(con\s*lector|con\s*lectora|disc)\b/i],
    ["global", /\bglobal\b/i],
    ["latam", /\blatam\b/i],
    ["anatel", /\banatel\b/i],
  ];
  for (const [label, pattern] of variantPatterns) {
    if (pattern.test(source)) variants.add(label);
  }
  return Array.from(variants).sort();
}

function normalizeCapacityText(value: string) {
  return value
    .replace(/\b(\d{1,2})\s*gb\s*[+/]\s*(\d{2,4}|1|2)\s*(gb|tb)\b/gi, "$1GB/$2$3")
    .replace(
      /\b(4|6|8|12|16|24|32)\s*[+/]\s*(64|128|256|512)\b(?!\s*(?:mp|hz|w|watts?|mm|cm|m|\"|pulg|pulgadas))/gi,
      "$1GB/$2GB",
    )
    .replace(/\b(\d{1,3})[.,](\d{3})\s*mah\b/gi, "$1$2mAh");
}

function normalizationNotesForSource(source: string) {
  const notes: string[] = [];
  if (/\b\d(?:[.,]\d)\s*(?:"|pulg|pulgadas|inch|inches)?\b/i.test(source)) {
    notes.push("ignored_screen_size_as_ram");
  }
  if (/\b\d{1,3}\s*mp\b/i.test(source)) {
    notes.push("ignored_camera_mp_as_storage");
  }
  if (/\b\d{1,4}\s*(?:hz|w|watts?|mm|cm)\b/i.test(source)) {
    notes.push("ignored_measurement_as_storage");
  }
  return notes;
}

function collectComboRam(
  values: Set<string>,
  source: string,
  category: CategorySlug,
) {
  if (!supportsRamStorageCombo(category)) return;
  for (const match of source.matchAll(comboCapacityPattern)) {
    addRam(values, match[1]);
  }
}

function collectComboStorage(
  values: Set<string>,
  source: string,
  category: CategorySlug,
) {
  if (!supportsRamStorageCombo(category)) return;
  for (const match of source.matchAll(comboCapacityPattern)) {
    const amount = Number(match[2]);
    const unit = (match[3] ?? "gb").toLowerCase();
    if (unit === "tb" || amount <= 2) {
      values.add(`${amount}tb`);
    } else if (amount >= 32) {
      values.add(`${amount}gb`);
    }
  }
}

const comboCapacityPattern =
  /\b(4|6|8|12|16|24|32)\s*(?:gb)?\s*[+/]\s*(64|128|256|512|1|2)\s*(tb|gb)?\b(?!\s*(?:mp|hz|w|watts?|mm|cm|m|\"|pulg|pulgadas))/gi;

function supportsRamStorageCombo(category: CategorySlug) {
  return (
    category === "celulares" ||
    category === "notebooks" ||
    category === "tablets"
  );
}

function addRam(values: Set<string>, value: string) {
  const amount = Number(value);
  if ([4, 6, 8, 12, 16, 24, 32].includes(amount)) {
    values.add(`${amount}gb`);
  }
}

function detectedAttributeKeys(attributes: EnrichedAttributes) {
  return attributeKeys.filter((key) => hasAttribute(attributes, key));
}

function missingAttributeKeys(attributes: EnrichedAttributes) {
  return attributeKeys.filter((key) => !hasAttribute(attributes, key));
}

function hasAttribute(attributes: EnrichedAttributes, key: AttributeKey) {
  if (key === "specifications") {
    return Object.keys(attributes.specifications).length > 0;
  }
  const value = attributes[key];
  if (Array.isArray(value)) return value.length > 0;
  return Boolean(value);
}

type AttributeKey = keyof EnrichedAttributes;

const attributeKeys: AttributeKey[] = [
  "sku",
  "commercialModel",
  "color",
  "ram",
  "storage",
  "connectivity",
  "sim",
  "versionVariant",
  "shortDescription",
  "specifications",
];

function buildTargetSummaries(rows: ClassifiedCandidate[]): TargetSummary[] {
  const rowsByTarget = groupBy(rows, (row) => row.candidate.target);
  return Array.from(rowsByTarget.entries()).map(([target, targetRows]) => {
    const storesWithResults = Array.from(
      new Set(targetRows.map((row) => row.candidate.store)),
    );
    const counts = countClassifications(targetRows);
    const exactGroups = new Set(
      targetRows
        .filter((row) => row.classification === "cross_store_exact_match")
        .map((row) => row.matchKey),
    );

    return {
      target,
      queriesRun: Array.from(new Set(targetRows.map((row) => row.candidate.query))),
      storesWithResults,
      uniqueCandidates: targetRows.length,
      crossStoreExactMatchCount: exactGroups.size,
      exactMatchSameStoreDuplicateCount:
        counts.exact_match_same_store_duplicate,
      variantColorCount: counts.variant_color,
      variantCapacityCount: counts.variant_capacity,
      differentModelCount: counts.different_model,
      falsePositiveCount: counts.false_positive,
      bestCandidateByStore: storesWithResults
        .map((store) => bestCandidateForStore(targetRows, store))
        .filter((row): row is ClassifiedCandidate => row !== null)
        .map((row) => ({
          store: row.candidate.store,
          product: row.enrichedProduct,
          query: row.candidate.query,
          price: row.price,
          currency: row.currency,
          url: row.candidate.url,
          classification: row.classification,
          reason: row.reason,
        })),
    };
  });
}

function bestCandidateForStore(rows: ClassifiedCandidate[], store: TargetStoreSlug) {
  return (
    rows
      .filter((row) => row.candidate.store === store)
      .sort((left, right) => rowScore(right) - rowScore(left))[0] ?? null
  );
}

function selectCandidates(
  candidates: TargetCandidate[],
  options: TargetEnrichOptions,
) {
  const selectedKeys = new Set<string>();
  const selectedStores = new Map<TargetStoreSlug, number>();

  for (const candidate of candidates) {
    if (!candidate.url) continue;
    const key = fetchKey(candidate);
    if (selectedKeys.has(key)) continue;
    const count = selectedStores.get(candidate.store) ?? 0;
    if (count >= options.limit) continue;
    selectedKeys.add(key);
    selectedStores.set(candidate.store, count + 1);
  }

  return candidates.filter((candidate) => selectedKeys.has(fetchKey(candidate)));
}

async function readTargetCandidates(filePath: string, stores: TargetStoreSlug[]) {
  const csv = await readFile(filePath, "utf8");
  const [headers, ...rows] = parseCsv(csv);
  const index = new Map(headers.map((header, position) => [header, position]));
  const allowedStores = new Set(stores);

  return rows
    .map((row) => parseTargetCandidate(row, index))
    .filter((row): row is TargetCandidate => row !== null)
    .filter((row) => allowedStores.has(row.store))
    .filter((row) => Boolean(row.url))
    .sort((left, right) => sourceCandidateScore(right) - sourceCandidateScore(left));
}

function parseTargetCandidate(
  row: string[],
  index: Map<string, number>,
): TargetCandidate | null {
  const store = parseStore(cell(row, index, "store"));
  if (!store) return null;
  return {
    target: cell(row, index, "target"),
    query: cell(row, index, "query"),
    targetNormalizedName: cell(row, index, "target_normalized_name"),
    store,
    productFound: cell(row, index, "product_found"),
    productNormalizedName: cell(row, index, "product_normalized_name"),
    price: parseNullableNumber(cell(row, index, "price")),
    currency: parseCurrency(cell(row, index, "currency")),
    url: cell(row, index, "url") || null,
    sourceClassification: cell(row, index, "classification"),
    sourceReason: cell(row, index, "reason"),
    sourceUrl: cell(row, index, "source_url"),
  };
}

async function writeReport(report: TargetEnrichReport) {
  await mkdir(REPORT_DIR, { recursive: true });
  await Promise.all([
    writeFile(
      path.join(REPORT_DIR, "target-enrich-report.json"),
      `${JSON.stringify(report, null, 2)}\n`,
    ),
    writeFile(
      path.join(REPORT_DIR, "target-enrich-report.csv"),
      targetEnrichReportCsv(report),
    ),
    writeFile(
      path.join(REPORT_DIR, "target-enrich-summary.csv"),
      targetEnrichSummaryCsv(report),
    ),
  ]);
}

function targetEnrichReportCsv(report: TargetEnrichReport) {
  return toCsv(
    [
      "target",
      "query",
      "store",
      "source_product",
      "enriched_product",
      "brand",
      "category",
      "price",
      "currency",
      "url",
      "image_url",
      "sku",
      "commercial_model",
      "color",
      "ram",
      "storage",
      "connectivity",
      "sim",
      "version_variant",
      "normalization_notes",
      "attribute_evidence",
      "classification",
      "reason",
      "same_store_duplicate",
      "useful_cross_store_exact",
      "detected_attributes",
      "missing_attributes",
      "warnings",
      "errors",
      "match_exact_key",
      "match_variant_key",
      "specifications",
    ],
    report.results.map((row) => [
      row.candidate.target,
      row.candidate.query,
      row.candidate.store,
      row.candidate.productNormalizedName,
      row.enrichedProduct,
      row.brand,
      row.category,
      String(row.price ?? ""),
      row.currency,
      row.candidate.url ?? "",
      row.imageUrl ?? "",
      row.attributes.sku ?? "",
      row.attributes.commercialModel ?? "",
      row.attributes.color.join("|"),
      row.attributes.ram.join("|"),
      row.attributes.storage.join("|"),
      row.attributes.connectivity.join("|"),
      row.attributes.sim.join("|"),
      row.attributes.versionVariant.join("|"),
      row.attributes.normalizationNotes.join("|"),
      serializeAttributeEvidence(row.attributes.evidence),
      row.classification,
      row.reason,
      String(row.sameStoreDuplicate),
      String(row.usefulCrossStoreExact),
      row.detectedAttributes.join("|"),
      row.missingAttributes.join("|"),
      row.warnings.join("|"),
      row.errors.join("|"),
      row.match.exactKey,
      row.match.variantKey,
      serializeSpecifications(row.attributes.specifications),
    ]),
  );
}

function targetEnrichSummaryCsv(report: TargetEnrichReport) {
  return toCsv(
    [
      "target",
      "queries_run",
      "stores_with_results",
      "unique_candidates",
      "cross_store_exact_match_count",
      "exact_match_same_store_duplicate_count",
      "variant_color_count",
      "variant_capacity_count",
      "different_model_count",
      "false_positive_count",
      "best_candidate_by_store",
    ],
    report.targetSummaries.map((summary) => [
      summary.target,
      summary.queriesRun.join("|"),
      summary.storesWithResults.join("|"),
      String(summary.uniqueCandidates),
      String(summary.crossStoreExactMatchCount),
      String(summary.exactMatchSameStoreDuplicateCount),
      String(summary.variantColorCount),
      String(summary.variantCapacityCount),
      String(summary.differentModelCount),
      String(summary.falsePositiveCount),
      summary.bestCandidateByStore
        .map(
          (candidate) =>
            `${candidate.store}: ${candidate.product} (${candidate.classification}) ${candidate.price ?? ""} ${candidate.currency} ${candidate.url ?? ""}`,
        )
        .join(" | "),
    ]),
  );
}

function printReport(report: TargetEnrichReport) {
  console.log("Target enrich report (dry-run)");
  console.log(`- fuente: ${report.source}`);
  console.log(`- tiendas: ${report.stores.join(", ")}`);
  console.log(`- limite candidatos unicos por tienda: ${report.limit}`);
  console.log(`- productos objetivo evaluados: ${report.totals.targetsEvaluated}`);
  console.log(
    `- candidatos unicos enriquecidos: ${report.totals.candidatesEnriched}/${report.totals.uniqueCandidatesToEnrich}`,
  );
  console.log(
    `- cross_store_exact_match reales: ${report.totals.crossStoreExactMatches}`,
  );
  console.log(
    `- exact_match_same_store_duplicate: ${report.totals.exactMatchSameStoreDuplicate}`,
  );
  console.log(`- variant_color: ${report.totals.variantColor}`);
  console.log(`- variant_capacity: ${report.totals.variantCapacity}`);
  console.log(`- different_model: ${report.totals.differentModel}`);
  console.log(`- false_positive: ${report.totals.falsePositive}`);
  console.log(
    `- objetivos con exact_match en mas de una tienda: ${report.totals.targetsWithExactMatchesFromMultipleStores}`,
  );
  console.log(`- warnings: ${report.totals.warnings}`);
  console.log(`- errores: ${report.totals.errors}`);
  console.log("- JSON: data/import/target-enrich-report.json");
  console.log("- CSV: data/import/target-enrich-report.csv");
  console.log("- resumen CSV: data/import/target-enrich-summary.csv");
}

async function fetchDetailHtml(url: string) {
  try {
    return await fetchDetailHtmlOnce(url);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.startsWith("Timeout")) throw error;
    await delay(REQUEST_RETRY_DELAY_MS);
    return fetchDetailHtmlOnce(url);
  }
}

async function fetchDetailHtmlOnce(url: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        accept: "text/html,application/xhtml+xml",
        "accept-language": "es-PY,es;q=0.9",
        "user-agent":
          "PreciosParaguayBot/0.1 target-enrich-dry-run (+https://preciosparaguay.local)",
      },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} al leer ${url}`);
    return await response.text();
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`Timeout al leer ${url}`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function parseJsonLdProduct($: cheerio.CheerioAPI) {
  for (const script of $("script[type='application/ld+json']").toArray()) {
    const text = $(script).text().trim();
    if (!text) continue;
    for (const item of flattenJsonLd(safeJsonParse(text))) {
      if (item && item["@type"] === "Product") return item;
    }
  }
  return null;
}

function flattenJsonLd(value: unknown): Array<Record<string, JsonValue>> {
  if (Array.isArray(value)) return value.flatMap(flattenJsonLd);
  if (!isJsonObject(value)) return [];
  const graph = value["@graph"];
  return [value, ...(Array.isArray(graph) ? graph.flatMap(flattenJsonLd) : [])];
}

type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function stringFromJson(value: JsonValue | undefined): string | null {
  if (typeof value === "string") return cleanNullable(value);
  if (typeof value === "number") return String(value);
  return null;
}

function jsonObjectValue(value: JsonValue | undefined, key: string) {
  return isJsonObject(value) ? value[key] : undefined;
}

function jsonArrayValue(value: JsonValue | undefined, index: number) {
  return Array.isArray(value) ? value[index] : undefined;
}

function isJsonObject(value: unknown): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textFromSelectors($: cheerio.CheerioAPI, selectors: string[]) {
  for (const selector of selectors) {
    const element = $(selector).first();
    const value =
      element.attr("data-price-amount") ??
      element.attr("content") ??
      element.text();
    const clean = cleanNullable(value);
    if (clean) return clean;
  }
  return null;
}

function specValue(specs: Record<string, string>, keys: string[]) {
  for (const key of keys) {
    const value = specs[normalizeSpecKey(key)];
    if (value) return value;
  }
  return null;
}

function normalizeSpecKey(value: string) {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function parseArgs(args: string[]): TargetEnrichOptions {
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
    throw new Error(`Tienda no soportada para target-enrich-report: ${trimmed}`);
  });
}

function parseStore(value: string): TargetStoreSlug | null {
  if (value === "cellshop" || value === "tupi" || value === "megaelectronicos") {
    return value;
  }
  return null;
}

function parseLimit(value: string | boolean | undefined) {
  if (typeof value !== "string") return 50;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 300) {
    throw new Error("--limit debe ser un entero entre 1 y 300.");
  }
  return limit;
}

function parseCurrency(value: string): Currency {
  return value === "USD" ? "USD" : "PYG";
}

function parseNullableNumber(value: string) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function sourceCandidateScore(candidate: TargetCandidate) {
  const scores: Record<string, number> = {
    cross_store_exact_match: 700,
    exact_match_same_store_duplicate: 600,
    exact_match: 550,
    variant_color: 500,
    variant_capacity: 450,
    different_model: 250,
    false_positive: 100,
  };
  return scores[candidate.sourceClassification] ?? 0;
}

function countClassifications(rows: ClassifiedCandidate[]) {
  const counts: Record<MatchClassification, number> = {
    exact_match: 0,
    cross_store_exact_match: 0,
    exact_match_same_store_duplicate: 0,
    variant_color: 0,
    variant_capacity: 0,
    different_model: 0,
    false_positive: 0,
  };
  for (const row of rows) counts[row.classification] += 1;
  return counts;
}

function rowScore(row: ClassifiedCandidate) {
  const scores: Record<MatchClassification, number> = {
    cross_store_exact_match: 700,
    exact_match: 600,
    exact_match_same_store_duplicate: 550,
    variant_color: 500,
    variant_capacity: 450,
    different_model: 250,
    false_positive: 100,
  };
  return scores[row.classification] + row.sharedSignals.length;
}

function fetchKey(candidate: TargetCandidate) {
  return `${candidate.store}|${normalizeResultUrl(candidate.url ?? "")}`;
}

function resultDedupeKey(row: ClassifiedCandidate) {
  return `${row.candidate.target}|${fetchKey(row.candidate)}`;
}

function normalizeResultUrl(value: string) {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.toString().replace(/\/+$/g, "").toLowerCase();
  } catch {
    return value.trim().toLowerCase();
  }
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

function cell(row: string[], index: Map<string, number>, key: string) {
  const position = index.get(key);
  return position === undefined ? "" : (row[position] ?? "");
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

function uniqueBy<T>(items: T[], getKey: (item: T) => string) {
  const map = new Map<string, T>();
  for (const item of items) {
    const key = getKey(item);
    if (!key || map.has(key)) continue;
    map.set(key, item);
  }
  return Array.from(map.values());
}

function uniqueSorted(values: string[]) {
  return Array.from(new Set(values)).sort();
}

function intersection(left: string[], right: string[]) {
  const rightSet = new Set(right);
  return Array.from(new Set(left.filter((value) => rightSet.has(value))));
}

function sameSet(left: string[], right: string[]) {
  if (left.length !== right.length) return false;
  return [...left].sort().join("|") === [...right].sort().join("|");
}

function serializeSpecifications(specs: Record<string, string>) {
  return Object.entries(specs)
    .slice(0, 30)
    .map(([key, value]) => `${key}:${value}`)
    .join("|");
}

function serializeAttributeEvidence(evidence: AttributeEvidence[]) {
  return evidence
    .slice(0, 40)
    .map(
      (item) =>
        `${item.attribute}:${item.value}@${item.source}=${item.snippet.replace(/[|=]/g, " ").slice(0, 120)}`,
    )
    .join("|");
}

function toCsv(headers: string[], rows: string[][]) {
  return `${[headers, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\n")}\n`;
}

function escapeCsv(value: string) {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function cleanNullable(value: string | undefined | null) {
  const clean = value ? cleanText(value) : "";
  return clean || null;
}

function cleanText(value: string) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function safeDecodeURIComponent(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function stripDiacritics(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function hasWord(source: string, word: string) {
  return new RegExp(`\\b${escapeRegExp(stripDiacritics(word).toLowerCase())}\\b`, "i").test(
    source,
  );
}

function extractCommercialModel(name: string, brand: string) {
  const withoutBrand = name.replace(new RegExp(escapeRegExp(brand), "ig"), " ");
  const modelCode = extractModelCodes(name)[0];
  if (modelCode) return modelCode.toUpperCase();
  const normalized = normalizeProductName(withoutBrand).name;
  return normalized.split(" ").slice(0, 5).join(" ") || null;
}

function extractModelCodes(source: string) {
  const codes = new Set<string>();
  const patterns = [
    /\b(sm-[a-z]\d{3}[a-z0-9]*)\b/gi,
    /\b(a\d{4})\b/gi,
    /\b([a-z]{2,5}\d{2,5}[a-z0-9]{0,4})\b/gi,
    /\b(rtx\s*\d{4})\b/gi,
    /\b(\d{2}[a-z]{2}\d{2}[a-z0-9]{4})\b/gi,
  ];

  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      const code = match[1].replace(/\s+/g, "").toLowerCase();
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

function extractSku(name: string) {
  return name.match(/\b(?:SKU|COD|CODIGO|CODE)[:.\s-]*(\d{4,})\b/i)?.[1] ?? null;
}

function sortSpecValues(left: string, right: string) {
  return specValueNumber(left) - specValueNumber(right) || left.localeCompare(right);
}

function specValueNumber(value: string) {
  const match = value.match(/^(\d+)/);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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



function buildEvidenceText(value: string): string {
  return value
    .replace(/^https?:\/\/[^/]+/i, " ")
    .replace(/[?#].*$/g, " ")
    .replace(/[\/_\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
