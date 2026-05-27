import Link from "next/link";
import { ArrowDownUp, ExternalLink } from "lucide-react";

import { StoreLogo } from "@/components/store-logo";
import { TrustBadge } from "@/components/trust-badge";
import { formatPrice, sortOffers } from "@/lib/format";
import type { Offer, OfferSort } from "@/lib/types";

type OfferTableProps = {
  offers: Offer[];
  currentSort: OfferSort;
  productSlug: string;
};

const sortOptions: { value: OfferSort; label: string }[] = [
  { value: "price_asc", label: "Menor precio" },
  { value: "price_desc", label: "Mayor precio" },
  { value: "trusted", label: "Más confiable" },
];

export function OfferTable({ offers, currentSort, productSlug }: OfferTableProps) {
  const sortedOffers = sortOffers(offers, currentSort);

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-extrabold tracking-normal text-stone-950">
            Ofertas para comparar
          </h2>
          <p className="text-sm text-stone-500">
            Elegí una tienda y confirmá el precio final en la oferta original.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ArrowDownUp size={16} className="text-stone-500" aria-hidden="true" />
          {sortOptions.map((option) => (
            <Link
              key={option.value}
              href={`/productos/${productSlug}?orden=${option.value}`}
              className={`rounded-full border px-3 py-2 text-xs font-bold transition ${
                currentSort === option.value
                  ? "border-emerald-800 bg-emerald-800 text-white"
                  : "border-stone-200 bg-white text-stone-600 hover:border-emerald-300 hover:text-emerald-700"
              }`}
            >
              {option.label}
            </Link>
          ))}
        </div>
      </div>

      <div className="rounded-lg border border-stone-200 bg-white shadow-sm lg:overflow-hidden">
        <div className="hidden grid-cols-[minmax(220px,1.3fr)_minmax(140px,0.8fr)_minmax(130px,0.7fr)_150px] gap-4 border-b border-stone-200 bg-stone-50 px-4 py-3 text-xs font-bold uppercase text-stone-500 lg:grid">
          <span>Tienda</span>
          <span>Precio</span>
          <span>Confianza</span>
          <span className="text-right">Acción</span>
        </div>
        <div className="space-y-3 p-3 lg:space-y-0 lg:p-0">
          {sortedOffers.map((offer) => (
            <div
              key={offer.id}
              className="grid gap-4 rounded-lg border border-stone-200 bg-white p-4 lg:grid-cols-[minmax(220px,1.3fr)_minmax(140px,0.8fr)_minmax(130px,0.7fr)_150px] lg:items-center lg:rounded-none lg:border-0 lg:border-b lg:px-4 lg:py-4 last:lg:border-b-0"
            >
              <div className="flex items-center gap-3">
                {offer.store ? <StoreLogo store={offer.store} size="sm" /> : null}
                <div className="min-w-0">
                  {offer.store ? (
                    <Link
                      href={`/tiendas/${offer.store.slug}`}
                      className="font-bold text-stone-950 hover:text-emerald-700"
                    >
                      {offer.store.name}
                    </Link>
                  ) : (
                    <span className="font-bold text-stone-950">Tienda</span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 lg:block">
                <p className="text-xs font-bold text-stone-500 lg:hidden">Precio</p>
                <div>
                  <p className="text-xl font-extrabold text-stone-950">
                    {formatPrice(offer.price, offer.currency)}
                  </p>
                  <p className="mt-0.5 text-xs font-bold text-stone-500">
                    {offer.currency}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 lg:block">
                <p className="text-xs font-bold text-stone-500 lg:hidden">Confianza</p>
                {offer.store ? <TrustBadge level={offer.store.trustLevel} /> : null}
              </div>

              <div className="lg:text-right">
                <a
                  href={offer.offerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Ver en tienda: ${offer.store?.name ?? "la tienda"}`}
                  title="Abre el link directo del producto en la tienda"
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-emerald-800 px-4 text-sm font-bold text-white transition hover:bg-emerald-700 focus:outline-none focus:ring-4 focus:ring-emerald-100 lg:w-auto"
                >
                  Ver en tienda
                  <ExternalLink size={15} aria-hidden="true" />
                </a>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
