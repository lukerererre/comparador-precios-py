import { CheckCircle2, AlertCircle } from "lucide-react";

type AdminNoticeProps = {
  success?: string;
  error?: string;
};

export function AdminNotice({ success, error }: AdminNoticeProps) {
  if (!success && !error) {
    return null;
  }

  return (
    <div
      className={`flex items-start gap-3 rounded-lg border p-4 text-sm ${
        error
          ? "border-red-200 bg-red-50 text-red-800"
          : "border-emerald-200 bg-emerald-50 text-emerald-800"
      }`}
    >
      {error ? (
        <AlertCircle className="mt-0.5 shrink-0" size={18} aria-hidden="true" />
      ) : (
        <CheckCircle2 className="mt-0.5 shrink-0" size={18} aria-hidden="true" />
      )}
      <p className="font-medium">{error ?? success}</p>
    </div>
  );
}
