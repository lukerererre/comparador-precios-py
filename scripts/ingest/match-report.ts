import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { cellshopAdapter } from "./adapters/cellshop";
import { megaElectronicosAdapter } from "./adapters/megaelectronicos";
import { nisseiAdapter } from "./adapters/nissei";
import { tupiAdapter } from "./adapters/tupi";
import { normalizeItemsWithDiagnostics } from "./normalize";
import type {
  CategorySlug,
  IngestAdapter,
  IngestOptions,
  NormalizedItem,
  ProductMatchIdentity,
  StoreSlug,
} from "./types";

type MatchClassification =
  | "exact_match"
  | "variant_color"
  | "variant_capacity"
  | "different_model"
  | "false_positive";

type MatchCandidate = {
  classification: MatchClassification;
  confidence: "high" | "medium" | "low";
  reason: string;
  sharedSignals: string[];
  differences: string[];
  left: MatchProductSummary;
  right: MatchProductSummary;
};

type MatchProductSummary = {
  store: StoreSlug;
  name: string;
  slug: string;
  brand: string;
  category: string;
  price: number | null;
  offerUrl: string | null;
  modelKey: string;
  colors: string[];
  storage: string[];
  ram: string[];
  connectivity: string[];
  sim: string[];
  accessorySpecs: string[];
};

type ComparableProduct = {
  store: StoreSlug;
  name: string;
  slug: string;
  brandName: string;
  brandSlug: string;
  categorySlug: CategorySlug;
  price: number | null;
  offerUrl: string | null;
  match: ProductMatchIdentity;
};

type MatchReport = {
  generatedAt: string;
  dryRun: true;
  stores: StoreSlug[];
  limit: number;
  totals: {
    productsRead: number;
    productsCompared: number;
    pairComparisons: number;
    candidates: number;
    exactMatch: number;
    variantColor: number;
    variantCapacity: number;
    differentModel: number;
    falsePositive: number;
  };
  storeTotals: Array<{
    store: StoreSlug;
    productsRead: number;
    normalizedProducts: number;
    offersRead: number;
    errors: string[];
    warnings: string[];
  }>;
  candidates: MatchCandidate[];
};

type MatchReportOptions = {
  stores: StoreSlug[];
  limit: number;
  maxCandidates: number;
};

const adapters: Record<StoreSlug, IngestAdapter> = {
  nissei: nisseiAdapter,
  cellshop: cellshopAdapter,
  tupi: tupiAdapter,
  megaelectronicos: megaElectronicosAdapter,
};

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const scraped = await Promise.all(
    options.stores.map(async (store) => {
      const adapter = adapters[store];
      const scrapeOptions: IngestOptions = {
        mode: "dry-run",
        confirm: false,
        store,
        limit: options.limit,
      };
      const result = await adapter.scrape(scrapeOptions);
      const normalized = normalizeItemsWithDiagnostics(
        result.rawItems,
        options.limit,
      );
      const fallbackProducts =
        normalized.items.length === 0
          ? await readStoreProductsCsv(store, options.limit)
          : [];

      return {
        store,
        items: uniqueBy(
          normalized.items.length > 0
            ? normalized.items.map(comparableFromItem)
            : fallbackProducts,
          (item) => item.match.exactKey,
        ),
        diagnostics:
          normalized.items.length > 0
            ? normalized.diagnostics
            : {
                productsRead: fallbackProducts.length,
                offersRead: fallbackProducts.filter((item) => item.offerUrl).length,
              },
        errors: result.errors,
        warnings:
          fallbackProducts.length > 0
            ? [
                ...result.warnings,
                `Se uso fallback local data/import/${store}/latest-products.csv porque el adapter no devolvio productos.`,
              ]
            : result.warnings,
      };
    }),
  );
  const report = buildCrossStoreReport({
    stores: options.stores,
    limit: options.limit,
    maxCandidates: options.maxCandidates,
    scraped,
  });

  await writeMatchReport(report);
  printMatchReport(report);
}

function buildCrossStoreReport({
  stores,
  limit,
  maxCandidates,
  scraped,
}: {
  stores: StoreSlug[];
  limit: number;
  maxCandidates: number;
  scraped: Array<{
    store: StoreSlug;
    items: ComparableProduct[];
    diagnostics: {
      productsRead: number;
      offersRead: number;
    };
    errors: string[];
    warnings: string[];
  }>;
}): MatchReport {
  const candidates: MatchCandidate[] = [];
  let pairComparisons = 0;

  for (let leftIndex = 0; leftIndex < scraped.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < scraped.length; rightIndex += 1) {
      const leftStore = scraped[leftIndex];
      const rightStore = scraped[rightIndex];

      for (const left of leftStore.items) {
        for (const right of rightStore.items) {
          pairComparisons += 1;
          const candidate = classifyCandidate(left, right);
          if (candidate) candidates.push(candidate);
        }
      }
    }
  }

  const rankedCandidates = candidates
    .sort((left, right) => candidateScore(right) - candidateScore(left))
    .slice(0, maxCandidates);
  const counts = countClassifications(candidates);

  return {
    generatedAt: new Date().toISOString(),
    dryRun: true,
    stores,
    limit,
    totals: {
      productsRead: scraped.reduce(
        (total, store) => total + store.diagnostics.productsRead,
        0,
      ),
      productsCompared: scraped.reduce(
        (total, store) => total + store.items.length,
        0,
      ),
      pairComparisons,
      candidates: candidates.length,
      exactMatch: counts.exact_match,
      variantColor: counts.variant_color,
      variantCapacity: counts.variant_capacity,
      differentModel: counts.different_model,
      falsePositive: counts.false_positive,
    },
    storeTotals: scraped.map((store) => ({
      store: store.store,
      productsRead: store.diagnostics.productsRead,
      normalizedProducts: store.items.length,
      offersRead: store.diagnostics.offersRead,
      errors: store.errors,
      warnings: store.warnings,
    })),
    candidates: rankedCandidates,
  };
}

function classifyCandidate(
  left: ComparableProduct,
  right: ComparableProduct,
): MatchCandidate | null {
  const sharedSignals = sharedSignalsFor(left, right);
  const differences = differencesFor(left, right);
  const comparableSignal = hasComparableSignal(left, right);

  if (!comparableSignal) return null;

  if (left.categorySlug !== right.categorySlug) {
    return candidate("false_positive", "low", {
      left,
      right,
      sharedSignals,
      differences,
      reason: `Categorias distintas (${left.categorySlug} vs ${right.categorySlug}). No se comparan productos solo por palabras genericas compartidas.`,
    });
  }

  if (left.brandSlug !== right.brandSlug) {
    return candidate("false_positive", "low", {
      left,
      right,
      sharedSignals,
      differences,
      reason: `Marcas distintas (${left.brandName} vs ${right.brandName}).`,
    });
  }

  if (left.match.exactKey === right.match.exactKey) {
    return candidate("exact_match", "high", {
      left,
      right,
      sharedSignals,
      differences,
      reason:
        "Coinciden marca, categoria, modelo, RAM, almacenamiento, conectividad, SIM, color y specs relevantes.",
    });
  }

  if (left.match.modelKey === right.match.modelKey) {
    if (hasCapacityDifference(left.match, right.match)) {
      return candidate("variant_capacity", "medium", {
        left,
        right,
        sharedSignals,
        differences,
        reason:
          "Mismo modelo base, pero cambia RAM, almacenamiento, conectividad, SIM o specs. No se debe unir automaticamente.",
      });
    }

    if (hasColorDifference(left.match.colors, right.match.colors)) {
      return candidate("variant_color", "medium", {
        left,
        right,
        sharedSignals,
        differences,
        reason:
          "Mismo modelo base, pero cambia el color o falta color en uno de los nombres. No se debe unir automaticamente.",
      });
    }
  }

  if (isSameFamilyDifferentModel(left, right)) {
    return candidate("different_model", "medium", {
      left,
      right,
      sharedSignals,
      differences,
      reason:
        "Comparten marca/categoria y parte de la familia, pero el modelo o version exacta cambia.",
    });
  }

  return candidate("false_positive", "low", {
    left,
    right,
    sharedSignals,
    differences,
    reason:
      "La similitud viene de terminos genericos o insuficientes; no son comparables con seguridad.",
  });
}

function candidate(
  classification: MatchClassification,
  confidence: MatchCandidate["confidence"],
  {
    left,
    right,
    sharedSignals,
    differences,
    reason,
  }: {
    left: ComparableProduct;
    right: ComparableProduct;
    sharedSignals: string[];
    differences: string[];
    reason: string;
  },
): MatchCandidate {
  return {
    classification,
    confidence,
    reason,
    sharedSignals,
    differences,
    left: summarizeProduct(left),
    right: summarizeProduct(right),
  };
}

function hasComparableSignal(
  left: ComparableProduct,
  right: ComparableProduct,
) {
  const sharedTokens = intersection(modelTokens(left), modelTokens(right));
  const hasStrongToken = sharedTokens.some(isStrongModelToken);

  if (left.match.exactKey === right.match.exactKey) return true;
  if (
    left.categorySlug === right.categorySlug &&
    left.brandSlug === right.brandSlug &&
    left.match.modelKey === right.match.modelKey
  ) {
    return true;
  }

  if (
    left.categorySlug !== right.categorySlug &&
    left.brandSlug === right.brandSlug &&
    sharedTokens.length >= 2 &&
    hasStrongToken
  ) {
    return true;
  }

  if (
    left.categorySlug === right.categorySlug &&
    left.brandSlug === right.brandSlug &&
    sharedTokens.length >= 2 &&
    hasStrongToken
  ) {
    return true;
  }

  return false;
}

function sharedSignalsFor(left: ComparableProduct, right: ComparableProduct) {
  const signals = new Set<string>();

  if (left.brandSlug === right.brandSlug) {
    signals.add(`brand:${left.brandName}`);
  }
  if (left.categorySlug === right.categorySlug) {
    signals.add(`category:${left.categorySlug}`);
  }
  if (left.match.modelKey === right.match.modelKey) {
    signals.add(`model:${left.match.modelKey}`);
  }

  for (const token of intersection(modelTokens(left), modelTokens(right))) {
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

  return Array.from(signals).slice(0, 20);
}

function comparableFromItem(item: NormalizedItem): ComparableProduct {
  return {
    store: item.offer.storeSlug,
    name: item.product.name,
    slug: item.product.slug,
    brandName: item.product.brandName,
    brandSlug: item.product.brandSlug,
    categorySlug: item.product.categorySlug,
    price: item.offer.price,
    offerUrl: item.offer.offerUrl,
    match: item.match,
  };
}

async function readStoreProductsCsv(store: StoreSlug, limit: number) {
  const filePath = path.join(
    process.cwd(),
    "data",
    "import",
    store,
    "latest-products.csv",
  );

  try {
    const csv = await readFile(filePath, "utf8");
    return parseProductsCsv(csv, store).slice(0, limit);
  } catch {
    return [];
  }
}

function parseProductsCsv(csv: string, store: StoreSlug): ComparableProduct[] {
  const [headers, ...rows] = parseCsv(csv);
  const index = new Map(headers.map((header, position) => [header, position]));

  return rows
    .map((row) => {
      const match = parseMatchIdentity({
        exactKey: cell(row, index, "match_exact_key"),
        variantKey: cell(row, index, "match_variant_key"),
        colors: splitList(cell(row, index, "colors")),
        ram: splitList(cell(row, index, "ram")),
        storage: splitList(cell(row, index, "storage")),
        connectivity: splitList(cell(row, index, "connectivity")),
        sim: splitList(cell(row, index, "sim")),
      });

      if (!match) return null;

      return {
        store,
        name: cell(row, index, "normalized_name"),
        slug: cell(row, index, "slug"),
        brandName: cell(row, index, "brand"),
        brandSlug: slugFromCsv(cell(row, index, "brand")),
        categorySlug: parseCategorySlug(cell(row, index, "category")),
        price: parseNullableNumber(cell(row, index, "price")),
        offerUrl: cell(row, index, "offer_url") || null,
        match,
      };
    })
    .filter((item): item is ComparableProduct => item !== null);
}

function parseMatchIdentity({
  exactKey,
  variantKey,
  colors,
  ram,
  storage,
  connectivity,
  sim,
}: {
  exactKey: string;
  variantKey: string;
  colors: string[];
  ram: string[];
  storage: string[];
  connectivity: string[];
  sim: string[];
}): ProductMatchIdentity | null {
  if (!exactKey || !variantKey) return null;

  const parts = exactKey.split("|");
  const modelKey = parts[2] ?? "";
  const accessorySpecs = splitKeyPart(parts.find((part) => part.startsWith("spec:")));

  return {
    exactKey,
    variantKey,
    exactSlug: slugFromCsv(exactKey),
    modelKey,
    colors,
    storage,
    ram,
    connectivity,
    sim,
    accessorySpecs,
  };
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

function splitList(value: string) {
  return value ? value.split("|").filter(Boolean) : [];
}

function splitKeyPart(value: string | undefined) {
  if (!value) return [];
  return value.replace(/^[^:]+:/, "").split("+").filter((part) => part && part !== "none");
}

function parseCategorySlug(value: string): CategorySlug {
  if (
    value === "celulares" ||
    value === "notebooks" ||
    value === "auriculares" ||
    value === "smartwatches" ||
    value === "consolas" ||
    value === "tablets" ||
    value === "accesorios"
  ) {
    return value;
  }

  return "accesorios";
}

function parseNullableNumber(value: string) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function slugFromCsv(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "");
}

function differencesFor(left: ComparableProduct, right: ComparableProduct) {
  const differences: string[] = [];

  pushDifference(
    differences,
    "category",
    [left.categorySlug],
    [right.categorySlug],
  );
  pushDifference(
    differences,
    "brand",
    [left.brandName],
    [right.brandName],
  );
  pushDifference(differences, "model", [left.match.modelKey], [right.match.modelKey]);
  pushDifference(differences, "color", left.match.colors, right.match.colors);
  pushDifference(differences, "storage", left.match.storage, right.match.storage);
  pushDifference(differences, "ram", left.match.ram, right.match.ram);
  pushDifference(
    differences,
    "connectivity",
    left.match.connectivity,
    right.match.connectivity,
  );
  pushDifference(differences, "sim", left.match.sim, right.match.sim);
  pushDifference(
    differences,
    "accessory_specs",
    left.match.accessorySpecs,
    right.match.accessorySpecs,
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

function isSameFamilyDifferentModel(left: ComparableProduct, right: ComparableProduct) {
  if (left.categorySlug !== right.categorySlug) return false;
  if (left.brandSlug !== right.brandSlug) return false;

  const leftTokens = modelTokens(left);
  const rightTokens = modelTokens(right);
  const shared = intersection(leftTokens, rightTokens);

  return shared.length >= 2 && shared.some(isStrongModelToken);
}

function summarizeProduct(item: ComparableProduct): MatchProductSummary {
  return {
    store: item.store,
    name: item.name,
    slug: item.slug,
    brand: item.brandName,
    category: item.categorySlug,
    price: item.price,
    offerUrl: item.offerUrl,
    modelKey: item.match.modelKey,
    colors: item.match.colors,
    storage: item.match.storage,
    ram: item.match.ram,
    connectivity: item.match.connectivity,
    sim: item.match.sim,
    accessorySpecs: item.match.accessorySpecs,
  };
}

async function writeMatchReport(report: MatchReport) {
  const dir = path.join(process.cwd(), "data", "import");
  await mkdir(dir, { recursive: true });
  await Promise.all([
    writeFile(
      path.join(dir, "match-report.json"),
      `${JSON.stringify(report, null, 2)}\n`,
    ),
    writeFile(path.join(dir, "match-report.csv"), matchReportCsv(report)),
  ]);
}

function printMatchReport(report: MatchReport) {
  console.log("Reporte de matching entre tiendas (dry-run)");
  console.log(`- tiendas: ${report.stores.join(", ")}`);
  console.log(`- limite por tienda: ${report.limit}`);
  console.log(`- productos leidos: ${report.totals.productsRead}`);
  console.log(`- productos comparados: ${report.totals.productsCompared}`);
  console.log(`- pares evaluados: ${report.totals.pairComparisons}`);
  console.log(`- candidatos reportados: ${report.totals.candidates}`);
  console.log(`- exact_match: ${report.totals.exactMatch}`);
  console.log(`- variant_color: ${report.totals.variantColor}`);
  console.log(`- variant_capacity: ${report.totals.variantCapacity}`);
  console.log(`- different_model: ${report.totals.differentModel}`);
  console.log(`- false_positive: ${report.totals.falsePositive}`);
  console.log("- JSON: data/import/match-report.json");
  console.log("- CSV: data/import/match-report.csv");
}

function matchReportCsv(report: MatchReport) {
  return toCsv(
    [
      "classification",
      "confidence",
      "reason",
      "shared_signals",
      "differences",
      "left_store",
      "left_name",
      "left_brand",
      "left_category",
      "left_price",
      "left_model",
      "left_color",
      "left_storage",
      "left_ram",
      "left_url",
      "right_store",
      "right_name",
      "right_brand",
      "right_category",
      "right_price",
      "right_model",
      "right_color",
      "right_storage",
      "right_ram",
      "right_url",
    ],
    report.candidates.map((candidate) => [
      candidate.classification,
      candidate.confidence,
      candidate.reason,
      candidate.sharedSignals.join("|"),
      candidate.differences.join("|"),
      candidate.left.store,
      candidate.left.name,
      candidate.left.brand,
      candidate.left.category,
      String(candidate.left.price ?? ""),
      candidate.left.modelKey,
      candidate.left.colors.join("|"),
      candidate.left.storage.join("|"),
      candidate.left.ram.join("|"),
      candidate.left.offerUrl ?? "",
      candidate.right.store,
      candidate.right.name,
      candidate.right.brand,
      candidate.right.category,
      String(candidate.right.price ?? ""),
      candidate.right.modelKey,
      candidate.right.colors.join("|"),
      candidate.right.storage.join("|"),
      candidate.right.ram.join("|"),
      candidate.right.offerUrl ?? "",
    ]),
  );
}

function parseArgs(args: string[]): MatchReportOptions {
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
    maxCandidates: parseMaxCandidates(optionMap.get("max-candidates")),
  };
}

function parseStores(value: string | boolean | undefined): StoreSlug[] {
  const rawStores = typeof value === "string" ? value.split(",") : ["cellshop", "tupi"];
  const stores = rawStores.map((store) => store.trim()).filter(Boolean);

  if (stores.length < 2) {
    throw new Error("--stores debe incluir al menos dos tiendas separadas por coma.");
  }

  return stores.map((store) => {
    if (
      store === "cellshop" ||
      store === "tupi" ||
      store === "nissei" ||
      store === "megaelectronicos"
    ) {
      return store;
    }

    throw new Error(`Tienda no soportada para match-report: ${store}`);
  });
}

function parseLimit(value: string | boolean | undefined) {
  if (typeof value !== "string") return 500;

  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
    throw new Error("--limit debe ser un entero entre 1 y 1000.");
  }

  return limit;
}

function parseMaxCandidates(value: string | boolean | undefined) {
  if (typeof value !== "string") return 1000;

  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) {
    throw new Error("--max-candidates debe ser un entero entre 1 y 5000.");
  }

  return limit;
}

function candidateScore(candidate: MatchCandidate) {
  const classificationScore: Record<MatchClassification, number> = {
    exact_match: 500,
    variant_color: 400,
    variant_capacity: 350,
    different_model: 250,
    false_positive: 100,
  };

  return classificationScore[candidate.classification] + candidate.sharedSignals.length;
}

function countClassifications(candidates: MatchCandidate[]) {
  const counts: Record<MatchClassification, number> = {
    exact_match: 0,
    variant_color: 0,
    variant_capacity: 0,
    different_model: 0,
    false_positive: 0,
  };

  for (const candidate of candidates) counts[candidate.classification] += 1;
  return counts;
}

function modelTokens(item: ComparableProduct) {
  return item.match.modelKey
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
  "la",
  "el",
  "los",
  "las",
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
  "galaxy",
  "redmi",
  "poco",
  "playstation",
  "ps5",
  "ps4",
  "xbox",
  "nintendo",
  "switch",
  "dualsense",
  "portal",
  "buds",
  "ideapad",
  "vivobook",
  "thinkpad",
]);

function isStrongModelToken(token: string) {
  return /\d/.test(token) || strongModelTokens.has(token);
}

function intersection(left: string[], right: string[]) {
  const rightSet = new Set(right);
  return Array.from(new Set(left.filter((value) => rightSet.has(value))));
}

function sameSet(left: string[], right: string[]) {
  if (left.length !== right.length) return false;
  const normalizedLeft = [...left].sort().join("|");
  const normalizedRight = [...right].sort().join("|");
  return normalizedLeft === normalizedRight;
}

function uniqueBy<T>(items: T[], getKey: (item: T) => string) {
  const map = new Map<string, T>();

  for (const item of items) {
    const key = getKey(item);
    if (!map.has(key)) map.set(key, item);
  }

  return Array.from(map.values());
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
      error instanceof Error ? { name: error.name, message: error.message } : error,
      null,
      2,
    ),
  );
  process.exitCode = 1;
});
