import {Json, jsonbText, sha256Hex} from './review-hash';

/** Twin of the document building in `study.refresh_search_documents()` (migration 0014). Text is capped at 8000 characters. */
export const SEARCH_DOCUMENT_LIMIT = 8000;
const NEWLINE = '\n';
/** SQL `left(text, n)` counts characters (code points). */
const left = (text: string, n: number): string => { const chars = Array.from(text); return chars.length <= n ? text : chars.slice(0, n).join(''); };
/** SQL `payload->>'key'` coalesced to ''. Strings pass through; other JSON values use their jsonb text. */
function field(payload: {[key: string]: Json}, key: string): string {
  const value = payload[key];
  if (value === undefined || value === null) return '';
  return typeof value === 'string' ? value : jsonbText(value);
}

export interface TopicDocumentInput {title: string; scope: string; depth: string; objectives: Json; exclusions: Json}
export function topicSearchDocument(t: TopicDocumentInput): string {
  return left(t.title + NEWLINE + t.scope + NEWLINE + t.depth + NEWLINE + jsonbText(t.objectives) + NEWLINE + jsonbText(t.exclusions), SEARCH_DOCUMENT_LIMIT);
}
export function contentSearchDocument(payload: {[key: string]: Json}): string {
  return left(field(payload, 'stem') + NEWLINE + field(payload, 'summary') + NEWLINE + field(payload, 'body_markdown') + NEWLINE + field(payload, 'explanation'), SEARCH_DOCUMENT_LIMIT);
}
/** `encode(digest(document,'sha256'),'hex')` */
export const searchTextHash = (document: string): string => sha256Hex(document);
