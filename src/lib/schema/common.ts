import { z } from "zod";

// Document schemas are strict so typo'd keys (e.g. `bulets:`) surface as
// editor diagnostics instead of being silently ignored.

export const linkSchema = z.strictObject({
  label: z.string().min(1),
  url: z.url(),
});

export const basicsSchema = z.strictObject({
  name: z.string().min(1),
  label: z.string().min(1).optional(),
  email: z.email().optional(),
  phone: z.string().min(1).optional(),
  location: z.string().min(1).optional(),
  links: z.array(linkSchema).default([]),
});

export const skillGroupSchema = z.strictObject({
  name: z.string().min(1),
  keywords: z.array(z.string().min(1)).min(1),
});

export type Link = z.infer<typeof linkSchema>;
export type Basics = z.infer<typeof basicsSchema>;
export type SkillGroup = z.infer<typeof skillGroupSchema>;
