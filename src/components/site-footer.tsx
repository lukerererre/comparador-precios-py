import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t border-stone-200 bg-white">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-4 py-8 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
        <div>
          <p className="text-lg font-black tracking-normal text-stone-950">
            Precios<span className="text-emerald-700">Paraguay</span>
          </p>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-stone-500">
            Precios referenciales. Revisá siempre precio final, disponibilidad
            y condiciones en la tienda original.
          </p>
        </div>
        <div className="flex flex-wrap gap-4 text-sm font-semibold text-stone-600">
          <Link href="/" className="hover:text-stone-950">
            Inicio
          </Link>
          <Link href="/buscar" className="hover:text-stone-950">
            Buscar
          </Link>
          <Link href="/productos" className="hover:text-stone-950">
            Productos
          </Link>
          <Link href="/tiendas" className="hover:text-stone-950">
            Tiendas
          </Link>
          <Link href="/#categorias" className="hover:text-stone-950">
            Categorías
          </Link>
        </div>
      </div>
    </footer>
  );
}
