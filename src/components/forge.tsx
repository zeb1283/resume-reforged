import { cn } from "@/lib/utils";

/** Page title + optional description and right-aligned action, used on the
 *  centered-column pages (dashboard, new application, settings, group). */
export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div>
        <h1 className="text-forge-heading text-xl font-semibold tracking-[-0.01em]">
          {title}
        </h1>
        {description ? (
          <p className="text-forge-faint mt-1.5 max-w-[56ch] text-[13px] leading-[1.55]">
            {description}
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/** FINALIZED / DRAFT / APPLIED-style status badge with handoff colors. */
export function StatusPill({ status }: { status: string }) {
  const s = status.toLowerCase();
  const tone =
    s === "finalized"
      ? "text-forge-orange-badge border-forge-border-orange bg-forge-orange-tint"
      : s === "applied"
        ? "text-forge-green border-forge-border-green bg-forge-green-tint"
        : "text-forge-faint border-forge-border-strong bg-forge-inset";
  return (
    <span
      className={cn(
        "rounded-full border px-[9px] py-[3px] font-mono text-[9.5px] tracking-[0.1em] uppercase",
        tone,
      )}
    >
      {status}
    </span>
  );
}
