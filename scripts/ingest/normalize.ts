import type {
  CategorySlug,
  NormalizedItem,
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

export function slugify(value: string) {
  return normalizeNameForSlug(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 120);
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
  const productSlug = slugify(name);
  const warnings = [...normalizedProduct.warnings];

  if (price === null) warnings.push("missing_price");
  if (!raw.offerUrl) warnings.push("missing_offer_url");

  return {
    sourceUrl: raw.sourceUrl,
    originalName: normalizeNameForCsv(raw.name),
    normalizedName: name,
    warnings,
    duplicateColorKey: `${categorySlug}:${slugify(brandName)}:${normalizedProduct.duplicateColorKey}`,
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
  const seen = new Set<string>();
  const normalized: NormalizedItem[] = [];

  for (const raw of rawItems) {
    const item = normalizeRawItem(raw);
    if (!item) continue;
    if (category && item.product.categorySlug !== category) continue;

    const key = `${item.offer.storeSlug}:${item.product.slug}:${item.offer.offerUrl ?? ""}`;
    if (seen.has(key)) continue;

    seen.add(key);
    normalized.push(item);
    if (normalized.length >= limit) break;
  }

  return normalized;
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

function formatToken(token: string) {
  if (!token) return token;
  const match = token.match(/^([("'\[]*)(.*?)([)"'\].,]*)$/);
  const prefix = match?.[1] ?? "";
  const core = match?.[2] ?? token;
  const suffix = match?.[3] ?? "";

  if (!core) return token;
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
  /\b(black|negro|negra|white|blanco|blanca|blue|azul|marino|silver|gris|gray|grey|graphite|grafito|purple|purpura|violeta|pink|rosa|rose|gold|dorado|verde|green|red|rojo|amarillo|yellow|orange|naranja|titanium|titanio|natural|midnight|starlight|space gray|space grey)\b/i;
const colorPatternGlobal =
  /\b(black|negro|negra|white|blanco|blanca|blue|azul|marino|silver|gris|gray|grey|graphite|grafito|purple|purpura|violeta|pink|rosa|rose|gold|dorado|verde|green|red|rojo|amarillo|yellow|orange|naranja|titanium|titanio|natural|midnight|starlight|space gray|space grey)\b/gi;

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
