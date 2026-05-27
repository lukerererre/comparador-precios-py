import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  Cable,
  Gamepad2,
  Headphones,
  Laptop,
  Search,
  Smartphone,
  Sparkles,
  Tablet,
  Tag,
  Watch,
} from "lucide-react";

import { ProductCard } from "@/components/product-card";
import { SearchForm } from "@/components/search-form";
import { getBrands, getCategories, getPopularProducts, getStores } from "@/lib/data";
import { formatPrice, getLowestOffer } from "@/lib/format";

const categoryIcons = {
  smartphone: Smartphone,
  laptop: Laptop,
  headphones: Headphones,
  watch: Watch,
  gamepad: Gamepad2,
  tablet: Tablet,
  cable: Cable,
};

const popularSearches = [
  "iPhone",
  "Samsung",
  "PS5",
  "Notebook",
  "JBL",
  "Xiaomi",
  "Smartwatch",
];

export const dynamic = "force-dynamic";

export default async function Home() {
  const [popularProducts, categories, stores, brands] = await Promise.all([
    getPopularProducts(),
    getCategories(),
    getStores(),
    getBrands(),
  ]);
  const comparisonNames = [
    ...stores.map((store) => store.name),
    ...brands.map((brand) => brand.name),
  ]
    .filter(Boolean)
    .slice(0, 12);

  return (
    <div className="pb-14">
      <section className="relative overflow-hidden bg-[linear-gradient(135deg,#0c0f0d_0%,#111815_46%,#18201b_100%)] text-white">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.14]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,.12) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.1) 1px, transparent 1px)",
            backgroundSize: "42px 42px",
          }}
          aria-hidden="true"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-emerald-950/20 to-transparent" />

        <div className="relative mx-auto grid w-full max-w-7xl gap-8 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[minmax(0,1fr)_360px] lg:px-8">
          <div className="min-w-0 space-y-7 lg:space-y-6">
            <div className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-2 text-sm font-bold text-emerald-200">
              <Search size={16} aria-hidden="true" />
              Tecnología y precios en Paraguay
            </div>

            <div className="space-y-4">
              <h1 className="max-w-4xl text-4xl font-extrabold leading-tight tracking-normal text-white sm:text-5xl lg:text-6xl">
                Compará precios de tecnología en Paraguay
              </h1>
              <p className="max-w-3xl text-base leading-7 text-stone-300 sm:text-lg">
                Buscá celulares, notebooks, consolas, auriculares y accesorios
                para encontrar el mejor precio entre tiendas del país.
              </p>
            </div>

            <div className="max-w-4xl space-y-4">
              <SearchForm hero />
              <div className="flex flex-wrap gap-2">
                {popularSearches.map((search) => (
                  <Link
                    key={search}
                    href={`/buscar?q=${encodeURIComponent(search)}`}
                    className="rounded-full border border-white/15 bg-white/10 px-3 py-2 text-sm font-bold text-stone-100 transition hover:border-emerald-300 hover:bg-emerald-300 hover:text-stone-950"
                  >
                    {search}
                  </Link>
                ))}
              </div>
              <p className="text-sm font-semibold text-stone-300">
                Precios referenciales · Links directos a la oferta · Confirmá
                siempre en la tienda original
              </p>
            </div>
          </div>

          <div className="hidden rounded-lg border border-white/10 bg-white/[0.055] p-4 shadow-2xl shadow-black/20 backdrop-blur lg:block lg:self-center">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <p className="text-sm font-bold text-emerald-200">
                  Comparaciones destacadas
                </p>
                <p className="mt-1 text-xs text-stone-400">
                  Productos listos para comparar
                </p>
              </div>
              <span className="rounded-full bg-emerald-300 px-3 py-1 text-xs font-bold text-stone-950">
                Tech
              </span>
            </div>
            <div className="mt-3">
              {popularProducts.slice(0, 4).map((product) => {
                const lowestOffer = getLowestOffer(product);
                const offerCount = product.offers?.length ?? 0;

                return (
                  <Link
                    key={product.id}
                    href={`/productos/${product.slug}`}
                    className="group flex items-center justify-between gap-3 border-b border-white/10 px-1 py-2.5 transition last:border-b-0 hover:text-emerald-200"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-white">
                        {product.name}
                      </p>
                      <p className="mt-1 text-xs text-stone-400">
                        {lowestOffer
                          ? `desde ${formatPrice(lowestOffer.price, lowestOffer.currency)}`
                          : "sin precio"}{" "}
                        · {offerCount} {offerCount === 1 ? "tienda" : "tiendas"}
                      </p>
                    </div>
                    <ArrowRight
                      size={17}
                      className="shrink-0 text-stone-500 transition group-hover:text-emerald-300"
                      aria-hidden="true"
                    />
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto w-full max-w-7xl space-y-5 px-4 pt-10 sm:px-6 lg:px-8">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-sm font-bold uppercase text-emerald-700">
              <Sparkles size={16} aria-hidden="true" />
              Comparaciones populares
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-normal text-stone-950">
              Productos destacados para comparar
            </h2>
            <p className="mt-1 text-sm leading-6 text-stone-500">
              Explorá productos populares y compará precios entre tiendas de
              Paraguay.
            </p>
          </div>
          <Link
            href="/productos"
            className="hidden items-center gap-2 rounded-full border border-stone-200 bg-white px-4 py-2.5 text-sm font-semibold text-stone-700 transition hover:border-emerald-300 hover:text-emerald-700 sm:inline-flex"
          >
            Ver productos
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {popularProducts.slice(0, 4).map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      </section>

      <section
        id="categorias"
        className="mx-auto w-full max-w-7xl space-y-5 px-4 pt-12 sm:px-6 lg:px-8"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="flex items-center gap-2 text-sm font-bold uppercase text-emerald-700">
              <Tag size={16} aria-hidden="true" />
              Categorías destacadas
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-normal text-stone-950">
              Buscá por categoría
            </h2>
          </div>
          <p className="max-w-xl text-sm leading-6 text-stone-500">
            Atajos para comparar rápido celulares, notebooks, consolas,
            auriculares y accesorios.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-7">
          {categories.map((category) => {
            const Icon =
              categoryIcons[category.iconName as keyof typeof categoryIcons] ?? Cable;

            return (
              <Link
                key={category.id}
                href={`/buscar?categoria=${category.slug}`}
                className="group flex min-h-36 flex-col justify-between rounded-lg border border-stone-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-lg hover:shadow-stone-200/80"
              >
                <span className="flex size-11 items-center justify-center rounded-md bg-emerald-950 text-emerald-200 transition group-hover:bg-emerald-700 group-hover:text-white">
                  <Icon size={21} aria-hidden="true" />
                </span>
                <div>
                  <h3 className="mt-4 text-sm font-semibold text-stone-950">
                    {category.name}
                  </h3>
                  <p className="mt-1 text-xs font-bold text-emerald-700">
                    Ver ofertas
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="mx-auto w-full max-w-7xl px-4 pt-12 sm:px-6 lg:px-8">
        <div className="rounded-lg border border-stone-200 bg-white px-5 py-6 shadow-sm sm:px-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="flex items-center gap-2 text-sm font-bold uppercase text-emerald-700">
                <BadgeCheck size={16} aria-hidden="true" />
                Tiendas y marcas para comparar
              </p>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-500">
                Tiendas y marcas incluidas como referencia para comparar precios.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 lg:max-w-2xl lg:justify-end">
              {comparisonNames.map((name) => (
                <span
                  key={name}
                  className="rounded-full border border-stone-200 bg-stone-50 px-3 py-2 text-sm font-bold text-stone-700"
                >
                  {name}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
