import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * "<company>-<title>.pdf" for the preview download (M15). Display names are
 * free-form, so characters that are path separators or forbidden in common
 * filesystems are replaced; spaces and case are kept.
 */
export function pdfDownloadName(...parts: string[]): string {
  return `${parts.join("-").replace(/[\\/:*?"<>|]/g, "-")}.pdf`;
}
