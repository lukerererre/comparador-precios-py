import type {
  CategorySlug,
  NormalizedItem,
  NormalizationResult,
  ProductMatchIdentity,
  RawScrapedItem,
} from "./types";

const categoryKeywords: Array<{
  category: CategorySlug;
  keywords: string[];
}> = [
  {
    category: "tablets",
    keywords: [" tablet ", " ipad ", " galaxy tab ", " redmi pad ", " tab "],
  },
  {
    category: "notebooks",
    keywords: [" notebook ", " laptop ", " macbook ", " ideapad ", " vivobook "],
  },
  {
    category: "smartwatches",
    keywords: [
      " smartwatch ",
      " smart watch ",
      " reloj inteligente ",
      " apple watch ",
      " galaxy watch ",
      " amazfit ",
    ],
  },
  {
    category: "auriculares",
    keywords: [
      " auricular ",
      " auriculares ",
      " headphone ",
      " headset ",
      " airpods ",
      " earbuds ",
      " buds ",
      " tune ",
    ],
  },
  {
    category: "consolas",
    keywords: [
      " consola ",
      " playstation ",
      " ps5 ",
      " ps4 ",
      " xbox ",
      " nintendo ",
      " dualsense ",
    ],
  },
  {
    category: "celulares",
    keywords: [
      " celular ",
      " smartphone ",
      " iphone ",
      " galaxy ",
      " redmi ",
      " poco ",
      " motorola ",
      " realme ",
      " oukitel ",
      " honor ",
    ],
  },
  {
    category: "accesorios",
    keywords: [
      " mouse ",
      " teclado ",
      " cable ",
      " cargador ",
      " adaptador ",
      " hub ",
      " monitor ",
      " pendrive ",
      " ssd ",
      " memoria ",
      " mochila ",
      " funda ",
      " magic mouse ",
    ],
  },
];

const brands = [
  "Samsung",
  "Apple",
  "Xiaomi",
  "JBL",
  "Sony",
  "Lenovo",
  "ASUS",
  "HP",
  "Dell",
  "Acer",
  "MSI",
  "Logitech",
  "Nintendo",
  "Microsoft",
  "Motorola",
  "Realme",
  "Honor",
  "Huawei",
  "Oukitel",
  "Amazfit",
  "Garmin",
  "Kingston",
  "SanDisk",
  "AOC",
  "LG",
  "Philips",
  "Bose",
  "Anker",
  "Ugreen",
  "Baseus",
  "Gigabyte",
  "DJI",
  "Redragon",
  "OneOdio",
  "Casio",
  "Skross",
  "Satechi",
  "Kolke",
  "Razer",
  "Corsair",
  "HyperX",
  "Marshall",
  "Nothing",
  "Google",
  "Meta",
];

const nonTechKeywords = [
  " taladro ",
  " herramienta ",
  " herramientas ",
  " secarropa ",
  " lavarropa ",
  " heladera ",
  " cocina ",
  " horno ",
  " freezer ",
  " aire acondicionado ",
  " calefon ",
  " ventilador ",
  " cafetera ",
  " licuadora ",
  " aspiradora ",
];

export const initialCategories: Array<{
  slug: CategorySlug;
  name: string;
  description: string;
  iconName: string;
  sortOrder: number;
}> = [
  {
    slug: "celulares",
    name: "Celulares",
    description: "Smartphones Android y iPhone.",
    iconName: "smartphone",
    sortOrder: 1,
  },
  {
    slug: "notebooks",
    name: "Notebooks",
    description: "Equipos para estudio, trabajo y gaming.",
    iconName: "laptop",
    sortOrder: 2,
  },
  {
    slug: "auriculares",
    name: "Auriculares",
    description: "Bluetooth, earbuds y audio personal.",
    iconName: "headphones",
    sortOrder: 3,
  },
  {
    slug: "smartwatches",
    name: "Smartwatches",
    description: "Relojes inteligentes y bandas.",
    iconName: "watch",
    sortOrder: 4,
  },
  {
    slug: "consolas",
    name: "Consolas",
    description: "PlayStation, Xbox y Nintendo.",
    iconName: "gamepad",
    sortOrder: 5,
  },
  {
    slug: "tablets",
    name: "Tablets",
    description: "iPad y tablets Android.",
    iconName: "tablet",
    sortOrder: 6,
  },
  {
    slug: "accesorios",
    name: "Accesorios",
    description: "Mouses, teclados, cargadores y cables.",
    iconName: "cable",
    sortOrder: 7,
  },
];

export function normalizeName(value: string) {
  return normalizeProductName(value).name;
}

export function normalizeProductName(value: string) {
  const warnings: string[] = [];
  const decoded = cleanWhitespace(decodeHtml(value).replace(/\bver detalles\b/gi, ""));
  let name = decoded;

  if (!name) {
    return { name: "", warnings, duplicateColorKey: "" };
  }

  if (looksMostlyUppercase(name)) {
    warnings.push("converted_uppercase_name");
  }

  const withoutStoreNoise = removeStoreNoise(name);
  if (withoutStoreNoise !== name) {
    warnings.push("removed_store_codes_or_warranty_text");
    name = withoutStoreNoise;
  }

  const withoutStorePrefix = removeStorePrefix(name);
  if (withoutStorePrefix !== name) {
    warnings.push("cleaned_store_prefix");
    name = withoutStorePrefix;
  }

  const withoutPhonePrefix = removePhonePrefix(name);
  if (withoutPhonePrefix !== name) {
    warnings.push("removed_generic_phone_prefix");
    name = withoutPhonePrefix;
  }

  name = formatDisplayName(name);
  name = normalizeSpecs(name);
  name = cleanWhitespace(name);

  if (hasColorToken(name)) {
    warnings.push("color_variant_detected");
  }

  return {
    name,
    warnings,
    duplicateColorKey: buildColorDuplicateKey(name),
  };
}

export function slugify(value: string, maxLength = 120) {
  return normalizeNameForSlug(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
}

export function parsePrice(value: string | undefined) {
  if (!value) return null;

  const matches = value.match(/(?:Gs\.?|₲|USD|\$)?\s*[\d.,]+/gi);
  const numericText = matches?.at(-1);
  if (!numericText) return null;

  const normalized = numericText
    .replace(/Gs\.?|₲|USD|\$/gi, "")
    .replace(/\s/g, "")
    .replace(/\./g, "")
    .replace(",", ".");
  const price = Number(normalized);

  return Number.isFinite(price) && price > 0 ? price : null;
}

export function detectCurrency(value: string | undefined) {
  if (!value) return "PYG";
  return /USD|\$/.test(value) && !/Gs\.?|₲/.test(value) ? "USD" : "PYG";
}

export function detectBrand(name: string) {
  const normalized = ` ${stripDiacritics(name).toLowerCase()} `;
  const brand = brands.find((candidate) => {
    const brandKey = stripDiacritics(candidate).toLowerCase();
    return normalized.includes(` ${brandKey} `);
  });

  if (brand) return brand;
  if (/\biphone\b|\bipad\b|\bairpods\b|\bmacbook\b/.test(normalized)) return "Apple";
  if (/\bgalaxy\b/.test(normalized)) return "Samsung";
  if (/\bplaystation\b|\bps5\b|\bps4\b/.test(normalized)) return "Sony";

  return "Sin marca";
}

export function detectCategory(name: string, hint?: CategorySlug) {
  const normalized = ` ${stripDiacritics(name).toLowerCase()} `;

  if (nonTechKeywords.some((keyword) => normalized.includes(keyword))) {
    return null;
  }

  if (
    /\b(cargador|cable|adaptador|hub|mouse|teclado|soporte|funda|estuche|mochila|memoria para notebook|mouse pad|pelicula|protector|lamina|case|carcasa)\b/.test(
      normalized,
    )
  ) {
    return "accesorios";
  }

  const match = categoryKeywords.find((entry) =>
    entry.keywords.some((keyword) => normalized.includes(keyword)),
  );

  if (match) return match.category;

  // The source page can be noisy, especially with carousels. Use the hint only
  // for names that still include a broad product signal.
  if (
    hint &&
    /\b(accesorio|adaptador|cable|soporte|control|reloj|watch|tablet|notebook|macbook|celular|iphone|galaxy|auricular|headset|consola|playstation|nintendo|xbox)\b/i.test(
      stripDiacritics(name),
    )
  ) {
    return hint;
  }

  return null;
}

export function normalizeRawItem(raw: RawScrapedItem): NormalizedItem | null {
  const normalizedProduct = normalizeProductName(raw.name);
  const name = normalizedProduct.name;
  if (!name) return null;

  const categorySlug = detectCategory(name, raw.categoryHint);
  if (!categorySlug) return null;

  const brandName = detectBrand(name);
  const price = raw.price ?? parsePrice(raw.description);
  const lastCheckedAt = new Date().toISOString();
  const match = buildProductMatchIdentity({
    name,
    brandName,
    categorySlug,
  });
  const productSlug = match.exactSlug;
  const warnings = [...normalizedProduct.warnings];

  if (price === null) warnings.push("missing_price");
  if (!raw.offerUrl) warnings.push("missing_offer_url");

  return {
    sourceUrl: raw.sourceUrl,
    originalName: normalizeNameForCsv(raw.name),
    normalizedName: name,
    warnings,
    duplicateColorKey: `${categorySlug}:${slugify(brandName)}:${normalizedProduct.duplicateColorKey}`,
    match,
    product: {
      slug: productSlug,
      name,
      brandName,
      brandSlug: slugify(brandName),
      categorySlug,
      description: raw.description ? normalizeName(raw.description).slice(0, 500) : null,
      imageUrl: raw.imageUrl ?? null,
    },
    offer: {
      productSlug,
      storeSlug: raw.storeSlug,
      price: price ?? null,
      currency: raw.currency ?? "PYG",
      offerUrl: raw.offerUrl ?? null,
      availability: raw.availability ?? "unknown",
      sourceType: "scraped",
      externalId: raw.externalId ?? null,
      lastCheckedAt,
    },
  };
}

export function normalizeItems(
  rawItems: RawScrapedItem[],
  limit: number,
  category?: CategorySlug,
) {
  return normalizeItemsWithDiagnostics(rawItems, limit, category).items;
}

export function normalizeItemsWithDiagnostics(
  rawItems: RawScrapedItem[],
  limit: number,
  category?: CategorySlug,
): NormalizationResult {
  const seen = new Set<string>();
  const duplicateMap = new Map<string, NormalizedItem[]>();
  const candidates: NormalizedItem[] = [];
  const normalized: NormalizedItem[] = [];

  for (const raw of rawItems) {
    const item = normalizeRawItem(raw);
    if (!item) continue;
    if (category && item.product.categorySlug !== category) continue;

    candidates.push(item);
    const duplicateKey = exactOfferDuplicateKey(item);
    const duplicates = duplicateMap.get(duplicateKey) ?? [];
    duplicates.push(item);
    duplicateMap.set(duplicateKey, duplicates);

    const key = `${item.offer.storeSlug}:${item.match.exactKey}:${item.offer.offerUrl ?? ""}:${item.offer.price ?? ""}`;
    if (seen.has(key)) continue;

    seen.add(key);
    normalized.push(item);
    if (normalized.length >= limit) break;
  }

  return {
    items: normalized,
    diagnostics: {
      productsRead: candidates.length,
      offersRead: candidates.filter(
        (item) => item.offer.price !== null && item.offer.offerUrl,
      ).length,
      exactDuplicateGroups: Array.from(duplicateMap.entries())
        .filter(([, items]) => items.length > 1)
        .map(([key, items]) => ({
          key,
          count: items.length,
          store: items[0].offer.storeSlug,
          productName: items[0].product.name,
          price: items[0].offer.price,
          offerUrl: items[0].offer.offerUrl,
        })),
    },
  };
}

export function buildProductMatchIdentity({
  name,
  brandName,
  categorySlug,
}: {
  name: string;
  brandName: string;
  categorySlug: CategorySlug;
}): ProductMatchIdentity {
  const source = stripDiacritics(name).toLowerCase();
  const colors = extractColors(source);
  const storage = extractStorage(source, categorySlug);
  const ram = extractRam(source, categorySlug);
  const connectivity = extractConnectivity(source, categorySlug);
  const sim = extractSim(source);
  const accessorySpecs =
    categorySlug === "accesorios" ? extractAccessorySpecs(source) : [];
  const modelKey = buildModelKey({
    source,
    brandName,
    categorySlug,
    colors,
    storage,
    ram,
    connectivity,
    sim,
    accessorySpecs,
  });
  const exactParts = [
    categorySlug,
    slugify(brandName),
    modelKey,
    `ram:${ram.join("+") || "none"}`,
    `storage:${storage.join("+") || "none"}`,
    `net:${connectivity.join("+") || "none"}`,
    `sim:${sim.join("+") || "none"}`,
    `color:${colors.join("+") || "none"}`,
    `spec:${accessorySpecs.join("+") || "none"}`,
  ];
  const variantParts = [
    categorySlug,
    slugify(brandName),
    modelKey,
    `ram:${ram.join("+") || "none"}`,
    `storage:${storage.join("+") || "none"}`,
    `net:${connectivity.join("+") || "none"}`,
    `sim:${sim.join("+") || "none"}`,
    `spec:${accessorySpecs.join("+") || "none"}`,
  ];

  return {
    exactKey: exactParts.join("|"),
    variantKey: variantParts.join("|"),
    exactSlug: slugify(exactParts.join(" "), 220),
    modelKey,
    colors,
    storage,
    ram,
    connectivity,
    sim,
    accessorySpecs,
  };
}

function decodeHtml(value: string) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#x2F;/g, "/")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&#x([a-f0-9]+);/gi, (_, code: string) =>
      String.fromCharCode(Number.parseInt(code, 16)),
    );
}

function cleanWhitespace(value: string) {
  return value
    .replace(/\s+/g, " ")
    .replace(/\s+([/+-])/g, "$1")
    .replace(/([/+-])\s+/g, "$1")
    .trim();
}

function normalizeNameForCsv(value: string) {
  return cleanWhitespace(decodeHtml(value).replace(/\bver detalles\b/gi, ""));
}

function normalizeNameForSlug(value: string) {
  return cleanWhitespace(decodeHtml(value).replace(/\bver detalles\b/gi, ""));
}

function stripDiacritics(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function looksMostlyUppercase(value: string) {
  const letters = value.replace(/[^a-zA-Z]/g, "");
  if (letters.length < 8) return false;
  const uppercase = letters.replace(/[^A-Z]/g, "").length;
  return uppercase / letters.length > 0.82;
}

function removePhonePrefix(value: string) {
  return value.replace(
    /^(?:celular|smartphone|telefono|telefono celular|telefono movil|movil)\s+/i,
    "",
  );
}

function removeStorePrefix(value: string) {
  return cleanWhitespace(
    value.replace(
      /^(?:comprar\s+online|compra\s+online|compr(?:a|ar|e|\u00e1))\s+/i,
      "",
    ),
  );
}

function removeStoreNoise(value: string) {
  return cleanWhitespace(
    value
      .replace(/\bCOD:\s*\d+\b/gi, "")
      .replace(/\b(?:GTIA|GARANTIA|GAR)\s*(?:\d+\s*(?:MESES?|MES)|PY)?\b/gi, "")
      .replace(/\b\d{5,6}-\d\b/g, ""),
  );
}

function formatDisplayName(value: string) {
  const formatted = value
    .split(" ")
    .map((token) => formatToken(token))
    .join(" ")
    .replace(/\bIphone\b/g, "iPhone")
    .replace(/\bIpad\b/g, "iPad")
    .replace(/\bMacbook\b/g, "MacBook")
    .replace(/\bAirpods\b/g, "AirPods")
    .replace(/\bPlaystation\b/g, "PlayStation")
    .replace(/\bEsim\b/g, "eSIM")
    .replace(/\bWifi\b/g, "WiFi");

  return lowercaseConnectors(formatted);
}

function formatToken(token: string): string {
  if (!token) return token;
  const match = token.match(/^([("'\[]*)(.*?)([)"'\].,]*)$/);
  const prefix = match?.[1] ?? "";
  const core = match?.[2] ?? token;
  const suffix = match?.[3] ?? "";

  if (!core) return token;
  if (core.includes("-")) {
    return `${prefix}${core.split("-").map((part) => formatToken(part)).join("-")}${suffix}`;
  }
  if (/^\d/.test(core)) return `${prefix}${core.toUpperCase()}${suffix}`;
  if (/[0-9]/.test(core) && /[A-Za-z]/.test(core)) {
    return `${prefix}${core.toUpperCase()}${suffix}`;
  }
  if (/^(USB|SSD|HDD|RAM|LTE|GPS|SIM|FHD|UHD|OLED|QLED|LED|LCD|PC|VR|BT|RGB|CPU|GPU|WIFI)$/i.test(core)) {
    const formatted = core.toUpperCase() === "WIFI" ? "WiFi" : core.toUpperCase();
    return `${prefix}${formatted}${suffix}`;
  }
  if (/^(PS5|PS4|PS3|IOS|IP|TV)$/i.test(core)) {
    return `${prefix}${core.toUpperCase()}${suffix}`;
  }

  const lower = core.toLowerCase();
  return `${prefix}${lower.charAt(0).toUpperCase()}${lower.slice(1)}${suffix}`;
}

function lowercaseConnectors(value: string) {
  const connectors = new Set([
    "A",
    "Al",
    "Con",
    "De",
    "Del",
    "El",
    "En",
    "La",
    "Las",
    "Los",
    "O",
    "Para",
    "Por",
    "Y",
  ]);

  return value
    .split(" ")
    .map((token, index) => {
      if (index === 0) return token;
      const core = token.replace(/^[(["']+|[)\]"'.,]+$/g, "");
      if (!connectors.has(core)) return token;
      return token.replace(core, core.toLowerCase());
    })
    .join(" ");
}

function normalizeSpecs(value: string) {
  return value
    .replace(/\b(\d+)\s*GB\s*\+\s*(\d+)\s*GB\b/gi, "$1GB/$2GB")
    .replace(/\b(\d+)\s*GB\s*\/\s*(\d+)\s*GB\b/gi, "$1GB/$2GB")
    .replace(/\b(\d+)\s*\/\s*(\d+)\s*GB\b/gi, "$1GB/$2GB")
    .replace(/\b(\d+)\s*TB\b/gi, "$1TB")
    .replace(/\b(\d+)\s*GB\b/gi, "$1GB")
    .replace(/\b(\d+)\s*MM\b/gi, "$1mm")
    .replace(/\b(\d+)\s*HZ\b/gi, "$1Hz")
    .replace(/\b(\d+)\s*W\b/gi, "$1W");
}

const colorPattern =
  /\b(black|negro|negra|preto|white|blanco|blanca|branco|blue|azul|marino|silver|plata|plateado|gris|gray|grey|graphite|grafito|purple|purpura|violeta|violet|pink|rosa|rose|gold|dorado|verde|green|red|rojo|roja|amarillo|yellow|orange|naranja|titanium|titanio|natural|midnight|starlight|space gray|space grey)\b/i;
const colorPatternGlobal =
  /\b(black|negro|negra|preto|white|blanco|blanca|branco|blue|azul|marino|silver|plata|plateado|gris|gray|grey|graphite|grafito|purple|purpura|violeta|violet|pink|rosa|rose|gold|dorado|verde|green|red|rojo|roja|amarillo|amarilla|yellow|orange|naranja|titanium|titanio|natural|midnight|starlight|space gray|space grey)\b/gi;

function hasColorToken(value: string) {
  return colorPattern.test(stripDiacritics(value));
}

function buildColorDuplicateKey(value: string) {
  return slugify(
    stripDiacritics(value)
      .replace(colorPatternGlobal, " ")
      .replace(/\b(?:dual sim|single sim|global|latam)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

function exactOfferDuplicateKey(item: NormalizedItem) {
  return [
    item.offer.storeSlug,
    item.match.exactKey,
    item.offer.offerUrl ?? "no-url",
    item.offer.price ?? "no-price",
  ].join("|");
}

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

function extractColors(source: string) {
  const colors = new Set<string>();

  for (const color of colorAliases) {
    if (
      color.aliases.some((alias) =>
        new RegExp(`\\b${escapeRegExp(alias)}\\b`, "i").test(source),
      )
    ) {
      colors.add(color.canonical);
    }
  }

  return Array.from(colors).sort();
}

function extractStorage(source: string, categorySlug: CategorySlug) {
  const values = new Set<string>();
  const normalized = normalizeCapacityText(source);

  collectComboStorage(values, normalized, categorySlug);

  for (const match of normalized.matchAll(/\b(64|128|256|512)\s*gb\s*(4|6|8|12|16|24|32)\s*gb[-_\s]*ram\b/gi)) {
    values.add(`${Number(match[1])}gb`);
  }

  for (const match of normalized.matchAll(/\b(\d+)\s*(tb|gb)\b/gi)) {
    const amount = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (unit === "tb") {
      values.add(`${amount}tb`);
      continue;
    }

    if (categorySlug === "accesorios") {
      if (/\b(pendrive|memoria|ssd|hdd|sd|microsd|flash|disco)\b/i.test(source)) {
        values.add(`${amount}gb`);
      }
      continue;
    }

    if (amount >= 32) values.add(`${amount}gb`);
  }

  if (categorySlug === "accesorios") {
    for (const match of normalized.matchAll(/\b(\d{1,3}(?:[.,]\d{3})+|\d{4,6})\s*mah\b/gi)) {
      values.add(`${Number(match[1].replace(/[.,]/g, ""))}mah`);
    }
  }

  return Array.from(values).sort(sortSpecValues);
}

function extractRam(source: string, categorySlug: CategorySlug) {
  if (categorySlug === "accesorios") return [];

  const values = new Set<string>();
  const normalized = normalizeCapacityText(source);

  collectComboRam(values, normalized, categorySlug);

  for (const match of normalized.matchAll(/\b(64|128|256|512)\s*gb\s*(4|6|8|12|16|24|32)\s*gb[-_\s]*ram\b/gi)) {
    addRam(values, match[2]);
  }

  for (const match of normalized.matchAll(/\b(\d{1,2})\s*gb[-_\s]*(?:ram|memoria ram|de ram)\b/gi)) {
    addRam(values, match[1]);
  }

  for (const match of normalized.matchAll(/\b(?:ram|memoria ram)\s*(\d{1,2})\s*gb\b/gi)) {
    addRam(values, match[1]);
  }

  return Array.from(values).sort(sortSpecValues);
}

function extractConnectivity(source: string, categorySlug: CategorySlug) {
  const values = new Set<string>();
  if (/\b5g\b/i.test(source)) values.add("5g");
  if (/\b4g\b/i.test(source)) values.add("4g");
  if (/\blte\b/i.test(source)) values.add("lte");
  if (categorySlug !== "celulares" && /\bwifi\b|\bwi-fi\b/i.test(source)) {
    values.add("wifi");
  }
  return Array.from(values).sort();
}

function extractSim(source: string) {
  const values = new Set<string>();
  if (/\bdual\s*sim\b/i.test(source)) values.add("dual-sim");
  if (/\bsingle\s*sim\b/i.test(source)) values.add("single-sim");
  if (/\bnano(?:\s*sim)?\b|\bnano\s*[+/.-]\s*e\s*sim\b|\bchip\s*fisico\b|\bchip\s*fi?sico\b/i.test(source)) {
    values.add("nano-sim");
  }
  if (/\besim\b|\be-sim\b|\be\s*sim\b|\bnano\s*[+/.-]\s*e\s*sim\b/i.test(source)) {
    values.add("esim");
  }
  return Array.from(values).sort();
}

function extractAccessorySpecs(source: string) {
  const specs = new Set<string>();

  for (const match of source.matchAll(/\b(\d+)\s*w\b/gi)) {
    specs.add(`${Number(match[1])}w`);
  }
  for (const match of source.matchAll(/\b(\d+)\s*(hz|mah|mm|cm|m)\b/gi)) {
    specs.add(`${Number(match[1])}${match[2].toLowerCase()}`);
  }
  for (const match of source.matchAll(/\b(\d{1,3}(?:[.,]\d{3})+|\d{4,6})\s*mah\b/gi)) {
    specs.add(`${Number(match[1].replace(/[.,]/g, ""))}mah`);
  }

  const connectors = [
    "usb-c",
    "usb c",
    "type c",
    "tipo c",
    "lightning",
    "micro usb",
    "hdmi",
    "displayport",
    "bluetooth",
    "inalambrico",
    "wireless",
  ];

  for (const connector of connectors) {
    if (new RegExp(`\\b${escapeRegExp(connector)}\\b`, "i").test(source)) {
      specs.add(slugify(connector));
    }
  }

  return Array.from(specs).sort(sortSpecValues);
}

function buildModelKey({
  source,
  brandName,
  categorySlug,
  colors,
  storage,
  ram,
  connectivity,
  sim,
  accessorySpecs,
}: {
  source: string;
  brandName: string;
  categorySlug: CategorySlug;
  colors: string[];
  storage: string[];
  ram: string[];
  connectivity: string[];
  sim: string[];
  accessorySpecs: string[];
}) {
  const structuredKey = structuredModelKey(source, categorySlug);
  if (structuredKey) return structuredKey;

  let value = ` ${source} `;
  const removals = [
    brandName,
    ...colors,
    ...storage,
    ...ram,
    ...connectivity,
    ...sim,
    ...accessorySpecs,
    "celular",
    "smartphone",
    "telefono",
    "telefono celular",
    "dual sim",
    "single sim",
    "nano sim",
    "chip fisico",
    "chip físico",
    "nano",
    "global",
    "latam",
    "wifi",
    "wi-fi",
    "lte",
    "5g",
    "4g",
    "gb",
    "tb",
    "ram",
    "memoria",
    "compra",
    "comprar",
    "comprá",
    "compre",
    "subtotal",
    "precio",
    "gs",
    "anatel",
    "garantia",
    "garantía",
  ];

  for (const removal of removals) {
    if (!removal) continue;
    value = value.replace(new RegExp(`\\b${escapeRegExp(removal)}\\b`, "gi"), " ");
  }

  value = value
    .replace(/\b\d+\s*gb\s*\/\s*\d+\s*(gb|tb)\b/gi, " ")
    .replace(/\b\d+\s*(gb|tb|w|hz|mah|mm|cm|m)\b/gi, " ")
    .replace(/\b\d{5,8}(?:-\d)?\b/g, " ")
    .replace(/\b\d{1,2}[-_:]\d{2}\s*hs\b/gi, " ")
    .replace(/\b(black|negro|negra|preto|white|blanco|blanca|branco|blue|azul|marino|silver|plata|gris|gray|grey|graphite|grafito|purple|purpura|violeta|violet|pink|rosa|rose|gold|dorado|verde|green|red|rojo|roja|amarillo|amarilla|yellow|orange|naranja|titanium|titanio|natural|midnight|starlight|ultramarine)\b/gi, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  const tokens = value
    .split(/\s+/)
    .filter((token) => token.length > 1 || /\d/.test(token));

  if (categorySlug === "accesorios") {
    return slugify(tokens.join(" "));
  }

  return slugify(tokens.slice(0, 10).join(" "));
}

function structuredModelKey(source: string, categorySlug: CategorySlug) {
  const value = normalizeCapacityText(source);
  const modelCodes = extractModelCodes(value);

  const iphone = value.match(/\biphone\s*(\d{1,2}e?)\s*(pro\s*max|pro|max|plus)?\b/i);
  if (iphone) {
    return slugify(
      [
        "iphone",
        iphone[1],
        iphone[2]?.replace(/\s+/g, "-"),
        firstMatchingCode(modelCodes, /^a\d{4}$/i),
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  const ipad = value.match(/\bipad\s*(?:de\s*)?(?:(\d{1,2})(?:ma|a)?\s*generacion|(\d{1,2})(?:th|st|nd|rd)?\s*gen|air|pro|mini)?\b/i);
  if (ipad) {
    return slugify(
      [
        "ipad",
        ipad[1] ? `${ipad[1]}gen` : ipad[2] ? `${ipad[2]}gen` : null,
        firstMatchingCode(modelCodes, /^a\d{4}$/i),
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  const galaxy = value.match(/\bgalaxy\s*((?:s|a|m)\d{2,3})(?:\s*(ultra|plus|fe))?\b/i);
  if (galaxy) {
    return slugify(
      [
        "galaxy",
        galaxy[1],
        galaxy[2],
        firstMatchingCode(modelCodes, /^sm-[a-z]\d{3}[a-z0-9]*$/i),
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  const poco = value.match(/\bpoco\s+([a-z]\d{1,2}(?:\s*pro|\s*plus|\s*ultra)?)\b/i);
  if (poco) return slugify(["poco", poco[1]].join(" "));

  const redmiNote = value.match(/\bredmi\s+note\s+(\d{1,2})(?:\s*(pro|plus|s))?\b/i);
  if (redmiNote) {
    return slugify(["redmi", "note", redmiNote[1], redmiNote[2]].filter(Boolean).join(" "));
  }

  const redmi = value.match(/\bredmi\s+(\d{1,2}[a-z]?)(?:\s*(pro|plus|s))?\b/i);
  if (redmi) {
    return slugify(["redmi", redmi[1], redmi[2]].filter(Boolean).join(" "));
  }

  const playstation = value.match(/\b(?:sony\s*)?(?:playstation|ps)\s*5\s*(slim)?\s*(digital|disc|con\s*lector|standard)?\b/i);
  if (playstation) {
    return slugify(
      ["playstation", "5", playstation[1], normalizeDiscVariant(playstation[2])]
        .filter(Boolean)
        .join(" "),
    );
  }

  const jblTune = value.match(/\bjbl\s+tune\s*(\d{3,4})(bt|nc)?\b/i);
  if (jblTune) {
    return slugify(["jbl", "tune", jblTune[1], jblTune[2]].filter(Boolean).join(" "));
  }

  const smartBand = value.match(/\b(?:xiaomi\s*)?(?:smart\s*band|mi\s*band)\s*(\d{1,2})\b/i);
  if (smartBand) return slugify(["xiaomi", "smart", "band", smartBand[1]].join(" "));

  const notebook = value.match(/\b(ideapad|vivobook)\s*(?:slim\s*)?(\d)?\s*([a-z0-9]{4,8})?\b/i);
  if (categorySlug === "notebooks" && notebook) {
    return slugify(
      [
        notebook[1],
        value.includes("slim") ? "slim" : null,
        notebook[2],
        notebook[3],
        firstMatchingCode(modelCodes, /^\d{2}[a-z]{2}\d{2}[a-z0-9]{4}$/i),
      ]
        .filter(Boolean)
        .join(" "),
    );
  }

  return null;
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
      const code = normalizeCode(match[1]);
      if (isUsefulModelCode(code)) codes.add(code);
    }
  }

  return Array.from(codes).sort();
}

function firstMatchingCode(codes: string[], pattern: RegExp) {
  return codes.find((code) => pattern.test(code)) ?? null;
}

function normalizeCode(value: string) {
  return value.replace(/\s+/g, "").toLowerCase();
}

function isUsefulModelCode(code: string) {
  if (/^\d+$/.test(code)) return false;
  if (/^(iphone|galaxy|redmi|poco|tune|wifi|esim|nano|ram|gb|tb)$/.test(code)) {
    return false;
  }
  return /\d/.test(code) && code.length >= 4;
}

function normalizeDiscVariant(value: string | undefined) {
  if (!value) return null;
  return /lector|disc/i.test(value) ? "disc" : value.toLowerCase();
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

function collectComboRam(
  values: Set<string>,
  source: string,
  categorySlug: CategorySlug,
) {
  if (!supportsRamStorageCombo(categorySlug)) return;
  for (const match of source.matchAll(comboCapacityPattern)) {
    addRam(values, match[1]);
  }
}

function collectComboStorage(
  values: Set<string>,
  source: string,
  categorySlug: CategorySlug,
) {
  if (!supportsRamStorageCombo(categorySlug)) return;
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

function supportsRamStorageCombo(categorySlug: CategorySlug) {
  return (
    categorySlug === "celulares" ||
    categorySlug === "notebooks" ||
    categorySlug === "tablets"
  );
}

function addRam(values: Set<string>, value: string) {
  const amount = Number(value);
  if ([4, 6, 8, 12, 16, 24, 32].includes(amount)) {
    values.add(`${amount}gb`);
  }
}

function sortSpecValues(left: string, right: string) {
  return specValue(left) - specValue(right) || left.localeCompare(right);
}

function specValue(value: string) {
  const match = value.match(/^(\d+)/);
  return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
