// The source passage a notebook card or source-quiz question was written from (R4b, D-038).
// Stored as a snapshot plus offsets in source_texts.text, like research citations.

export const PASSAGE_COLUMNS = ['source_id', 'chunk_id', 'source_title', 'page_start', 'page_end', 'char_start', 'char_end', 'quote'] as const;

export interface NewPassage {
  sourceId: string;
  chunkId: string;
  sourceTitle: string;
  pageStart: number | null;
  pageEnd: number | null;
  charStart: number;
  charEnd: number;
  quote: string;
}

export function passageValues(p: NewPassage | undefined) {
  if (!p) return {};
  return {
    source_id: p.sourceId,
    chunk_id: p.chunkId,
    source_title: p.sourceTitle.slice(0, 300),
    page_start: p.pageStart,
    page_end: p.pageEnd,
    char_start: p.charStart,
    char_end: p.charEnd,
    quote: p.quote.slice(0, 1000),
  };
}
