import Link from "next/link";
import { ChevronDown, SlidersHorizontal, X } from "lucide-react";

import type { Brand, Category, ProductFilters, Store } from "@/lib/types";

type FilterFormProps = {
  filters: ProductFilters;
  categories: Category[];
  brands: Brand[];
  stores: Store[];
};

type SelectOption = {
  value: string;
  label: string;
};

function SelectField({
  label,
  name,
  defaultValue,
  options,
}: {
  label: string;
  name: string;
  defaultValue?: string;
  options: SelectOption[];
}) {
  return (
    <label className="block space-y-2 text-sm font-bold text-stone-700">
      <span>{label}</span>
      <span className="relative block">
        <select
          name={name}
          defaultValue={defaultValue ?? ""}
          className="h-11 w-full appearance-none rounded-md border border-stone-200 bg-white px-3 pr-10 text-sm font-semibold text-stone-950 shadow-[inset_0_1px_0_rgba(255,255,255,.8)] outline-none transition hover:border-stone-300 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
        >
          {options.map((option) => (
            <option key={`${name}-${option.value}`} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown
          size={16}
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-stone-500"
          aria-hidden="true"
        />
      </span>
    </label>
  );
}

export function FilterForm({ filters, categories, brands, stores }: FilterFormProps) {
  return (
    <form
      action="/buscar"
      method="get"
      className="space-y-5 rounded-lg border border-stone-200 bg-white p-4 shadow-sm"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-md bg-emerald-800 text-white">
            <SlidersHorizontal size={18} aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-stone-950">Filtros</h2>
            <p className="text-xs text-stone-500">Ajustá la comparación</p>
          </div>
        </div>
        <Link
          href="/buscar"
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-bold text-stone-500 hover:bg-stone-100 hover:text-emerald-700"
        >
          <X size={14} aria-hidden="true" />
          Limpiar
        </Link>
      </div>

      <input type="hidden" name="q" value={filters.query ?? ""} />
      <input type="hidden" name="orden" value={filters.sort ?? "relevance"} />

      <SelectField
        label="Categoría"
        name="categoria"
        defaultValue={filters.category}
        options={[
          { value: "", label: "Todas las categorías" },
          ...categories.map((category) => ({
            value: category.slug,
            label: category.name,
          })),
        ]}
      />

      <SelectField
        label="Marca"
        name="marca"
        defaultValue={filters.brand}
        options={[
          { value: "", label: "Todas las marcas" },
          ...brands.map((brand) => ({
            value: brand.slug,
            label: brand.name,
          })),
        ]}
      />

      <SelectField
        label="Tienda"
        name="tienda"
        defaultValue={filters.store}
        options={[
          { value: "", label: "Todas las tiendas" },
          ...stores.map((store) => ({
            value: store.slug,
            label: store.name,
          })),
        ]}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        <label className="block space-y-2 text-sm font-bold text-stone-700">
          <span>Precio mínimo (Gs.)</span>
          <input
            type="number"
            name="min"
            min="0"
            step="10000"
            inputMode="numeric"
            placeholder="Ej. 500000"
            defaultValue={filters.min ?? ""}
            className="h-11 w-full rounded-md border border-stone-200 bg-white px-3 text-sm font-semibold text-stone-950 outline-none transition placeholder:text-stone-400 hover:border-stone-300 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
          />
        </label>
        <label className="block space-y-2 text-sm font-bold text-stone-700">
          <span>Precio máximo (Gs.)</span>
          <input
            type="number"
            name="max"
            min="0"
            step="10000"
            inputMode="numeric"
            placeholder="Ej. 5000000"
            defaultValue={filters.max ?? ""}
            className="h-11 w-full rounded-md border border-stone-200 bg-white px-3 text-sm font-semibold text-stone-950 outline-none transition placeholder:text-stone-400 hover:border-stone-300 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
          />
        </label>
      </div>

      <button
        type="submit"
        className="flex h-11 w-full items-center justify-center gap-2 rounded-md bg-emerald-800 px-4 text-sm font-bold text-white transition hover:bg-emerald-700 focus:outline-none focus:ring-4 focus:ring-emerald-100"
      >
        <SlidersHorizontal size={16} aria-hidden="true" />
        Aplicar filtros
      </button>
    </form>
  );
}
