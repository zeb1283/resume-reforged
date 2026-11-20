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
  /** Free text printed as written, e.g. "Active TS/SCI with CI Poly". */
  clearance: z.string().min(1).optional(),
  /** Free text printed as written, e.g. "U.S. Citizen". */
  citizenship: z.string().min(1).optional(),
  links: z.array(linkSchema).default([]),
});

export const skillGroupSchema = z.strictObject({
  name: z.string().min(1),
  keywords: z.array(z.string().min(1)).min(1),
});

// Education is a record of facts, not tailorable accomplishments: it carries
// string lists (no bullets, no ids, no provenance) guarded only by the system
// prompt. Identical in source material and resumes, so defined once here.
export const educationSchema = z.strictObject({
  school: z.string().min(1),
  degree: z.string().min(1).optional(),
  location: z.string().min(1).optional(),
  start: z.string().min(1).optional(),
  end: z.string().min(1).optional(),
  gpa: z.string().min(1).optional(),
  honors: z.array(z.string().min(1)).default([]),
  coursework: z.array(z.string().min(1)).default([]),
  activities: z.array(z.string().min(1)).default([]),
});

export type Link = z.infer<typeof linkSchema>;
export type Basics = z.infer<typeof basicsSchema>;
export type SkillGroup = z.infer<typeof skillGroupSchema>;
export type Education = z.infer<typeof educationSchema>;
