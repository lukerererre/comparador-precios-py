/* eslint-disable @next/next/no-img-element */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BadgeCheck, ChevronLeft, ImageIcon, Store } from "lucide-react";

import { OfferTable } from "@/components/offer-table";
import { getProductBySlug } from "@/lib/data";
import { firstParam, formatPrice, getLowestOffer } from "@/lib/format";
import type { OfferSort, SearchParams } from "@/lib/types";

type ProductPageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
};

export const dynamic = "force-dynamic";

const validSorts: OfferSort[] = ["price_asc", "price_desc", "trusted"];

export async function generateMetadata({
  params,
}: Pick<ProductPageProps, "params">): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProductBySlug(slug);

  if (!product) {
    return {
      title: "Producto no encontrado | PreciosParaguay",
      description: "No encontramos ese producto en el catalogo de PreciosParaguay.",
    };
  }

  const lowestOffer = getLowestOffer(product);
  const descriptor = [product.brand?.name, product.category?.name]
    .filter(Boolean)
    .join(" · ");
  const priceText = lowestOffer
    ? ` desde ${formatPrice(lowestOffer.price, lowestOffer.currency)}`
    : "";

  return {
    title: `${product.name} | PreciosParaguay`,
    description: `Compará ${product.name}${priceText} en tiendas de Paraguay.${
      descriptor ? ` ${descriptor}.` : ""
    }`,
  };
}

export default async function ProductPage({ params, searchParams }: ProductPageProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const product = await getProductBySlug(slug);

  if (!product) {
    notFound();
  }

  const requestedSort = firstParam(query, "orden") as OfferSort | undefined;
  const currentSort = requestedSort && validSorts.includes(requestedSort)
    ? requestedSort
    : "price_asc";
  const lowestOffer = getLowestOffer(product);
  const offers = product.offers ?? [];
  const storeCount = new Set(offers.map((offer) => offer.storeId)).size;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      <Link
        href="/buscar"
        className="inline-flex items-center gap-2 text-sm font-bold text-stone-600 hover:text-emerald-700"
      >
        <ChevronLeft size={17} aria-hidden="true" />
        Volver a resultados
      </Link>

      <section className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
        <div className="overflow-hidden rounded-lg border border-stone-200 bg-white shadow-sm">
          {product.imageUrl ? (
            <img
              src={product.imageUrl}
              alt={product.name}
              className="aspect-[4/3] w-full object-cover"
            />
          ) : (
            <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-stone-100 via-white to-emerald-50 text-stone-400">
              <ImageIcon size={42} aria-hidden="true" />
              <span className="text-sm font-semibold text-stone-500">Sin imagen disponible</span>
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 text-sm font-black uppercase text-emerald-700">
              <span>{product.category?.name}</span>
              <span aria-hidden="true">/</span>
              <span>{product.brand?.name}</span>
            </div>
            <h1 className="text-3xl font-extrabold leading-tight tracking-normal text-stone-950 sm:text-4xl">
              {product.name}
            </h1>
            {product.description ? (
              <p className="max-w-2xl text-base leading-7 text-stone-600">
                {product.description}
              </p>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-stone-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-bold uppercase text-stone-500">Mejor precio</p>
              <p className="mt-2 text-2xl font-extrabold text-stone-950">
                {lowestOffer
                  ? formatPrice(lowestOffer.price, lowestOffer.currency)
                  : "Sin precio"}
              </p>
            </div>
            <div className="rounded-lg border border-emerald-100 bg-emerald-50 p-4">
              <p className="text-xs font-bold uppercase text-emerald-800">
                Tiendas comparadas
              </p>
              <p className="mt-2 flex items-center gap-2 text-2xl font-extrabold text-stone-950">
                <Store size={22} aria-hidden="true" />
                {storeCount}
              </p>
              <p className="mt-1 text-xs font-bold text-emerald-800">
                {storeCount === 1 ? "tienda" : "tiendas"} / {offers.length}{" "}
                {offers.length === 1 ? "oferta" : "ofertas"}
              </p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
              <p className="flex items-center gap-1 text-xs font-black uppercase text-emerald-800">
                <BadgeCheck size={14} aria-hidden="true" />
                Aviso
              </p>
              <p className="mt-2 text-sm font-semibold leading-5 text-emerald-900">
                El precio debe confirmarse en la tienda original antes de comprar.
              </p>
            </div>
          </div>
        </div>
      </section>

      {offers.length > 0 ? (
        <OfferTable offers={offers} currentSort={currentSort} productSlug={product.slug} />
      ) : (
        <section className="rounded-lg border border-dashed border-stone-300 bg-white p-8 text-center">
          <h2 className="text-lg font-bold text-stone-950">
            Este producto no tiene ofertas activas.
          </h2>
          <p className="mt-2 text-sm leading-6 text-stone-500">
            Puede que la tienda haya pausado la oferta o que todavía falte cargar un
            precio vigente para comparar.
          </p>
          <Link
            href="/productos"
            className="mt-5 inline-flex rounded-md border border-stone-200 px-4 py-2 text-sm font-semibold text-stone-700 transition hover:border-emerald-300 hover:text-emerald-700"
          >
            Ver otros productos
          </Link>
        </section>
      )}
    </div>
  );
}
