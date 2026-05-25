import Link from "next/link";
import { Pencil, Plus, Search, Trash2 } from "lucide-react";

import {
  createStoreAction,
  deleteStoreAction,
  updateStoreAction,
} from "@/app/admin/actions";
import { AdminNotice } from "@/components/admin-notice";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { SlugFields } from "@/components/slug-fields";
import { StoreLogo } from "@/components/store-logo";
import { TrustBadge } from "@/components/trust-badge";
import { getStores } from "@/lib/data";
import { firstParam } from "@/lib/format";
import { isSupabaseAdminConfigured } from "@/lib/supabase/server";
import type { SearchParams, Store } from "@/lib/types";

type StoresAdminPageProps = {
  searchParams: Promise<SearchParams>;
};

export default async function StoresAdminPage({ searchParams }: StoresAdminPageProps) {
  const [stores, params] = await Promise.all([getStores(), searchParams]);
  const editing = stores.find((store) => store.id === firstParam(params, "edit"));
  const adminReady = isSupabaseAdminConfigured();
  const query = firstParam(params, "q")?.toLowerCase().trim() ?? "";
  const filteredStores = query
    ? stores.filter((store) =>
        [store.name, store.slug, store.websiteUrl ?? ""]
          .join(" ")
          .toLowerCase()
          .includes(query),
      )
    : stores;

  return (
    <div className="space-y-5">
      <AdminNotice
        success={firstParam(params, "success")}
        error={firstParam(params, "error")}
      />

      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <section className="rounded-lg border border-stone-200 bg-white p-5 shadow-sm">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Plus size={18} className="text-emerald-600" aria-hidden="true" />
              <h2 className="font-semibold text-stone-950">
                {editing ? "Editar tienda" : "Crear tienda"}
              </h2>
            </div>
            {editing ? (
              <Link
                href="/admin/stores"
                className="text-xs font-semibold text-stone-500 hover:text-emerald-700"
              >
                Cancelar
              </Link>
            ) : null}
          </div>
          <StoreForm store={editing} disabled={!adminReady} />
        </section>

        <section className="overflow-hidden rounded-lg border border-stone-200 bg-white shadow-sm">
          <div className="space-y-3 border-b border-stone-200 px-5 py-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="font-semibold text-stone-950">
                Tiendas ({filteredStores.length})
              </h2>
              <form action="/admin/stores" className="relative w-full sm:max-w-xs">
                <Search
                  size={16}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"
                  aria-hidden="true"
                />
                <input
                  name="q"
                  defaultValue={query}
                  placeholder="Buscar tienda"
                  className="h-10 w-full rounded-md border border-stone-200 pl-9 pr-3 text-sm outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                />
              </form>
            </div>
          </div>
          <div className="divide-y divide-stone-200">
            {filteredStores.map((store) => (
              <div
                key={store.id}
                className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <StoreLogo store={store} size="sm" />
                  <div className="min-w-0">
                    <p className="font-semibold text-stone-950">{store.name}</p>
                    <p className="truncate text-sm text-stone-500">
                      {store.websiteUrl ?? "Sin sitio cargado"}
                    </p>
                  </div>
                </div>
                <TrustBadge level={store.trustLevel} />
                <div className="flex gap-2">
                  <Link
                    href={`/admin/stores?edit=${store.id}`}
                    className="inline-flex size-10 items-center justify-center rounded-md border border-stone-200 text-stone-700 transition hover:border-emerald-200 hover:text-emerald-700"
                    aria-label={`Editar ${store.name}`}
                  >
                    <Pencil size={16} aria-hidden="true" />
                  </Link>
                  <form action={deleteStoreAction}>
                    <input type="hidden" name="id" value={store.id} />
                    <ConfirmSubmitButton
                      disabled={!adminReady}
                      message={`¿Eliminar la tienda "${store.name}"?`}
                      className="inline-flex size-10 items-center justify-center rounded-md border border-stone-200 text-stone-700 transition hover:border-red-200 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
                      aria-label={`Eliminar ${store.name}`}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </ConfirmSubmitButton>
                  </form>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function StoreForm({ store, disabled }: { store?: Store; disabled: boolean }) {
  const disabledReason = disabled
    ? "Configura la clave de servidor para guardar tiendas."
    : null;

  return (
    <form action={store ? updateStoreAction : createStoreAction} className="space-y-4">
      {store ? <input type="hidden" name="id" value={store.id} /> : null}
      <SlugFields
        defaultName={store?.name}
        defaultSlug={store?.slug}
        disabled={disabled}
      />
      <label className="block space-y-2 text-sm font-medium text-stone-700">
        <span>Logo URL</span>
        <input
          name="logo_url"
          type="url"
          defaultValue={store?.logoUrl ?? ""}
          disabled={disabled}
          placeholder="https://..."
          className="h-11 w-full rounded-md border border-stone-200 px-3 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:bg-stone-100"
        />
      </label>
      <label className="block space-y-2 text-sm font-medium text-stone-700">
        <span>Link tienda</span>
        <input
          name="website_url"
          type="url"
          defaultValue={store?.websiteUrl ?? ""}
          disabled={disabled}
          placeholder="https://..."
          className="h-11 w-full rounded-md border border-stone-200 px-3 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:bg-stone-100"
        />
      </label>
      <label className="block space-y-2 text-sm font-medium text-stone-700">
        <span>Nivel de confianza</span>
        <select
          name="trust_level"
          defaultValue={store?.trustLevel ?? "sin_verificar"}
          disabled={disabled}
          required
          className="h-11 w-full rounded-md border border-stone-200 bg-white px-3 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 disabled:bg-stone-100"
        >
          <option value="alta">Alta</option>
          <option value="media">Media</option>
          <option value="sin_verificar">Sin verificar</option>
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm font-medium text-stone-700">
        <input
          name="is_active"
          type="checkbox"
          defaultChecked={store?.isActive ?? true}
          disabled={disabled}
          className="size-4 rounded border-stone-300 text-emerald-600"
        />
        Activa
      </label>
      {disabledReason ? (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
          {disabledReason}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={disabled}
        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-stone-300"
      >
        <Plus size={16} aria-hidden="true" />
        {store ? "Guardar cambios" : "Crear tienda"}
      </button>
    </form>
  );
}
