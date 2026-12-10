import { describe, expect, it } from 'vitest';
import { bookmarkInputSchema, HeadingSlugger, noteInputSchema, slugifyHeading } from '../src/domain';
import { decodeCursor, encodeCursor } from '../src/services/notes';

describe('heading slugs', () => {
  it('makes stable ASCII ids that match the database check', () => {
    expect(slugifyHeading('Mean & median (part 2)')).toBe('s-mean-median-part-2');
    expect(slugifyHeading('Café crème')).toBe('s-cafe-creme');
    expect(slugifyHeading('∑ ∫')).toBe('s-section');
    expect(slugifyHeading('x'.repeat(300))).toMatch(/^[a-z0-9-]{1,120}$/);
  });

  it('numbers repeated headings', () => {
    const s = new HeadingSlugger();
    expect([s.slug('Example'), s.slug('Example'), s.slug('Summary'), s.slug('Example')]).toEqual(['s-example', 's-example-2', 's-summary', 's-example-3']);
  });
});

describe('note input', () => {
  it('trims, normalises and rejects empty or oversized notes', () => {
    expect(noteInputSchema.parse({ body: '  Hello\r\nworld  ', quote: '  the   middle\nvalue ', sectionId: 's-the-median', sectionTitle: 'The median' })).toEqual({
      body: 'Hello\nworld',
      quote: 'the middle value',
      sectionId: 's-the-median',
      sectionTitle: 'The median',
    });
    expect(noteInputSchema.safeParse({ body: '   ' }).success).toBe(false);
    expect(noteInputSchema.safeParse({ body: 'x'.repeat(20_001) }).success).toBe(false);
    expect(noteInputSchema.safeParse({ body: 'x', quote: 'q'.repeat(1001) }).success).toBe(false);
  });

  it('drops an invalid section id instead of failing', () => {
    expect(bookmarkInputSchema.parse({ sectionId: 'Not valid!', sectionTitle: '' })).toEqual({ sectionId: null, sectionTitle: null });
    expect(bookmarkInputSchema.parse({})).toEqual({ sectionId: null, sectionTitle: null });
  });
});

describe('notes cursor', () => {
  it('round-trips and ignores tampered values', () => {
    const at = new Date('2026-12-10T10:00:00.123Z');
    const id = '00000000-0000-4000-8000-000000000001';
    expect(decodeCursor(encodeCursor(at, id))).toEqual({ updatedAt: at, id });
    expect(decodeCursor('garbage')).toBeUndefined();
    expect(decodeCursor(Buffer.from('2026-01-01|not-a-uuid').toString('base64url'))).toBeUndefined();
    expect(decodeCursor(undefined)).toBeUndefined();
  });
});
