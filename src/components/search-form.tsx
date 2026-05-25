import { Search } from "lucide-react";

type SearchFormProps = {
  defaultQuery?: string;
  compact?: boolean;
  hero?: boolean;
};

export function SearchForm({
  defaultQuery = "",
  compact = false,
  hero = false,
}: SearchFormProps) {
  const formClass = hero
    ? "flex w-full flex-col gap-3 rounded-lg border border-white/15 bg-white p-2 shadow-2xl shadow-stone-950/20 sm:flex-row"
    : compact
      ? "flex w-full flex-col gap-2 sm:flex-row"
      : "flex w-full flex-col gap-3 rounded-lg border border-stone-200 bg-white p-2 shadow-sm sm:flex-row";
  const inputClass = hero
    ? "h-14 w-full rounded-md border border-stone-200 bg-white pl-12 pr-4 text-base font-medium text-stone-950 outline-none transition placeholder:text-stone-400 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 sm:h-16"
    : "h-12 w-full rounded-md border border-stone-200 bg-white pl-12 pr-4 text-base text-stone-950 outline-none transition placeholder:text-stone-400 focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100";
  const buttonClass = hero
    ? "inline-flex h-14 items-center justify-center gap-2 rounded-md bg-emerald-500 px-6 text-sm font-bold text-stone-950 transition hover:bg-emerald-400 focus:outline-none focus:ring-4 focus:ring-emerald-200 sm:h-16"
    : "inline-flex h-12 items-center justify-center gap-2 rounded-md bg-emerald-600 px-5 text-sm font-semibold text-white transition hover:bg-emerald-700 focus:outline-none focus:ring-4 focus:ring-emerald-100";
  const inputId = compact ? "search-compact" : hero ? "search-hero" : "search";

  return (
    <form action="/buscar" method="get" className={formClass}>
      <label className="sr-only" htmlFor={inputId}>
        Buscar producto
      </label>
      <div className="relative min-w-0 flex-1">
        <Search
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-stone-400"
          size={20}
          aria-hidden="true"
        />
        <input
          id={inputId}
          type="search"
          name="q"
          defaultValue={defaultQuery}
          placeholder="Buscar iPhone, PS5, notebook, auriculares..."
          className={inputClass}
        />
      </div>
      <button type="submit" className={buttonClass}>
        <Search size={18} aria-hidden="true" />
        Buscar
      </button>
    </form>
  );
}
