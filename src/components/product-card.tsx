/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { ArrowRight, Store } from "lucide-react";

import { formatPrice, getLowestOffer } from "@/lib/format";
import type { Product } from "@/lib/types";

type ProductCardProps = {
  product: Product;
};

export function ProductCard({ product }: ProductCardProps) {
  const lowestOffer = getLowestOffer(product);
  const offerCount = product.offers?.length ?? 0;

  return (
    <article className="group h-full overflow-hidden rounded-lg border border-stone-200 bg-white shadow-sm transition duration-200 hover:-translate-y-1 hover:border-emerald-300 hover:shadow-lg hover:shadow-stone-200/80">
      <Link href={`/productos/${product.slug}`} className="flex h-full flex-col">
        <div className="relative aspect-[4/3] overflow-hidden bg-stone-100">
          <img
            src={product.imageUrl}
            alt={product.name}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
          />
          <div className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-1 text-xs font-bold text-stone-700 shadow-sm">
            {product.category?.name}
          </div>
        </div>
        <div className="flex flex-1 flex-col p-4">
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase text-emerald-700">
              {product.brand?.name}
            </p>
            <h3 className="line-clamp-2 min-h-12 text-base font-semibold leading-6 text-stone-950">
              {product.name}
            </h3>
          </div>

          <div className="mt-auto space-y-4 pt-5">
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-stone-500">Precio desde</p>
                <p className="truncate text-xl font-extrabold text-stone-950">
                  {lowestOffer
                    ? formatPrice(lowestOffer.price, lowestOffer.currency)
                    : "Sin precio"}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1 rounded-full border border-emerald-100 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                <Store size={14} aria-hidden="true" />
                {offerCount} {offerCount === 1 ? "oferta" : "ofertas"}
              </div>
            </div>

            <div className="flex h-11 items-center justify-between rounded-md bg-emerald-800 px-3 text-sm font-semibold text-white transition group-hover:bg-emerald-700">
              Comparar
              <ArrowRight size={16} aria-hidden="true" />
            </div>
          </div>
        </div>
      </Link>
    </article>
  );
}
