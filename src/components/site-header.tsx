import Link from "next/link";

import { Logo } from "@/components/logo";

const navItems = [
  { href: "/", label: "Inicio", className: "hidden sm:inline-flex" },
  { href: "/buscar", label: "Buscar", className: "" },
  { href: "/productos", label: "Productos", className: "" },
  { href: "/tiendas", label: "Tiendas", className: "hidden sm:inline-flex" },
  { href: "/#categorias", label: "Categorías", className: "hidden sm:inline-flex" },
];

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-20 border-b border-stone-200 bg-white/90 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Logo />
        <nav className="flex items-center gap-0.5 sm:gap-1">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`rounded-full px-3 py-2 text-sm font-semibold text-stone-600 transition hover:bg-stone-100 hover:text-stone-950 sm:px-4 ${item.className}`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
