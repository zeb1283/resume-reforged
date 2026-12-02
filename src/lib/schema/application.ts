import { z } from "zod";

/**
 * The application lifecycle, in pipeline order. The stored `status` column is
 * free text (Postgres-portable), so this list is the single source of truth for
 * the status picker, the by-status dashboard view, and server-side validation.
 *
 * "finalized" is auto-set from draft by the Finalize action
 * (lib/render/finalize.ts) when a resume is locked to a PDF; re-finalizing a
 * later status leaves it alone. The user advances the rest by hand.
 */
export const APPLICATION_STATUSES = [
  "draft",
  "finalized",
  "applied",
  "interviewing",
  "offer",
  "rejected",
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const applicationStatusSchema = z.enum(APPLICATION_STATUSES);

/** The status new applications start in (mirrors the DB column default). */
export const DEFAULT_APPLICATION_STATUS: ApplicationStatus = "draft";

export function isApplicationStatus(value: string): value is ApplicationStatus {
  return (APPLICATION_STATUSES as readonly string[]).includes(value);
}
