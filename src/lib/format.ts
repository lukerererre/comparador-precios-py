import type {
  Availability,
  Currency,
  Offer,
  OfferSort,
  Product,
  ProductFilters,
  ProductSort,
  SearchParams,
  TrustLevel,
} from "@/lib/types";

const trustRank: Record<TrustLevel, number> = {
  alta: 3,
  media: 2,
  sin_verificar: 1,
};

export function firstParam(params: SearchParams, key: string) {
  const value = params[key];

  if (Array.isArray(value)) {
    return value[0];
  }

  return value;
}

export function numberParam(params: SearchParams, key: string) {
  const value = firstParam(params, key);

  if (!value) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function formatPrice(value: number, currency: Currency = "PYG") {
  const formatted = new Intl.NumberFormat("es-PY", {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "PYG" ? 0 : 2,
  }).format(value);

  return currency === "PYG" ? formatted.replace(/^Gs\.\s?/, "Gs. ") : formatted;
}

export function formatDate(value: string | null) {
  if (!value) {
    return "Sin fecha";
  }

  return new Intl.DateTimeFormat("es-PY", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

export function trustLabel(level: TrustLevel) {
  const labels: Record<TrustLevel, string> = {
    alta: "Alta",
    media: "Media",
    sin_verificar: "Sin verificar",
  };

  return labels[level];
}

export function availabilityLabel(availability: Availability) {
  const labels: Record<Availability, string> = {
    in_stock: "Disponible",
    out_of_stock: "Sin stock",
    preorder: "Preventa",
    unknown: "Consultar",
  };

  return labels[availability];
}

export function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function getLowestOffer(product: Product) {
  return [...(product.offers ?? [])].sort((a, b) => a.price - b.price)[0];
}

export function getLatestOfferDate(product: Product) {
  return Math.max(
    0,
    ...(product.offers ?? []).map((offer) =>
      new Date(offer.lastCheckedAt ?? offer.createdAt).getTime(),
    ),
  );
}

export function getMatchingOffers(product: Product, filters: ProductFilters) {
  return (product.offers ?? []).filter((offer) => {
    const matchesStore = !filters.store || offer.store?.slug === filters.store;
    const matchesMin = filters.min === undefined || offer.price >= filters.min;
    const matchesMax = filters.max === undefined || offer.price <= filters.max;

    return matchesStore && matchesMin && matchesMax;
  });
}

export function productMatchesFilters(
  product: Product,
  filters: ProductFilters,
) {
  const normalizedQuery = filters.query?.trim().toLowerCase();
  const offers = getMatchingOffers(product, filters);

  if (filters.category && product.category?.slug !== filters.category) {
    return false;
  }

  if (filters.brand && product.brand?.slug !== filters.brand) {
    return false;
  }

  if (
    (filters.store || filters.min !== undefined || filters.max !== undefined) &&
    offers.length === 0
  ) {
    return false;
  }

  if (!normalizedQuery) {
    return true;
  }

  return [
    product.name,
    product.description ?? "",
    product.brand?.name ?? "",
    product.category?.name ?? "",
  ]
    .join(" ")
    .toLowerCase()
    .includes(normalizedQuery);
}

function relevanceScore(product: Product, query?: string) {
  const normalizedQuery = query?.trim().toLowerCase();

  if (!normalizedQuery) {
    return product.isPopular ? 2 : 1;
  }

  const name = product.name.toLowerCase();
  const brand = product.brand?.name.toLowerCase() ?? "";
  const category = product.category?.name.toLowerCase() ?? "";

  if (name === normalizedQuery) {
    return 100;
  }

  if (name.startsWith(normalizedQuery)) {
    return 80;
  }

  if (brand.includes(normalizedQuery)) {
    return 60;
  }

  if (name.includes(normalizedQuery)) {
    return 50;
  }

  if (category.includes(normalizedQuery)) {
    return 30;
  }

  return product.isPopular ? 10 : 0;
}

export function sortProducts(
  products: Product[],
  sort: ProductSort = "relevance",
  filters: ProductFilters = {},
) {
  const sorted = [...products];

  if (sort === "price_asc") {
    return sorted.sort(
      (a, b) =>
        (getLowestOffer(a)?.price ?? Number.MAX_SAFE_INTEGER) -
        (getLowestOffer(b)?.price ?? Number.MAX_SAFE_INTEGER),
    );
  }

  if (sort === "price_desc") {
    return sorted.sort(
      (a, b) => (getLowestOffer(b)?.price ?? 0) - (getLowestOffer(a)?.price ?? 0),
    );
  }

  if (sort === "offers_desc") {
    return sorted.sort(
      (a, b) =>
        (b.offers?.length ?? 0) - (a.offers?.length ?? 0) ||
        (getLowestOffer(a)?.price ?? Number.MAX_SAFE_INTEGER) -
          (getLowestOffer(b)?.price ?? Number.MAX_SAFE_INTEGER),
    );
  }

  if (sort === "newest") {
    return sorted.sort((a, b) => getLatestOfferDate(b) - getLatestOfferDate(a));
  }

  if (sort === "name") {
    return sorted.sort((a, b) =>
      a.name.localeCompare(b.name, "es-PY", { sensitivity: "base" }),
    );
  }

  return sorted.sort(
    (a, b) =>
      relevanceScore(b, filters.query) - relevanceScore(a, filters.query) ||
      (getLowestOffer(a)?.price ?? Number.MAX_SAFE_INTEGER) -
        (getLowestOffer(b)?.price ?? Number.MAX_SAFE_INTEGER),
  );
}

export function sortOffers(offers: Offer[], sort: OfferSort) {
  const sorted = [...offers];

  if (sort === "price_desc") {
    return sorted.sort((a, b) => b.price - a.price);
  }

  if (sort === "newest") {
    return sorted.sort((a, b) => {
      const aDate = new Date(a.lastCheckedAt ?? a.createdAt).getTime();
      const bDate = new Date(b.lastCheckedAt ?? b.createdAt).getTime();
      return bDate - aDate;
    });
  }

  if (sort === "trusted") {
    return sorted.sort((a, b) => {
      const trustDiff =
        trustRank[b.store?.trustLevel ?? "sin_verificar"] -
        trustRank[a.store?.trustLevel ?? "sin_verificar"];

      return trustDiff || a.price - b.price;
    });
  }

  return sorted.sort((a, b) => a.price - b.price);
}
