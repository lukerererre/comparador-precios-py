import { NextResponse } from "next/server";

import {
  publicBrandSelect,
  publicCategorySelect,
  publicOfferSelect,
  publicProductSelect,
  publicStoreSelect,
} from "@/lib/data";
import { serializeSupabaseError } from "@/lib/supabase/diagnostics";
import {
  getSupabasePublicClient,
  getSupabasePublicEnvStatus,
} from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

const checks = [
  {
    table: "products",
    select: publicProductSelect,
    filters: [{ column: "offers.is_active", value: true }],
  },
  {
    table: "stores",
    select: publicStoreSelect,
    filters: [{ column: "is_active", value: true }],
  },
  { table: "categories", select: publicCategorySelect, filters: [] },
  { table: "brands", select: publicBrandSelect, filters: [] },
  { table: "offers", select: publicOfferSelect, filters: [] },
] as const;

async function runReadOnlyCheck(
  supabase: NonNullable<ReturnType<typeof getSupabasePublicClient>>,
  check: (typeof checks)[number],
) {
  let query = supabase.from(check.table).select(check.select).limit(1);

  for (const filter of check.filters ?? []) {
    query = query.eq(filter.column, filter.value);
  }

  const { data, error } = await query;
  const rowCount = Array.isArray(data) ? data.length : data ? 1 : 0;

  return {
    ok: !error,
    table: check.table,
    rowCount,
    error: error ? serializeSupabaseError(error) : null,
    query: {
      table: check.table,
      select: check.select,
      filters:
        check.filters?.map((filter) => `${filter.column}.eq.${String(filter.value)}`) ??
        [],
      limit: 1,
    },
  };
}

export async function GET() {
  const envStatus = getSupabasePublicEnvStatus();
  const supabase = getSupabasePublicClient();

  if (!supabase) {
    return NextResponse.json({
      ok: false,
      envStatus,
      tables: Object.fromEntries(
        checks.map((check) => [
          check.table,
          {
            ok: false,
            rowCount: 0,
            error: {
              message: "Supabase public client is not configured.",
              code: null,
              details: null,
              hint: null,
              status: null,
            },
            query: {
              table: check.table,
              select: check.select,
              filters: [],
              limit: 1,
            },
          },
        ]),
      ),
    });
  }

  const results = await Promise.all(
    checks.map((check) => runReadOnlyCheck(supabase, check)),
  );
  const tables = Object.fromEntries(
    results.map((result) => [result.table, result]),
  );

  return NextResponse.json({
    ok: results.every((result) => result.ok),
    envStatus,
    tables,
  });
}
