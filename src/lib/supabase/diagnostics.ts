import { getSupabasePublicEnvStatus } from "@/lib/supabase/server";

type SupabaseErrorLike = {
  message?: unknown;
  code?: unknown;
  details?: unknown;
  hint?: unknown;
  status?: unknown;
  statusCode?: unknown;
};

export function serializeSupabaseError(error: unknown) {
  const value = error as SupabaseErrorLike | null;

  return {
    message: typeof value?.message === "string" ? value.message : String(error),
    code: typeof value?.code === "string" ? value.code : null,
    details: typeof value?.details === "string" ? value.details : null,
    hint: typeof value?.hint === "string" ? value.hint : null,
    status:
      typeof value?.status === "number" || typeof value?.status === "string"
        ? value.status
        : typeof value?.statusCode === "number" || typeof value?.statusCode === "string"
          ? value.statusCode
          : null,
  };
}

export function logSupabaseReadError({
  functionName,
  table,
  error,
  query,
}: {
  functionName: string;
  table: string;
  error: unknown;
  query: Record<string, unknown>;
}) {
  console.error(
    "[supabase-public-read-error]",
    JSON.stringify(
      {
        functionName,
        table,
        error: serializeSupabaseError(error),
        envStatus: getSupabasePublicEnvStatus(),
        query,
      },
      null,
      2,
    ),
  );
}
