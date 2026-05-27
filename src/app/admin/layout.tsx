import { AdminNav } from "@/components/admin-nav";
import { AdminDataMode } from "@/components/admin-data-mode";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export default function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="space-y-4">
        <div>
          <p className="text-sm font-semibold uppercase text-emerald-700">Admin</p>
          <h1 className="mt-1 text-3xl font-bold text-stone-950">
            Carga manual de precios
          </h1>
        </div>
        <AdminNav />
        <AdminDataMode />
      </div>
      {children}
    </div>
  );
}
