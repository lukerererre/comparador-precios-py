import { Database } from "lucide-react";

import {
  isSupabaseAdminConfigured,
  isSupabaseConfigured,
} from "@/lib/supabase/server";

export function AdminDataMode() {
  const supabaseReady = isSupabaseConfigured();
  const adminReady = isSupabaseAdminConfigured();

  return (
    <div
      className={`rounded-lg border p-4 ${
        supabaseReady
          ? "border-emerald-200 bg-emerald-50"
          : "border-amber-200 bg-amber-50"
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Database
            size={20}
            className={supabaseReady ? "text-emerald-700" : "text-amber-700"}
            aria-hidden="true"
          />
          <div>
            <p className="text-sm font-semibold text-stone-950">
              {supabaseReady ? "Supabase conectado" : "Modo demo activo"}
            </p>
            <p className="text-sm text-stone-600">
              Lectura {supabaseReady ? "desde Supabase" : "con datos locales"} ·
              escritura {adminReady ? "habilitada" : "deshabilitada"}
            </p>
          </div>
        </div>
        {!adminReady ? (
          <span className="w-fit max-w-full rounded-md bg-white px-3 py-2 text-xs font-semibold text-stone-700 break-words">
            Falta configurar la clave de servidor para guardar cambios
          </span>
        ) : null}
      </div>
    </div>
  );
}
