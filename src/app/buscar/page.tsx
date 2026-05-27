import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDownUp, X } from "lucide-react";

import { FilterForm } from "@/components/filter-form";
import { ProductCard } from "@/components/product-card";
import { SearchForm } from "@/components/search-form";
import { getBrands, getCategories, getStores, searchProducts } from "@/lib/data";
import { firstParam, formatPrice, getMatchingOffers, numberParam } from "@/lib/format";
import type { ProductFilters, ProductSort, SearchParams } from "@/lib/types";

type SearchPageProps = {
  searchParams: Promise<SearchParams>;
};

const sortOptions: { value: ProductSort; label: string }[] = [
  { value: "relevance", label: "Relevancia" },
  { value: "price_asc", label: "Precio más bajo" },
  { value: "price_desc", label: "Precio más alto" },
  { value: "offers_desc", label: "Más ofertas" },
  { value: "newest", label: "Más reciente" },
];

const validSorts = sortOptions.map((option) => option.value);

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Buscar | PreciosParaguay",
  description:
    "Buscá productos de tecnologia y compará precios entre tiendas de Paraguay.",
};

function getSort(params: SearchParams): ProductSort {
  const requestedSort = firstParam(params, "orden") as ProductSort | undefined;
  return requestedSort && validSorts.includes(requestedSort)
    ? requestedSort
    : "relevance";
}

function buildSearchUrl(filters: ProductFilters, overrides: Partial<ProductFilters>) {
  const nextFilters = { ...filters, ...overrides };
  const params = new URLSearchParams();

  if (nextFilters.query) params.set("q", nextFilters.query);
  if (nextFilters.category) params.set("categoria", nextFilters.category);
  if (nextFilters.brand) params.set("marca", nextFilters.brand);
  if (nextFilters.store) params.set("tienda", nextFilters.store);
  if (nextFilters.min !== undefined) params.set("min", String(nextFilters.min));
  if (nextFilters.max !== undefined) params.set("max", String(nextFilters.max));
  if (nextFilters.sort && nextFilters.sort !== "relevance") {
    params.set("orden", nextFilters.sort);
  }

  const query = params.toString();
  return query ? `/buscar?${query}` : "/buscar";
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const params = await searchParams;
  const filters: ProductFilters = {
    query: firstParam(params, "q"),
    category: firstParam(params, "categoria"),
    brand: firstParam(params, "marca"),
    store: firstParam(params, "tienda"),
    min: numberParam(params, "min"),
    max: numberParam(params, "max"),
    sort: getSort(params),
  };

  const [products, categories, brands, stores] = await Promise.all([
    searchProducts(filters),
    getCategories(),
    getBrands(),
    getStores(),
  ]);

  const activeFilters = [
    filters.query ? `Búsqueda: ${filters.query}` : null,
    filters.category
      ? `Categoría: ${
          categories.find((category) => category.slug === filters.category)?.name ??
          filters.category
        }`
      : null,
    filters.brand
      ? `Marca: ${brands.find((brand) => brand.slug === filters.brand)?.name ?? filters.brand}`
      : null,
    filters.store
      ? `Tienda: ${
          stores.find((store) => store.slug === filters.store)?.name ?? filters.store
        }`
      : null,
    filters.min !== undefined ? `Desde ${formatPrice(filters.min)}` : null,
    filters.max !== undefined ? `Hasta ${formatPrice(filters.max)}` : null,
  ].filter((label): label is string => Boolean(label));

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 lg:px-8">
      <div className="space-y-4">
        <div className="rounded-lg border border-stone-200 bg-white p-2 shadow-sm sm:p-3">
          <SearchForm defaultQuery={filters.query} compact />
        </div>

        <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
          <aside>
            <FilterForm
              filters={filters}
              categories={categories}
              brands={brands}
              stores={stores}
            />
          </aside>

          <section className="space-y-4">
            <div className="rounded-lg border border-stone-200 bg-white p-3 shadow-sm sm:p-4">
              <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                <div>
                  <p className="text-xs font-bold uppercase text-emerald-700">
                    Catálogo tech
                  </p>
                  <h1 className="mt-1 text-2xl font-extrabold tracking-normal text-stone-950">
                    {filters.query ? `Resultados para "${filters.query}"` : "Buscar productos"}
                  </h1>
                  <p className="mt-1 text-sm text-stone-500">
                    {products.length}{" "}
                    {products.length === 1
                      ? "producto encontrado"
                      : "productos encontrados"}
                  </p>
                </div>

                <div className="rounded-md border border-stone-100 bg-stone-50 p-2">
                  <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase text-stone-500">
                    <ArrowDownUp size={15} aria-hidden="true" />
                    Ordenar
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {sortOptions.map((option) => (
                      <Link
                        key={option.value}
                        href={buildSearchUrl(filters, { sort: option.value })}
                        className={`rounded-full border px-3 py-2 text-xs font-bold transition ${
                          filters.sort === option.value
                            ? "border-emerald-800 bg-emerald-800 text-white"
                            : "border-stone-200 bg-white text-stone-700 hover:border-emerald-300 hover:text-emerald-700"
                        }`}
                      >
                        {option.label}
                      </Link>
                    ))}
                  </div>
                </div>
              </div>

              {activeFilters.length > 0 ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-3">
                  {activeFilters.map((label) => (
                    <span
                      key={label}
                      className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800"
                    >
                      {label}
                    </span>
                  ))}
                  <Link
                    href="/buscar"
                    className="inline-flex items-center gap-1 rounded-full border border-stone-200 px-3 py-1.5 text-xs font-bold text-stone-600 hover:border-red-200 hover:text-red-600"
                  >
                    <X size={13} aria-hidden="true" />
                    Limpiar filtros
                  </Link>
                </div>
              ) : null}
            </div>

            {products.length > 0 ? (
              <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {products.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={{
                      ...product,
                      offers: getMatchingOffers(product, filters),
                    }}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-stone-300 bg-white p-10 text-center">
                <h2 className="text-lg font-extrabold text-stone-950">
                  No encontramos productos con esos filtros.
                </h2>
                <p className="mt-2 text-sm text-stone-500">
                  Probá con otra búsqueda o quitá algún rango de precio.
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
