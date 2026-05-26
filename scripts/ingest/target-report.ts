import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import * as cheerio from "cheerio";

import { absoluteUrl, delay } from "./http";
import {
  buildProductMatchIdentity,
  detectBrand,
  detectCurrency,
  normalizeProductName,
  normalizeRawItem,
  parsePrice,
  slugify,
} from "./normalize";
import type {
  CategorySlug,
  Currency,
  NormalizedItem,
  ProductMatchIdentity,
  RawScrapedItem,
  StoreSlug,
} from "./types";

type TargetStoreSlug = Extract<
  StoreSlug,
  "cellshop" | "tupi" | "megaelectronicos"
>;

type MatchClassification =
  | "exact_match"
  | "variant_color"
  | "variant_capacity"
  | "different_model"
  | "false_positive";

type TargetDefinition = {
  name: string;
  categoryHint: CategorySlug;
  queries: string[];
};

type TargetReportOptions = {
  stores: TargetStoreSlug[];
  limit: number;
};

type ComparableProduct = {
  store: TargetStoreSlug | "target";
  name: string;
  slug: string;
  brandName: string;
  brandSlug: string;
  categorySlug: CategorySlug;
  price: number | null;
  currency: Currency;
  offerUrl: string | null;
  match: ProductMatchIdentity;
};

type TargetProduct = ComparableProduct & {
  targetName: string;
  queries: string[];
};

type SearchResult = {
  rawItems: RawScrapedItem[];
  sourceUrl: string;
  errors: string[];
  warnings: string[];
};

type TargetReportRow = {
  target: string;
  query: string;
  targetNormalizedName: string;
  store: TargetStoreSlug;
  productFound: string;
  productNormalizedName: string;
  price: number | null;
  currency: Currency;
  url: string | null;
  classification: MatchClassification;
  reason: string;
  sharedSignals: string[];
  differences: string[];
  sourceUrl: string;
};

type TargetReport = {
  generatedAt: string;
  dryRun: true;
  stores: TargetStoreSlug[];
  limit: number;
  targets: Array<{
    name: string;
    queries: string[];
  }>;
  totals: {
    targetsEvaluated: number;
    queriesConfigured: number;
    searchesRun: number;
    productsFound: number;
    exactMatches: number;
    variantsFound: number;
    variantColor: number;
    variantCapacity: number;
    differentModel: number;
    falsePositive: number;
    targetsWithExactMatchesFromMultipleStores: number;
    storesWithResults: TargetStoreSlug[];
    errors: number;
    warnings: number;
  };
  storeTotals: Array<{
    store: TargetStoreSlug;
    searchesRun: number;
    productsFound: number;
    exactMatches: number;
    variantsFound: number;
    errors: string[];
    warnings: string[];
  }>;
  results: TargetReportRow[];
};

const targets: TargetDefinition[] = [
  {
    name: "iPhone 15 128GB Negro",
    categoryHint: "celulares",
    queries: [
      "iPhone 15 128GB Negro",
      "iPhone 15 128GB Black",
      "Apple iPhone 15 128GB Negro",
      "Apple iPhone 15 128GB Black",
    ],
  },
  {
    name: "iPhone 15 128GB Azul",
    categoryHint: "celulares",
    queries: [
      "iPhone 15 128GB Azul",
      "iPhone 15 128GB Blue",
      "Apple iPhone 15 128GB Azul",
      "Apple iPhone 15 128GB Blue",
    ],
  },
  {
    name: "iPhone 16 128GB Negro",
    categoryHint: "celulares",
    queries: [
      "iPhone 16 128GB Negro",
      "iPhone 16 128GB Black",
      "Apple iPhone 16 128GB Negro",
      "Apple iPhone 16 128GB Black",
      "iPhone 16 8GB/128GB eSIM Negro",
    ],
  },
  {
    name: "iPhone 16 128GB Blanco",
    categoryHint: "celulares",
    queries: [
      "iPhone 16 128GB Blanco",
      "iPhone 16 128GB White",
      "Apple iPhone 16 128GB Blanco",
      "Apple iPhone 16 128GB White",
      "iPhone 16 8GB/128GB eSIM White",
    ],
  },
  {
    name: "iPhone 16 128GB Azul",
    categoryHint: "celulares",
    queries: [
      "iPhone 16 128GB Azul",
      "iPhone 16 128GB Blue",
      "iPhone 16 128GB Ultramarine",
      "Apple iPhone 16 128GB Azul",
      "Apple iPhone 16 128GB Ultramarine",
    ],
  },
  {
    name: "iPhone 17 Pro 256GB",
    categoryHint: "celulares",
    queries: [
      "iPhone 17 Pro 256GB",
      "Apple iPhone 17 Pro 256GB",
      "iPhone 17 Pro 256GB Silver",
      "iPhone 17 Pro 256GB Plata",
      "iPhone 17 Pro 256GB Cosmic Orange",
      "iPhone 17 Pro 256GB Naranja",
    ],
  },
  {
    name: "iPhone 17 Pro Max 256GB",
    categoryHint: "celulares",
    queries: [
      "iPhone 17 Pro Max 256GB",
      "Apple iPhone 17 Pro Max 256GB",
      "iPhone 17 Pro Max 256GB Silver",
      "iPhone 17 Pro Max 256GB Plata",
      "iPhone 17 Pro Max 256GB Cosmic Orange",
      "iPhone 17 Pro Max 256GB Naranja",
    ],
  },
  {
    name: "Samsung Galaxy A56 5G 8GB/256GB",
    categoryHint: "celulares",
    queries: [
      "Samsung Galaxy A56 5G 256GB",
      "Samsung Galaxy A56 5G 8GB 256GB",
      "Samsung Galaxy A56 5G 8GB/256GB",
      "Galaxy A56 5G 256GB Black",
      "Galaxy A56 5G 256GB Negro",
      "Galaxy A56 5G 256GB Azul",
    ],
  },
  {
    name: "Samsung Galaxy A17 8GB/256GB",
    categoryHint: "celulares",
    queries: [
      "Samsung Galaxy A17 8GB 256GB",
      "Samsung Galaxy A17 8GB/256GB",
      "Samsung Galaxy A17 LTE 8GB/256GB",
      "Samsung Galaxy A17 8GB 256GB Negro",
      "Samsung Galaxy A17 8GB 256GB Black",
    ],
  },
  {
    name: "Samsung Galaxy A16 4GB/128GB",
    categoryHint: "celulares",
    queries: [
      "Samsung Galaxy A16 4GB 128GB",
      "Samsung Galaxy A16 4GB/128GB",
      "Samsung Galaxy A16 4/128GB",
      "Samsung Galaxy A16 4GB 128GB Negro",
      "Samsung Galaxy A16 4GB 128GB Black",
    ],
  },
  {
    name: "Samsung Galaxy S25 Ultra 256GB",
    categoryHint: "celulares",
    queries: [
      "Samsung Galaxy S25 Ultra 256GB",
      "Galaxy S25 Ultra 256GB",
      "Samsung S25 Ultra 256GB Titanium Gray",
      "Samsung Galaxy S25 Ultra 256GB Gris",
      "Samsung Galaxy S25 Ultra 256GB Graphite",
      "Samsung Galaxy S25 Ultra 256GB Titanium",
    ],
  },
  {
    name: "PlayStation 5 Slim Digital",
    categoryHint: "consolas",
    queries: [
      "PlayStation 5 Slim Digital",
      "PS5 Slim Digital",
      "PlayStation 5 Slim Digital Edition",
      "Consola PS5 Slim Digital",
    ],
  },
  {
    name: "PlayStation 5 Slim con lector",
    categoryHint: "consolas",
    queries: [
      "PlayStation 5 Slim con lector",
      "PS5 Slim con lector",
      "PlayStation 5 Slim con lectora",
      "PS5 Slim Disc",
      "PlayStation 5 Slim Standard",
    ],
  },
  {
    name: "JBL Tune 520BT",
    categoryHint: "auriculares",
    queries: [
      "JBL Tune 520BT",
      "JBL 520BT",
      "Tune 520 BT",
      "Auricular JBL Tune 520BT",
    ],
  },
  {
    name: "JBL Tune 720BT",
    categoryHint: "auriculares",
    queries: [
      "JBL Tune 720BT",
      "JBL 720BT",
      "Tune 720 BT",
      "Auricular JBL Tune 720BT",
    ],
  },
  {
    name: "Redmi Buds 6 Play Negro",
    categoryHint: "auriculares",
    queries: [
      "Redmi Buds 6 Play Negro",
      "Redmi Buds 6 Play Black",
      "Xiaomi Redmi Buds 6 Play Negro",
      "Xiaomi Redmi Buds 6 Play Black",
    ],
  },
  {
    name: "Xiaomi Smart Band 9",
    categoryHint: "smartwatches",
    queries: [
      "Xiaomi Smart Band 9",
      "Mi Band 9",
      "Xiaomi Band 9",
      "Smart Band 9 Xiaomi",
    ],
  },
  {
    name: "Xiaomi Smart Band 10",
    categoryHint: "smartwatches",
    queries: [
      "Xiaomi Smart Band 10",
      "Mi Band 10",
      "Xiaomi Band 10",
      "Smart Band 10 Xiaomi",
    ],
  },
  {
    name: "Xiaomi Redmi Power Bank 20000mAh",
    categoryHint: "accesorios",
    queries: [
      "Xiaomi Redmi Power Bank 20000mAh",
      "Xiaomi Redmi Power Bank 20000 mAh",
      "Xiaomi Power Bank 20000mAh",
      "Power Bank Xiaomi 20000mAh",
    ],
  },
  {
    name: "iPad 10ma generacion 64GB",
    categoryHint: "tablets",
    queries: [
      "iPad 10ma generacion 64GB",
      "iPad 10 generacion 64GB",
      "iPad 10th generation 64GB",
      "Apple iPad 10 64GB",
      "iPad 10.9 64GB",
    ],
  },
  {
    name: "Notebook Lenovo IdeaPad Slim 3 15",
    categoryHint: "notebooks",
    queries: [
      "Notebook Lenovo IdeaPad Slim 3 15",
      "Lenovo IdeaPad Slim 3 15",
      "Lenovo Ideapad Slim 3 15",
      "IdeaPad Slim 3 15 Lenovo",
    ],
  },
  {
    name: "Notebook Asus Vivobook 15",
    categoryHint: "notebooks",
    queries: [
      "Notebook Asus Vivobook 15",
      "ASUS VivoBook 15",
      "Vivobook 15 Asus",
      "Notebook ASUS 15 Vivobook",
    ],
  },
];

const storeConfig = {
  cellshop: {
    websiteUrl: "https://cellshop.com.py/",
  },
  tupi: {
    websiteUrl: "https://www.tupi.com.py/",
  },
  megaelectronicos: {
    websiteUrl: "https://www.megaelectronicos.com.py/",
  },
} satisfies Record<TargetStoreSlug, { websiteUrl: string }>;

const MAX_QUERIES_PER_TARGET = 3;
const TARGET_REQUEST_TIMEOUT_MS = 6_000;

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const targetProducts = targets.map(buildTargetProduct);
  const totalSearches = targetProducts.reduce(
    (total, target) => total + target.queries.length * options.stores.length,
    0,
  );
  let searchCount = 0;
  const rows: TargetReportRow[] = [];
  const storeDiagnostics = new Map<
    TargetStoreSlug,
    {
      searchesRun: number;
      productsFound: number;
      errors: string[];
      warnings: string[];
    }
  >(
    options.stores.map((store) => [
      store,
      { searchesRun: 0, productsFound: 0, errors: [], warnings: [] },
    ]),
  );

  for (const target of targetProducts) {
    for (const query of target.queries) {
      for (const store of options.stores) {
        const diagnostics = storeDiagnostics.get(store);
        if (!diagnostics) continue;
        searchCount += 1;
        console.log(
          `[${searchCount}/${totalSearches}] ${store} | ${target.targetName} | ${query}`,
        );

        const search = await searchStore(store, target, query, options.limit);
        diagnostics.searchesRun += 1;
        diagnostics.errors.push(
          ...search.errors.map((error) => `${target.targetName} / ${query}: ${error}`),
        );
        diagnostics.warnings.push(
          ...search.warnings.map(
            (warning) => `${target.targetName} / ${query}: ${warning}`,
          ),
        );

        const normalized = uniqueBy(
          search.rawItems
            .map((item) => normalizeRawItem(item))
            .filter((item): item is NormalizedItem => item !== null),
          (item) => `${item.match.exactKey}:${item.offer.offerUrl ?? ""}`,
        ).slice(0, options.limit);

        diagnostics.productsFound += normalized.length;

        for (const item of normalized) {
          const found = comparableFromItem(item);
          const classification = classifyTargetCandidate(target, found);

          rows.push({
            target: target.targetName,
            query,
            targetNormalizedName: target.name,
            store,
            productFound: item.originalName,
            productNormalizedName: item.product.name,
            price: item.offer.price,
            currency: item.offer.currency,
            url: item.offer.offerUrl,
            classification: classification.classification,
            reason: classification.reason,
            sharedSignals: classification.sharedSignals,
            differences: classification.differences,
            sourceUrl: search.sourceUrl,
          });
        }

        await delay(350);
      }
    }
  }

  const report = buildTargetReport({
    stores: options.stores,
    limit: options.limit,
    targetProducts,
    rows,
    diagnostics: storeDiagnostics,
  });

  await writeTargetReport(report);
  printTargetReport(report);
}

function buildTargetReport({
  stores,
  limit,
  targetProducts,
  rows,
  diagnostics,
}: {
  stores: TargetStoreSlug[];
  limit: number;
  targetProducts: TargetProduct[];
  rows: TargetReportRow[];
  diagnostics: Map<
    TargetStoreSlug,
    {
      searchesRun: number;
      productsFound: number;
      errors: string[];
      warnings: string[];
    }
  >;
}): TargetReport {
  const counts = countClassifications(rows);
  const exactStoresByTarget = new Map<string, Set<TargetStoreSlug>>();
  for (const row of rows) {
    if (row.classification !== "exact_match") continue;
    const storesForTarget = exactStoresByTarget.get(row.target) ?? new Set<TargetStoreSlug>();
    storesForTarget.add(row.store);
    exactStoresByTarget.set(row.target, storesForTarget);
  }
  const storeTotals = stores.map((store) => {
    const storeRows = rows.filter((row) => row.store === store);
    const storeCounts = countClassifications(storeRows);
    const storeDiagnostics = diagnostics.get(store) ?? {
      searchesRun: 0,
      productsFound: 0,
      errors: [],
      warnings: [],
    };

    return {
      store,
      searchesRun: storeDiagnostics.searchesRun,
      productsFound: storeDiagnostics.productsFound,
      exactMatches: storeCounts.exact_match,
      variantsFound: storeCounts.variant_color + storeCounts.variant_capacity,
      errors: storeDiagnostics.errors,
      warnings: storeDiagnostics.warnings,
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    dryRun: true,
    stores,
    limit,
    targets: targetProducts.map((target) => ({
      name: target.targetName,
      queries: target.queries,
    })),
    totals: {
      targetsEvaluated: targetProducts.length,
      queriesConfigured: targetProducts.reduce(
        (total, target) => total + target.queries.length,
        0,
      ),
      searchesRun: storeTotals.reduce((total, store) => total + store.searchesRun, 0),
      productsFound: rows.length,
      exactMatches: counts.exact_match,
      variantsFound: counts.variant_color + counts.variant_capacity,
      variantColor: counts.variant_color,
      variantCapacity: counts.variant_capacity,
      differentModel: counts.different_model,
      falsePositive: counts.false_positive,
      targetsWithExactMatchesFromMultipleStores: Array.from(
        exactStoresByTarget.values(),
      ).filter((storesForTarget) => storesForTarget.size > 1).length,
      storesWithResults: storeTotals
        .filter((store) => store.productsFound > 0)
        .map((store) => store.store),
      errors: storeTotals.reduce((total, store) => total + store.errors.length, 0),
      warnings: storeTotals.reduce(
        (total, store) => total + store.warnings.length,
        0,
      ),
    },
    storeTotals,
    results: rows.sort((left, right) => rowScore(right) - rowScore(left)),
  };
}

async function searchStore(
  store: TargetStoreSlug,
  target: TargetProduct,
  query: string,
  limit: number,
): Promise<SearchResult> {
  try {
    if (store === "cellshop") return await searchCellshop(target, query, limit);
    if (store === "tupi") return await searchTupi(target, query, limit);
    return await searchMegaElectronicos(target, query, limit);
  } catch (error) {
    return {
      rawItems: [],
      sourceUrl: searchUrlFor(store, query, limit),
      errors: [error instanceof Error ? error.message : String(error)],
      warnings: [],
    };
  }
}

async function searchCellshop(
  target: TargetProduct,
  query: string,
  limit: number,
): Promise<SearchResult> {
  const sourceUrl = searchUrlFor("cellshop", query, limit);
  const html = await fetchTargetHtml(sourceUrl);
  const $ = cheerio.load(html);
  const items: RawScrapedItem[] = [];

  $("ol.product-items > li.product-item")
    .slice(0, limit)
    .each((_, card) => {
      const element = $(card);
      const link = element.find("a.product-item-link").first();
      const name = cleanText(link.text());
      const offerUrl = absoluteUrl(storeConfig.cellshop.websiteUrl, link.attr("href"));
      const imageUrl = absoluteUrl(
        storeConfig.cellshop.websiteUrl,
        element.find("img.product-image-photo").first().attr("src"),
      );
      const priceText =
        element.find("[data-price-amount]").first().attr("data-price-amount") ??
        element.find(".price").first().text();
      const price = parsePrice(priceText);
      const externalId =
        element.find("form[data-product-sku]").first().attr("data-product-sku") ??
        offerUrl?.match(/\/(\d+)-/)?.[1];

      if (!name) return;

      items.push({
        storeSlug: "cellshop",
        sourceUrl,
        externalId,
        name,
        imageUrl,
        price: price ?? undefined,
        currency: detectCurrency(priceText),
        offerUrl,
        availability: price ? "in_stock" : "unknown",
        categoryHint: target.categorySlug,
      });
    });

  return buildSearchResult(sourceUrl, items);
}

async function searchTupi(
  target: TargetProduct,
  query: string,
  limit: number,
): Promise<SearchResult> {
  const sourceUrl = searchUrlFor("tupi", query, limit);
  const html = await fetchTargetHtml(sourceUrl);
  const $ = cheerio.load(html);
  const items: RawScrapedItem[] = [];

  $(".product_unit")
    .slice(0, limit)
    .each((_, card) => {
      const element = $(card);
      const link = element
        .find('.loop-product-categories a[href*="/producto/"]')
        .first();
      const name = cleanText(link.text());
      const offerUrl = absoluteUrl(storeConfig.tupi.websiteUrl, link.attr("href"));
      const image = element.find(".thumbnail img").first();
      const imageUrl = absoluteUrl(
        storeConfig.tupi.websiteUrl,
        image.attr("src") ?? image.attr("data-echo"),
      );
      const priceText = element.find(".price-add-to-cart").first().text();
      const price = parsePrice(priceText);
      const text = element.text();
      const externalId =
        element.attr("data-articulo") ??
        element.find(".product_code").first().text().match(/\d+/)?.[0] ??
        offerUrl?.match(/\/producto\/([^/]+)/)?.[1];

      if (!name) return;

      items.push({
        storeSlug: "tupi",
        sourceUrl,
        externalId,
        name,
        imageUrl,
        price: price ?? undefined,
        currency: detectCurrency(priceText),
        offerUrl,
        availability: /en stock/i.test(text) ? "in_stock" : "unknown",
        categoryHint: target.categorySlug,
      });
    });

  return buildSearchResult(sourceUrl, items);
}

async function searchMegaElectronicos(
  target: TargetProduct,
  query: string,
  limit: number,
): Promise<SearchResult> {
  const sourceUrl = searchUrlFor("megaelectronicos", query, limit);
  const html = await fetchTargetHtml(sourceUrl);
  const $ = cheerio.load(html);
  const items: RawScrapedItem[] = [];

  $(".slider-product-card, .producto")
    .slice(0, limit)
    .each((_, card) => {
      const element = $(card);
      const link = element
        .find('a[href*="/producto/"]')
        .filter((_, anchor) => /\/producto\/\d+\//.test($(anchor).attr("href") ?? ""))
        .first();
      const offerUrl = absoluteUrl(
        storeConfig.megaelectronicos.websiteUrl,
        link.attr("href"),
      );
      const name = cleanText(element.find("h4").first().text());
      const imageUrl =
        absoluteUrl(
          storeConfig.megaelectronicos.websiteUrl,
          element.find("img.slider-product-image").first().attr("src"),
        ) ??
        absoluteUrl(
          storeConfig.megaelectronicos.websiteUrl,
          element
            .find("img")
            .filter(
              (_, image) =>
                !/promotional-image/.test($(image).attr("class") ?? ""),
            )
            .first()
            .attr("src"),
        );
      const priceText =
        element.find(".principal-py").first().text() ||
        element.find(".price-container").first().text();
      const price = parsePrice(priceText);
      const text = element.text();
      const externalId = offerUrl?.match(/\/producto\/(\d+)/)?.[1];

      if (!name || !offerUrl) return;

      items.push({
        storeSlug: "megaelectronicos",
        sourceUrl,
        externalId,
        name,
        imageUrl,
        price: price ?? undefined,
        currency: detectCurrency(priceText),
        offerUrl,
        availability: /fuera de stock/i.test(text)
          ? "out_of_stock"
          : /en stock/i.test(text)
            ? "in_stock"
            : "unknown",
        categoryHint: target.categorySlug,
      });
    });

  return buildSearchResult(sourceUrl, items);
}

function buildSearchResult(
  sourceUrl: string,
  rawItems: RawScrapedItem[],
): SearchResult {
  return {
    rawItems,
    sourceUrl,
    errors: [],
    warnings:
      rawItems.length === 0
        ? ["No se detectaron productos para esta busqueda."]
        : [],
  };
}

async function fetchTargetHtml(url: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TARGET_REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        accept: "text/html,application/xhtml+xml",
        "accept-language": "es-PY,es;q=0.9",
        "user-agent":
          "PreciosParaguayBot/0.1 targeted-dry-run (+https://preciosparaguay.local)",
      },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} al leer ${url}`);
    }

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

function searchUrlFor(store: TargetStoreSlug, query: string, limit: number) {
  const encoded = encodeURIComponent(query);

  if (store === "cellshop") {
    return `${storeConfig.cellshop.websiteUrl}catalogsearch/result/?q=${encoded}`;
  }

  if (store === "tupi") {
    return `${storeConfig.tupi.websiteUrl}buscar_paginacion.php?page=1&query=${encoded}&tamano=${limit}`;
  }

  return `${storeConfig.megaelectronicos.websiteUrl}producto/buscar/?search=${encoded}`;
}

function buildTargetProduct(target: TargetDefinition): TargetProduct {
  const normalized = normalizeProductName(target.name);
  const name = normalized.name || target.name;
  const brandName = detectTargetBrand(name);
  const match = buildProductMatchIdentity({
    name,
    brandName,
    categorySlug: target.categoryHint,
  });

  return {
    targetName: target.name,
    queries: uniqueStrings([target.name, ...target.queries]).slice(
      0,
      MAX_QUERIES_PER_TARGET,
    ),
    store: "target",
    name,
    slug: match.exactSlug,
    brandName,
    brandSlug: slugify(brandName),
    categorySlug: target.categoryHint,
    price: null,
    currency: "PYG",
    offerUrl: null,
    match,
  };
}

function detectTargetBrand(name: string) {
  const normalized = ` ${stripDiacritics(name).toLowerCase()} `;
  if (/\b(redmi|poco)\b/.test(normalized)) return "Xiaomi";
  if (/\bplaystation\b|\bps5\b|\bps4\b/.test(normalized)) return "Sony";
  return detectBrand(name);
}

function comparableFromItem(item: NormalizedItem): ComparableProduct {
  return {
    store: item.offer.storeSlug as TargetStoreSlug,
    name: item.product.name,
    slug: item.product.slug,
    brandName: item.product.brandName,
    brandSlug: item.product.brandSlug,
    categorySlug: item.product.categorySlug,
    price: item.offer.price,
    currency: item.offer.currency,
    offerUrl: item.offer.offerUrl,
    match: item.match,
  };
}

function classifyTargetCandidate(
  target: TargetProduct,
  found: ComparableProduct,
): {
  classification: MatchClassification;
  reason: string;
  sharedSignals: string[];
  differences: string[];
} {
  const sharedSignals = sharedSignalsFor(target, found);
  const differences = differencesFor(target, found);

  if (!hasComparableSignal(target, found)) {
    return {
      classification: "false_positive",
      reason:
        "No comparte senales fuertes suficientes con el producto objetivo.",
      sharedSignals,
      differences,
    };
  }

  if (target.categorySlug !== found.categorySlug) {
    return {
      classification: "false_positive",
      reason: `Categoria distinta (${target.categorySlug} vs ${found.categorySlug}). No se compara solo por palabras genericas.`,
      sharedSignals,
      differences,
    };
  }

  if (target.brandSlug !== found.brandSlug) {
    return {
      classification: "false_positive",
      reason: `Marca distinta (${target.brandName} vs ${found.brandName}).`,
      sharedSignals,
      differences,
    };
  }

  if (target.match.exactKey === found.match.exactKey) {
    return {
      classification: "exact_match",
      reason:
        "Coinciden marca, categoria, modelo, RAM, almacenamiento, conectividad, SIM, color y specs relevantes.",
      sharedSignals,
      differences,
    };
  }

  if (target.match.modelKey === found.match.modelKey) {
    if (hasCapacityDifference(target.match, found.match)) {
      return {
        classification: "variant_capacity",
        reason:
          "Mismo modelo base, pero cambia o falta RAM, almacenamiento, conectividad, SIM o specs. No se debe unir automaticamente.",
        sharedSignals,
        differences,
      };
    }

    if (hasColorDifference(target.match.colors, found.match.colors)) {
      return {
        classification: "variant_color",
        reason:
          "Mismo modelo base, pero cambia el color o falta color en uno de los nombres. No se debe unir automaticamente.",
        sharedSignals,
        differences,
      };
    }
  }

  if (isSameFamilyDifferentModel(target, found)) {
    return {
      classification: "different_model",
      reason:
        "Comparten marca/categoria y familia, pero el modelo, version o codigo exacto no coincide.",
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

function hasComparableSignal(left: ComparableProduct, right: ComparableProduct) {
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
    left.categorySlug === right.categorySlug &&
    left.brandSlug === right.brandSlug &&
    hasStrongToken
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

  return false;
}

function sharedSignalsFor(left: ComparableProduct, right: ComparableProduct) {
  const signals = new Set<string>();

  if (left.brandSlug === right.brandSlug) signals.add(`brand:${left.brandName}`);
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

function differencesFor(left: ComparableProduct, right: ComparableProduct) {
  const differences: string[] = [];

  pushDifference(differences, "category", [left.categorySlug], [right.categorySlug]);
  pushDifference(differences, "brand", [left.brandName], [right.brandName]);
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

function isSameFamilyDifferentModel(
  left: ComparableProduct,
  right: ComparableProduct,
) {
  if (left.categorySlug !== right.categorySlug) return false;
  if (left.brandSlug !== right.brandSlug) return false;

  const shared = intersection(modelTokens(left), modelTokens(right));
  return shared.some(isStrongModelToken);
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
  "dualsense",
  "portal",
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

function countClassifications(rows: TargetReportRow[]) {
  const counts: Record<MatchClassification, number> = {
    exact_match: 0,
    variant_color: 0,
    variant_capacity: 0,
    different_model: 0,
    false_positive: 0,
  };

  for (const row of rows) counts[row.classification] += 1;
  return counts;
}

function rowScore(row: TargetReportRow) {
  const scores: Record<MatchClassification, number> = {
    exact_match: 500,
    variant_color: 400,
    variant_capacity: 350,
    different_model: 250,
    false_positive: 100,
  };

  return scores[row.classification] + row.sharedSignals.length;
}

async function writeTargetReport(report: TargetReport) {
  const dir = path.join(process.cwd(), "data", "import");
  await mkdir(dir, { recursive: true });
  await Promise.all([
    writeFile(
      path.join(dir, "target-report.json"),
      `${JSON.stringify(report, null, 2)}\n`,
    ),
    writeFile(path.join(dir, "target-report.csv"), targetReportCsv(report)),
  ]);
}

function targetReportCsv(report: TargetReport) {
  return toCsv(
    [
      "target",
      "query",
      "target_normalized_name",
      "store",
      "product_found",
      "product_normalized_name",
      "price",
      "currency",
      "url",
      "classification",
      "reason",
      "shared_signals",
      "differences",
      "source_url",
    ],
    report.results.map((row) => [
      row.target,
      row.query,
      row.targetNormalizedName,
      row.store,
      row.productFound,
      row.productNormalizedName,
      String(row.price ?? ""),
      row.currency,
      row.url ?? "",
      row.classification,
      row.reason,
      row.sharedSignals.join("|"),
      row.differences.join("|"),
      row.sourceUrl,
    ]),
  );
}

function printTargetReport(report: TargetReport) {
  console.log("Target report de matching (dry-run)");
  console.log(`- tiendas: ${report.stores.join(", ")}`);
  console.log(`- limite por busqueda/tienda: ${report.limit}`);
  console.log(`- productos objetivo evaluados: ${report.totals.targetsEvaluated}`);
  console.log(`- queries configuradas: ${report.totals.queriesConfigured}`);
  console.log(`- busquedas ejecutadas: ${report.totals.searchesRun}`);
  console.log(`- productos encontrados: ${report.totals.productsFound}`);
  console.log(`- exact_match encontrados: ${report.totals.exactMatches}`);
  console.log(`- variantes encontradas: ${report.totals.variantsFound}`);
  console.log(`- variant_color: ${report.totals.variantColor}`);
  console.log(`- variant_capacity: ${report.totals.variantCapacity}`);
  console.log(`- different_model: ${report.totals.differentModel}`);
  console.log(`- false_positive: ${report.totals.falsePositive}`);
  console.log(
    `- objetivos con exact_match en mas de una tienda: ${report.totals.targetsWithExactMatchesFromMultipleStores}`,
  );
  console.log(
    `- tiendas con resultados: ${report.totals.storesWithResults.join(", ") || "ninguna"}`,
  );
  console.log(`- errores: ${report.totals.errors}`);
  console.log(`- advertencias: ${report.totals.warnings}`);
  console.log("- JSON: data/import/target-report.json");
  console.log("- CSV: data/import/target-report.csv");

  const examples = report.results
    .filter((row) => row.classification !== "false_positive")
    .slice(0, 8);

  if (examples.length > 0) {
    console.log("- ejemplos relevantes:");
    for (const row of examples) {
      console.log(
        `  ${row.target} | query: ${row.query} | ${row.store}: ${row.productNormalizedName} | ${row.classification} | ${row.reason}`,
      );
    }
  }
}

function parseArgs(args: string[]): TargetReportOptions {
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
  const stores = rawStores.map((store) => store.trim()).filter(Boolean);

  if (stores.length === 0) {
    throw new Error("--stores debe incluir al menos una tienda.");
  }

  return stores.map((store) => {
    if (
      store === "cellshop" ||
      store === "tupi" ||
      store === "megaelectronicos"
    ) {
      return store;
    }

    throw new Error(`Tienda no soportada para target-report: ${store}`);
  });
}

function parseLimit(value: string | boolean | undefined) {
  if (typeof value !== "string") return 20;

  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new Error("--limit debe ser un entero entre 1 y 50.");
  }

  return limit;
}

function uniqueBy<T>(items: T[], getKey: (item: T) => string) {
  const map = new Map<string, T>();

  for (const item of items) {
    const key = getKey(item);
    if (!map.has(key)) map.set(key, item);
  }

  return Array.from(map.values());
}

function uniqueStrings(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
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

function toCsv(headers: string[], rows: string[][]) {
  return `${[headers, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\n")}\n`;
}

function escapeCsv(value: string) {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function cleanText(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function stripDiacritics(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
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
