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

type EnrichStoreSlug = Extract<
  StoreSlug,
  "cellshop" | "tupi" | "megaelectronicos"
>;

type EnrichOptions = {
  stores: EnrichStoreSlug[];
  limit: number;
};

type SourceProduct = {
  store: EnrichStoreSlug;
  originalName: string;
  normalizedName: string;
  brand: string;
  category: CategorySlug;
  price: number | null;
  currency: Currency;
  offerUrl: string | null;
  imageUrl: string | null;
  warnings: string[];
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
};

type EnrichedProduct = {
  store: EnrichStoreSlug;
  originalProduct: string;
  normalizedProduct: string;
  enrichedProduct: string;
  brand: string;
  category: CategorySlug;
  price: number | null;
  currency: Currency;
  url: string | null;
  imageUrl: string | null;
  attributes: EnrichedAttributes;
  detectedAttributes: string[];
  missingAttributes: string[];
  warnings: string[];
  match: ProductMatchIdentity;
};

type StoreSummary = {
  store: EnrichStoreSlug;
  sourceProducts: number;
  enrichedProducts: number;
  failedProducts: number;
  warnings: number;
  attributeCoverage: Record<string, number>;
};

type PossibleMatch = {
  type: "cross_store_exact_candidate" | "same_model_variant_candidate";
  confidence: "high" | "medium";
  key: string;
  stores: EnrichStoreSlug[];
  productCount: number;
  products: Array<{
    store: EnrichStoreSlug;
    name: string;
    price: number | null;
    currency: Currency;
    url: string | null;
  }>;
  sharedAttributes: string[];
  differingAttributes: string[];
  reason: string;
};

type EnrichReport = {
  generatedAt: string;
  dryRun: true;
  stores: EnrichStoreSlug[];
  limit: number;
  totals: {
    sourceProducts: number;
    enrichedProducts: number;
    failedProducts: number;
    warnings: number;
    possibleCrossStoreExactCandidates: number;
    possibleVariantCandidates: number;
  };
  storeSummaries: StoreSummary[];
  possibleMatches: PossibleMatch[];
  products: EnrichedProduct[];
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
  warnings: string[];
};

const REQUEST_TIMEOUT_MS = 6_000;
const REQUEST_DELAY_MS = 450;
const REPORT_DIR = path.join(process.cwd(), "data", "import");

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const products: EnrichedProduct[] = [];
  const storeSummaries: StoreSummary[] = [];

  for (const store of options.stores) {
    const sourceProducts = await readStoreProducts(store, options.limit);
    let processed = 0;
    const storeProducts: EnrichedProduct[] = [];

    for (const source of sourceProducts) {
      processed += 1;
      console.log(`[${store}] ${processed}/${sourceProducts.length} ${source.normalizedName}`);

      const enriched = await enrichProduct(source);
      storeProducts.push(enriched);
      products.push(enriched);
      await delay(REQUEST_DELAY_MS);
    }

    storeSummaries.push(buildStoreSummary(store, sourceProducts, storeProducts));
  }

  const possibleMatches = buildPossibleMatches(products);
  const report: EnrichReport = {
    generatedAt: new Date().toISOString(),
    dryRun: true,
    stores: options.stores,
    limit: options.limit,
    totals: {
      sourceProducts: storeSummaries.reduce(
        (total, summary) => total + summary.sourceProducts,
        0,
      ),
      enrichedProducts: products.filter((product) => !hasFetchFailure(product)).length,
      failedProducts: products.filter(hasFetchFailure).length,
      warnings: products.reduce(
        (total, product) => total + product.warnings.length,
        0,
      ),
      possibleCrossStoreExactCandidates: possibleMatches.filter(
        (match) => match.type === "cross_store_exact_candidate",
      ).length,
      possibleVariantCandidates: possibleMatches.filter(
        (match) => match.type === "same_model_variant_candidate",
      ).length,
    },
    storeSummaries,
    possibleMatches,
    products,
  };

  await writeEnrichReport(report);
  printEnrichReport(report);
}

async function enrichProduct(source: SourceProduct): Promise<EnrichedProduct> {
  const warnings = [...source.warnings];
  let detail: DetailData = {
    name: null,
    brand: null,
    category: null,
    price: null,
    currency: null,
    imageUrl: null,
    shortDescription: null,
    specifications: {},
    warnings: [],
  };

  if (!source.offerUrl) {
    warnings.push("missing_offer_url");
  } else {
    try {
      const html = await fetchEnrichHtml(source.offerUrl);
      const $ = cheerio.load(html);
      detail = parseDetailPage($, source);
      warnings.push(...detail.warnings);
    } catch (error) {
      warnings.push(
        `detail_fetch_failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  const enrichedName = cleanText(detail.name ?? source.normalizedName);
  const normalizedName = normalizeProductName(enrichedName).name || source.normalizedName;
  const brand = detail.brand ?? source.brand ?? detectBrand(normalizedName);
  const category =
    detail.category ??
    detectCategory(normalizedName, source.category) ??
    source.category;
  const price = detail.price ?? source.price;
  const currency = detail.currency ?? source.currency;
  const imageUrl = detail.imageUrl ?? source.imageUrl;
  const specs = detail.specifications;
  const attributeSource = [
    normalizedName,
    detail.shortDescription,
    ...Object.values(specs),
  ]
    .filter(Boolean)
    .join(" ");
  const attributes = extractAttributes({
    text: attributeSource,
    name: normalizedName,
    brand,
    category,
    specifications: specs,
    shortDescription: detail.shortDescription,
  });
  const matchSource = [
    normalizedName,
    attributes.commercialModel,
    attributes.color.join(" "),
    attributes.ram.join(" "),
    attributes.storage.join(" "),
    attributes.connectivity.join(" "),
    attributes.sim.join(" "),
    attributes.versionVariant.join(" "),
    ...Object.values(specs).slice(0, 12),
  ]
    .filter(Boolean)
    .join(" ");
  const match = buildProductMatchIdentity({
    name: matchSource || normalizedName,
    brandName: brand,
    categorySlug: category,
  });
  const detectedAttributes = detectedAttributeKeys(attributes);
  const missingAttributes = missingAttributeKeys(attributes);

  return {
    store: source.store,
    originalProduct: source.originalName,
    normalizedProduct: source.normalizedName,
    enrichedProduct: normalizedName,
    brand,
    category,
    price,
    currency,
    url: source.offerUrl,
    imageUrl: imageUrl ?? null,
    attributes,
    detectedAttributes,
    missingAttributes,
    warnings,
    match,
  };
}

function parseDetailPage(
  $: cheerio.CheerioAPI,
  source: SourceProduct,
): DetailData {
  const jsonProduct = parseJsonLdProduct($);
  const specifications = extractSpecifications($);
  const name =
    textFromSelectors($, [
      "h1.page-title span",
      "h1.home-title",
      "h2.title-product",
      "h1",
      "title",
    ]) ??
    stringFromJson(jsonProduct?.name);
  const brand =
    specValue(specifications, ["marca", "brand"]) ??
    stringFromJson(jsonObjectValue(jsonProduct?.brand, "name")) ??
    stringFromJson(jsonProduct?.brand);
  const categoryText =
    specValue(specifications, ["categoria", "category"]) ??
    stringFromJson(jsonProduct?.category);
  const category = categoryText
    ? detectCategory(categoryText, source.category)
    : null;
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
      source.offerUrl ?? "",
      stringFromJson(jsonArrayValue(jsonProduct?.image, 0)) ?? undefined,
    ) ??
    absoluteUrl(source.offerUrl ?? "", stringFromJson(jsonProduct?.image) ?? undefined) ??
    absoluteUrl(
      source.offerUrl ?? "",
      $("meta[property='og:image']").first().attr("content"),
    ) ??
    absoluteUrl(
      source.offerUrl ?? "",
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
  const warnings: string[] = [];

  if (!name) warnings.push("missing_detail_name");
  if (Object.keys(specifications).length === 0) {
    warnings.push("missing_visible_specifications");
  }

  return {
    name,
    brand,
    category,
    price: parsePrice(priceText ?? undefined),
    currency: detectCurrency(priceText ?? undefined),
    imageUrl: imageUrl ?? null,
    shortDescription,
    specifications,
    warnings,
  };
}

function extractSpecifications($: cheerio.CheerioAPI) {
  const specs = new Map<string, string>();

  $("tr").each((_, row) => {
    const cells = $(row)
      .children("th,td")
      .toArray()
      .map((cell) => cleanText($(cell).text()));
    if (cells.length < 2) return;
    addSpec(specs, cells[0], cells.slice(1).join(" "));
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
    const text = cleanText($(element).text());
    const loose = parseLooseSpecLine(text);
    if (loose) addSpec(specs, loose.label, loose.value);
  });

  return Object.fromEntries(Array.from(specs.entries()).slice(0, 60));
}

function parseLooseSpecLine(text: string) {
  if (!text || text.length > 180) return null;
  const colonMatch = text.match(/^([A-Za-zÁÉÍÓÚáéíóúñÑ0-9 /._-]{2,40})\s*:\s*(.+)$/);
  if (colonMatch) {
    return { label: colonMatch[1], value: colonMatch[2] };
  }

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
    "Versión",
    "Cód.",
    "Codigo",
    "Código",
  ];

  for (const label of labels) {
    const normalized = stripDiacritics(text).toLowerCase();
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
  if (!cleanLabel || !cleanValue || cleanValue === cleanLabel) return;
  const key = normalizeSpecKey(cleanLabel);
  if (!key || map.has(key)) return;
  map.set(key, cleanValue.slice(0, 500));
}

function extractAttributes({
  text,
  name,
  brand,
  category,
  specifications,
  shortDescription,
}: {
  text: string;
  name: string;
  brand: string;
  category: CategorySlug;
  specifications: Record<string, string>;
  shortDescription: string | null;
}): EnrichedAttributes {
  const source = ` ${stripDiacritics(`${name} ${text}`).toLowerCase()} `;
  const commercialModel =
    specValue(specifications, ["modelo", "model"]) ??
    extractCommercialModel(name, brand);

  return {
    sku:
      specValue(specifications, ["sku", "codigo", "cod", "cod."]) ??
      extractSku(name),
    commercialModel,
    color: extractColors(source, specifications),
    ram: extractRam(source, specifications, category),
    storage: extractStorage(source, specifications, category),
    connectivity: extractConnectivity(source, specifications),
    sim: extractSim(source, specifications),
    versionVariant: extractVersionVariant(source),
    shortDescription,
    specifications,
  };
}

function extractColors(source: string, specifications: Record<string, string>) {
  const colorSpec = specValue(specifications, ["color"]);
  const colorSource = colorSpec
    ? ` ${stripDiacritics(colorSpec).toLowerCase()} ${source} `
    : source;
  const colors = new Set<string>();
  const colorAliases: Array<{ canonical: string; aliases: string[] }> = [
    { canonical: "black", aliases: ["black", "negro", "negra"] },
    { canonical: "white", aliases: ["white", "blanco", "blanca"] },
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
  const ramSpec = specValue(specifications, ["memoria ram", "ram"]);
  const values = new Set<string>();
  const ramSource = `${source} ${stripDiacritics(ramSpec ?? "").toLowerCase()}`;

  for (const match of ramSource.matchAll(/\b(\d+)\s*gb\s*(?:ram|memoria ram)\b/gi)) {
    values.add(`${Number(match[1])}gb`);
  }
  for (const match of ramSource.matchAll(/\b(\d+)\s*gb\s*[+/]\s*(\d+)\s*(gb|tb)\b/gi)) {
    values.add(`${Number(match[1])}gb`);
  }

  return Array.from(values).sort(sortSpecValues);
}

function extractStorage(
  source: string,
  specifications: Record<string, string>,
  category: CategorySlug,
) {
  const storageSpec = specValue(specifications, [
    "almacenamiento",
    "almacenamiento interno",
    "capacidad",
    "memoria interna",
  ]);
  const values = new Set<string>();
  const storageSource = `${source} ${stripDiacritics(storageSpec ?? "").toLowerCase()}`;

  for (const match of storageSource.matchAll(/\b(\d+)\s*(tb|gb)\b/gi)) {
    const amount = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (unit === "tb") {
      values.add(`${amount}tb`);
      continue;
    }
    if (category === "accesorios" || amount >= 32) {
      values.add(`${amount}gb`);
    }
  }

  return Array.from(values).sort(sortSpecValues);
}

function extractConnectivity(source: string, specifications: Record<string, string>) {
  const connectivitySpec = specValue(specifications, ["conectividad"]);
  const values = new Set<string>();
  const value = `${source} ${stripDiacritics(connectivitySpec ?? "").toLowerCase()}`;
  if (/\b5g\b/i.test(value)) values.add("5g");
  if (/\b4g\b/i.test(value)) values.add("4g");
  if (/\blte\b/i.test(value)) values.add("lte");
  if (/\bnfc\b/i.test(value)) values.add("nfc");
  if (/\bwifi\b|\bwi-fi\b/i.test(value)) values.add("wifi");
  if (/\bbluetooth\b|\bbt\b/i.test(value)) values.add("bluetooth");
  return Array.from(values).sort();
}

function extractSim(source: string, specifications: Record<string, string>) {
  const simSpec = specValue(specifications, ["sim"]);
  const values = new Set<string>();
  const value = `${source} ${stripDiacritics(simSpec ?? "").toLowerCase()}`;
  if (/\bdual\s*sim\b/i.test(value)) values.add("dual-sim");
  if (/\bnano\s*sim\b/i.test(value)) values.add("nano-sim");
  if (/\bsingle\s*sim\b/i.test(value)) values.add("single-sim");
  if (/\besim\b|\be-sim\b/i.test(value)) values.add("esim");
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

function extractCommercialModel(name: string, brand: string) {
  const withoutBrand = name.replace(new RegExp(escapeRegExp(brand), "ig"), " ");
  const modelCode = name.match(/\b([A-Z]{1,5}-?[A-Z]?\d{2,6}[A-Z0-9-]*)\b/);
  if (modelCode) return modelCode[1];
  const normalized = normalizeProductName(withoutBrand).name;
  return normalized.split(" ").slice(0, 5).join(" ") || null;
}

function extractSku(name: string) {
  return name.match(/\b(?:SKU|COD|CODIGO|CODE)[:.\s-]*(\d{4,})\b/i)?.[1] ?? null;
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

function buildPossibleMatches(products: EnrichedProduct[]) {
  const uniqueProducts = uniqueBy(products, (product) =>
    [product.store, product.url ?? product.enrichedProduct].join("|"),
  ).filter((product) => !hasFetchFailure(product));
  const exactMatches = buildGroupedMatches({
    products: uniqueProducts,
    type: "cross_store_exact_candidate",
    confidence: "high",
    getKey: (product) => product.match.exactKey,
    reason:
      "Misma clave enriquecida exacta en dos o mas tiendas. Revisar manualmente antes de unir.",
  });
  const exactKeys = new Set(exactMatches.map((match) => match.key));
  const variantMatches = buildGroupedMatches({
    products: uniqueProducts,
    type: "same_model_variant_candidate",
    confidence: "medium",
    getKey: (product) =>
      [product.category, slugify(product.brand), product.match.modelKey].join("|"),
    reason:
      "Misma marca/categoria/modelo enriquecido, pero pueden cambiar color, RAM, capacidad, SIM o variante.",
  }).filter((match) => !exactKeys.has(match.key));

  return [...exactMatches, ...variantMatches]
    .sort((left, right) => matchScore(right) - matchScore(left))
    .slice(0, 200);
}

function buildGroupedMatches({
  products,
  type,
  confidence,
  getKey,
  reason,
}: {
  products: EnrichedProduct[];
  type: PossibleMatch["type"];
  confidence: PossibleMatch["confidence"];
  getKey: (product: EnrichedProduct) => string;
  reason: string;
}): PossibleMatch[] {
  return Array.from(groupBy(products, getKey).entries())
    .filter(([, group]) => new Set(group.map((product) => product.store)).size > 1)
    .map(([key, group]) => ({
      type,
      confidence,
      key,
      stores: Array.from(new Set(group.map((product) => product.store))),
      productCount: group.length,
      products: group.map((product) => ({
        store: product.store,
        name: product.enrichedProduct,
        price: product.price,
        currency: product.currency,
        url: product.url,
      })),
      sharedAttributes: sharedAttributes(group),
      differingAttributes: differingAttributes(group),
      reason,
    }));
}

function sharedAttributes(products: EnrichedProduct[]) {
  const keys = ["brand", "category", "model", "color", "ram", "storage", "sim"];
  return keys.filter((key) => {
    const values = new Set(products.map((product) => comparableValue(product, key)));
    return values.size === 1 && !values.has("");
  });
}

function differingAttributes(products: EnrichedProduct[]) {
  const keys = ["color", "ram", "storage", "connectivity", "sim", "variant"];
  return keys.filter((key) => {
    const values = new Set(products.map((product) => comparableValue(product, key)));
    return values.size > 1;
  });
}

function comparableValue(product: EnrichedProduct, key: string) {
  if (key === "brand") return product.brand;
  if (key === "category") return product.category;
  if (key === "model") return product.match.modelKey;
  if (key === "color") return product.attributes.color.join("|");
  if (key === "ram") return product.attributes.ram.join("|");
  if (key === "storage") return product.attributes.storage.join("|");
  if (key === "connectivity") return product.attributes.connectivity.join("|");
  if (key === "sim") return product.attributes.sim.join("|");
  if (key === "variant") return product.attributes.versionVariant.join("|");
  return "";
}

function matchScore(match: PossibleMatch) {
  return (
    (match.type === "cross_store_exact_candidate" ? 1000 : 500) +
    match.stores.length * 50 +
    match.sharedAttributes.length * 10 -
    match.differingAttributes.length * 5
  );
}

function buildStoreSummary(
  store: EnrichStoreSlug,
  sourceProducts: SourceProduct[],
  products: EnrichedProduct[],
): StoreSummary {
  const attributeCoverage = Object.fromEntries(
    attributeKeys.map((key) => [
      key,
      products.filter((product) => hasAttribute(product.attributes, key)).length,
    ]),
  ) as Record<string, number>;

  return {
    store,
    sourceProducts: sourceProducts.length,
    enrichedProducts: products.filter((product) => !hasFetchFailure(product)).length,
    failedProducts: products.filter(hasFetchFailure).length,
    warnings: products.reduce((total, product) => total + product.warnings.length, 0),
    attributeCoverage,
  };
}

async function readStoreProducts(store: EnrichStoreSlug, limit: number) {
  const filePath = path.join(REPORT_DIR, store, "latest-products.csv");
  const csv = await readFile(filePath, "utf8");
  return uniqueBy(parseProductsCsv(csv, store), (product) => product.offerUrl ?? "")
    .filter((product) => product.offerUrl)
    .slice(0, limit);
}

function parseProductsCsv(csv: string, store: EnrichStoreSlug): SourceProduct[] {
  const [headers, ...rows] = parseCsv(csv);
  const index = new Map(headers.map((header, position) => [header, position]));

  return rows.map((row) => {
    const category = parseCategorySlug(cell(row, index, "category"));
    return {
      store,
      originalName: cell(row, index, "original_name"),
      normalizedName: cell(row, index, "normalized_name"),
      brand: cell(row, index, "brand") || "Sin marca",
      category,
      price: parseNullableNumber(cell(row, index, "price")),
      currency: parseCurrency(cell(row, index, "currency")),
      offerUrl: cell(row, index, "offer_url") || null,
      imageUrl: cell(row, index, "image_url") || null,
      warnings: splitList(cell(row, index, "warnings")),
    };
  });
}

async function writeEnrichReport(report: EnrichReport) {
  await mkdir(REPORT_DIR, { recursive: true });
  await Promise.all([
    writeFile(
      path.join(REPORT_DIR, "enrich-report.json"),
      `${JSON.stringify(report, null, 2)}\n`,
    ),
    writeFile(path.join(REPORT_DIR, "enrich-report.csv"), enrichReportCsv(report)),
    writeFile(path.join(REPORT_DIR, "enrich-summary.csv"), enrichSummaryCsv(report)),
  ]);
}

function enrichReportCsv(report: EnrichReport) {
  return toCsv(
    [
      "store",
      "original_product",
      "normalized_product",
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
      "short_description",
      "specifications",
      "detected_attributes",
      "missing_attributes",
      "warnings",
      "match_exact_key",
      "match_variant_key",
    ],
    report.products.map((product) => [
      product.store,
      product.originalProduct,
      product.normalizedProduct,
      product.enrichedProduct,
      product.brand,
      product.category,
      String(product.price ?? ""),
      product.currency,
      product.url ?? "",
      product.imageUrl ?? "",
      product.attributes.sku ?? "",
      product.attributes.commercialModel ?? "",
      product.attributes.color.join("|"),
      product.attributes.ram.join("|"),
      product.attributes.storage.join("|"),
      product.attributes.connectivity.join("|"),
      product.attributes.sim.join("|"),
      product.attributes.versionVariant.join("|"),
      product.attributes.shortDescription ?? "",
      serializeSpecifications(product.attributes.specifications),
      product.detectedAttributes.join("|"),
      product.missingAttributes.join("|"),
      product.warnings.join("|"),
      product.match.exactKey,
      product.match.variantKey,
    ]),
  );
}

function enrichSummaryCsv(report: EnrichReport) {
  const storeRows = report.storeSummaries.map((summary) => [
    "store_summary",
    summary.store,
    "",
    "",
    "",
    "",
    String(summary.sourceProducts),
    String(summary.enrichedProducts),
    String(summary.failedProducts),
    String(summary.warnings),
    "",
    "",
    JSON.stringify(summary.attributeCoverage),
  ]);
  const matchRows = report.possibleMatches.map((match) => [
    "possible_match",
    "",
    match.type,
    match.confidence,
    match.key,
    match.stores.join("|"),
    "",
    "",
    "",
    "",
    String(match.productCount),
    match.products
      .map(
        (product) =>
          `${product.store}: ${product.name} ${product.price ?? ""} ${product.currency} ${product.url ?? ""}`,
      )
      .join(" | "),
    `shared=${match.sharedAttributes.join("|")};diff=${match.differingAttributes.join("|")};reason=${match.reason}`,
  ]);

  return toCsv(
    [
      "row_type",
      "store",
      "match_type",
      "confidence",
      "match_key",
      "stores",
      "source_products",
      "enriched_products",
      "failed_products",
      "warnings",
      "product_count",
      "products",
      "details",
    ],
    [...storeRows, ...matchRows],
  );
}

function printEnrichReport(report: EnrichReport) {
  console.log("Reporte de enriquecimiento de productos (dry-run)");
  console.log(`- tiendas: ${report.stores.join(", ")}`);
  console.log(`- limite por tienda: ${report.limit}`);
  console.log(`- productos fuente: ${report.totals.sourceProducts}`);
  console.log(`- productos enriquecidos: ${report.totals.enrichedProducts}`);
  console.log(`- productos fallidos: ${report.totals.failedProducts}`);
  console.log(`- warnings: ${report.totals.warnings}`);
  console.log(
    `- posibles exactos cross-store: ${report.totals.possibleCrossStoreExactCandidates}`,
  );
  console.log(
    `- posibles variantes cross-store: ${report.totals.possibleVariantCandidates}`,
  );
  for (const summary of report.storeSummaries) {
    console.log(
      `  ${summary.store}: ${summary.enrichedProducts}/${summary.sourceProducts} enriquecidos, warnings ${summary.warnings}`,
    );
  }
  console.log("- JSON: data/import/enrich-report.json");
  console.log("- CSV: data/import/enrich-report.csv");
  console.log("- resumen CSV: data/import/enrich-summary.csv");
}

async function fetchEnrichHtml(url: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        accept: "text/html,application/xhtml+xml",
        "accept-language": "es-PY,es;q=0.9",
        "user-agent":
          "PreciosParaguayBot/0.1 enrich-dry-run (+https://preciosparaguay.local)",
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

function parseJsonLdProduct($: cheerio.CheerioAPI) {
  const scripts = $("script[type='application/ld+json']").toArray();

  for (const script of scripts) {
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

function parseArgs(args: string[]): EnrichOptions {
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

function parseStores(value: string | boolean | undefined): EnrichStoreSlug[] {
  const rawStores =
    typeof value === "string"
      ? value.split(",")
      : ["cellshop", "tupi", "megaelectronicos"];
  const stores = rawStores.map((store) => store.trim()).filter(Boolean);

  return stores.map((store) => {
    if (
      store === "cellshop" ||
      store === "tupi" ||
      store === "megaelectronicos"
    ) {
      return store;
    }

    throw new Error(`Tienda no soportada para enrich-report: ${store}`);
  });
}

function parseLimit(value: string | boolean | undefined) {
  if (typeof value !== "string") return 100;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new Error("--limit debe ser un entero entre 1 y 500.");
  }
  return limit;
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

function parseCurrency(value: string): Currency {
  return value === "USD" ? "USD" : "PYG";
}

function parseNullableNumber(value: string) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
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

function hasFetchFailure(product: EnrichedProduct) {
  return product.warnings.some((warning) => warning.startsWith("detail_fetch_failed"));
}

function serializeSpecifications(specs: Record<string, string>) {
  return Object.entries(specs)
    .slice(0, 30)
    .map(([key, value]) => `${key}:${value}`)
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

function stripDiacritics(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function hasWord(source: string, word: string) {
  return new RegExp(`\\b${escapeRegExp(stripDiacritics(word).toLowerCase())}\\b`, "i").test(
    source,
  );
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
