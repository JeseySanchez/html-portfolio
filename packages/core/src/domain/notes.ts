import { z } from 'zod';

// Notes and bookmarks (F13). Pure: shared by services, the lesson renderer and the browser.

export const NOTE_BODY_MAX = 20_000;
export const NOTE_QUOTE_MAX = 1000;
/** Notes on one lesson; the database also caps notes per learner. */
export const NOTES_PER_LESSON = 200;
export const NOTES_PAGE_SIZE = 50;

/**
 * The id a lesson heading gets, so a note or bookmark can point back to it: lowercase ASCII words
 * joined by hyphens ("Mean & median (part 2)" → "mean-median-part-2"). Repeated headings get "-2",
 * "-3"… from `HeadingSlugger`.
 */
export function slugifyHeading(text: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
  return `s-${slug || 'section'}`;
}

export class HeadingSlugger {
  private seen = new Map<string, number>();
  slug(text: string) {
    const base = slugifyHeading(text);
    const n = (this.seen.get(base) ?? 0) + 1;
    this.seen.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  }
}

const SECTION_ID = /^[a-z0-9-]{1,120}$/;
const optionalText = (max: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v ?? '').replace(/\s+/g, ' ').trim())
    .pipe(z.string().max(max, `Keep it under ${max} characters.`))
    .transform((v) => (v === '' ? null : v));

const section = {
  sectionId: z
    .string()
    .optional()
    .transform((v) => (v && SECTION_ID.test(v) ? v : null)),
  sectionTitle: z
    .string()
    .optional()
    .transform((v) => {
      const t = (v ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
      return t === '' ? null : t;
    }),
};

const body = z
  .string({ error: 'Write something first.' })
  .transform((v) => v.replace(/\r\n?/g, '\n').trim())
  .pipe(z.string().min(1, 'Write something first.').max(NOTE_BODY_MAX, `Keep a note under ${NOTE_BODY_MAX.toLocaleString('en')} characters.`));

export const noteInputSchema = z.object({ body, quote: optionalText(NOTE_QUOTE_MAX), ...section });
export const noteUpdateSchema = z.object({ body });
export const bookmarkInputSchema = z.object(section);
export type NoteInput = z.infer<typeof noteInputSchema>;
