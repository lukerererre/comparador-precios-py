import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDownUp, Search } from "lucide-react";

import { ProductCard } from "@/components/product-card";
import { searchProducts } from "@/lib/data";
import { firstParam } from "@/lib/format";
import type { ProductFilters, ProductSort, SearchParams } from "@/lib/types";

type ProductsPageProps = {
  searchParams: Promise<SearchParams>;
};

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Productos | PreciosParaguay",
  description: "Catalogo de productos reales para comparar precios en Paraguay.",
};

const sortOptions: { value: ProductSort; label: string }[] = [
  { value: "name", label: "Nombre" },
  { value: "price_asc", label: "Menor precio" },
  { value: "price_desc", label: "Mayor precio" },
];

const validSorts = sortOptions.map((option) => option.value);

function getSort(params: SearchParams): ProductSort {
  const requestedSort = firstParam(params, "orden") as ProductSort | undefined;
  return requestedSort && validSorts.includes(requestedSort) ? requestedSort : "name";
}

function buildProductsUrl(query: string | undefined, sort: ProductSort) {
  const params = new URLSearchParams();

  if (query) params.set("q", query);
  if (sort !== "name") params.set("orden", sort);

  const nextQuery = params.toString();
  return nextQuery ? `/productos?${nextQuery}` : "/productos";
}

export default async function ProductsPage({ searchParams }: ProductsPageProps) {
  const params = await searchParams;
  const filters: ProductFilters = {
    query: firstParam(params, "q"),
    sort: getSort(params),
  };
  const products = await searchProducts(filters);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-6 lg:px-8">
      <section className="rounded-lg border border-stone-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-bold uppercase text-emerald-700">
              Catalogo real
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-normal text-stone-950">
              Productos para comparar
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-500">
              Explorá productos cargados desde Supabase con precio mínimo,
              cantidad de ofertas y tiendas disponibles.
            </p>
          </div>

          <form action="/productos" className="flex w-full flex-col gap-2 sm:flex-row lg:max-w-xl">
            <label className="sr-only" htmlFor="catalog-search">
              Buscar producto
            </label>
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"
                size={18}
                aria-hidden="true"
              />
              <input
                id="catalog-search"
                type="search"
                name="q"
                defaultValue={filters.query}
                placeholder="Buscar por nombre, marca o categoria"
                className="h-11 w-full rounded-md border border-stone-200 bg-white pl-10 pr-3 text-sm text-stone-950 outline-none transition placeholder:text-stone-400 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
              />
            </div>
            <button
              type="submit"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 text-sm font-semibold text-white transition hover:bg-emerald-600 focus:outline-none focus:ring-4 focus:ring-emerald-100"
            >
              <Search size={17} aria-hidden="true" />
              Buscar
            </button>
          </form>
        </div>

        <div className="mt-4 flex flex-col gap-3 border-t border-stone-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-medium text-stone-500">
            {products.length}{" "}
            {products.length === 1 ? "producto encontrado" : "productos encontrados"}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-stone-500">
              <ArrowDownUp size={14} aria-hidden="true" />
              Orden
            </span>
            {sortOptions.map((option) => (
              <Link
                key={option.value}
                href={buildProductsUrl(filters.query, option.value)}
                className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                  filters.sort === option.value
                    ? "border-emerald-800 bg-emerald-800 text-white"
                    : "border-stone-200 bg-stone-50 text-stone-700 hover:border-emerald-300 hover:text-emerald-700"
                }`}
              >
                {option.label}
              </Link>
            ))}
          </div>
        </div>
      </section>

      {products.length > 0 ? (
        <section className="mt-5 grid auto-rows-fr gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {products.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </section>
      ) : (
        <section className="mt-5 rounded-lg border border-dashed border-stone-300 bg-white p-10 text-center">
          <h2 className="text-lg font-bold text-stone-950">
            No encontramos productos para esa busqueda.
          </h2>
          <p className="mt-2 text-sm text-stone-500">
            Probá con otro nombre, marca o modelo.
          </p>
          <Link
            href="/productos"
            className="mt-5 inline-flex rounded-md border border-stone-200 px-4 py-2 text-sm font-semibold text-stone-700 transition hover:border-emerald-300 hover:text-emerald-700"
          >
            Ver todo el catalogo
          </Link>
        </section>
      )}
    </div>
  );
}
