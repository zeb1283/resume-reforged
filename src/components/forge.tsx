import type { ApplicationStatus } from "@/lib/schema/application";
import { cn } from "@/lib/utils";

/** Border + text + background classes per application status (pipeline tones). */
export const STATUS_TONE: Record<ApplicationStatus, string> = {
  draft: "text-forge-faint border-forge-border-strong bg-forge-inset",
  finalized: "text-forge-orange-badge border-forge-border-orange bg-forge-orange-tint",
  applied: "text-forge-blue border-forge-border-blue bg-forge-blue-tint",
  interviewing: "text-forge-date border-forge-border-purple bg-forge-purple-tint",
  offer: "text-forge-green border-forge-border-green bg-forge-green-tint",
  rejected: "text-forge-red border-forge-border-red bg-forge-red-tint",
};

/** Tone for any stored status string, defaulting to the neutral draft tone. */
export function statusTone(status: string): string {
  return STATUS_TONE[status as ApplicationStatus] ?? STATUS_TONE.draft;
}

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

/** DRAFT / FINALIZED / APPLIED-style status badge in the status's pipeline tone. */
export function StatusPill({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "rounded-full border px-[9px] py-[3px] font-mono text-[9.5px] tracking-[0.1em] uppercase",
        statusTone(status),
      )}
    >
      {status}
    </span>
  );
}
