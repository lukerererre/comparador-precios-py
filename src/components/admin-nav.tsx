import Link from "next/link";
import { Boxes, LayoutDashboard, Store, Tag } from "lucide-react";

const adminItems = [
  { href: "/admin", label: "Panel", icon: LayoutDashboard },
  { href: "/admin/stores", label: "Tiendas", icon: Store },
  { href: "/admin/products", label: "Productos", icon: Boxes },
  { href: "/admin/offers", label: "Ofertas", icon: Tag },
];

export function AdminNav() {
  return (
    <nav className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      {adminItems.map((item) => {
        const Icon = item.icon;

        return (
          <Link
            key={item.href}
            href={item.href}
            className="inline-flex items-center justify-center gap-2 rounded-md border border-stone-200 bg-white px-3 py-2 text-sm font-semibold text-stone-700 transition hover:border-emerald-200 hover:text-emerald-700 sm:justify-start"
          >
            <Icon size={16} aria-hidden="true" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
