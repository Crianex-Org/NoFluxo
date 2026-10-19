/** Comment offensive-content / PII filter (plan 2026-10-18, section 3). Pure functions; the server decides, the app only pre-checks.
 * The Dart twin (nofluxo_estudos/lib/data/comment_filter.dart) must behave identically: parity is proven by comment-filter.vectors.json.
 * Pipeline: stage A (NFKC, Cf and invisible fillers) -> stage B (PII and links on s1, before any leet) -> stage C (terms).
 * `tokens` = per token the distinct leet+collapse forms joined by "/" (whole token; border-stripped [!|$]; border-stripped [!|$@]). */
import lexicon from './comment-filter.pt-BR.json';

export type CommentVerdict = 'ok' | 'terms' | 'contact';
export interface CommentCheck { verdict: CommentVerdict; tokens: string[]; }
export interface CommentLexicon {
  version: string; block: string[]; block_phrases: string[]; block_substring: string[]; allow: string[];
  allowed_link_domains: string[]; link_tlds: string[]; bare_hosts: string[]; ddd: string[]; phone_context: string[];
  social_context: string[]; invisible_fillers: string[]; confusables: Record<string, string>;
}
export const COMMENT_FILTER_VERSION: string = lexicon.version;

const LEET: Record<string, string> = { '4': 'a', '@': 'a', '3': 'e', '1': 'i', '!': 'i', '|': 'i', '0': 'o', '5': 's', '$': 's', '7': 't' };
const MAX_PHRASE = 4;
const asciiLower = (s: string): string => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
const collapse = (s: string): string => s.replace(/([a-z])\1+/g, '$1');
const leet = (s: string): string => (/[a-z]/.test(s) ? Array.from(s, (c) => LEET[c] ?? c).join('') : s);
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Steps 2-4 of section 3.2: confusables, NFKD without Mn, lowercase (ASCII only, locale-independent). */
export function plainText(s1: string, confusables: Record<string, string>): string {
  const mapped = Array.from(s1, (c) => confusables[c] ?? c).join('');
  return asciiLower(mapped.normalize('NFKD').replace(/\p{Mn}/gu, ''));
}
/** Step 1 of section 3.2: NFKC, then drop every Cf character and the invisible fillers. */
export function stageA(text: string, fillers: ReadonlySet<string>): string {
  return Array.from(text.normalize('NFKC').replace(/\p{Cf}/gu, '')).filter((c) => !fillers.has(c)).join('');
}
/** Step 5 and 6: explicit-class tokenization and single-letter joining. */
export function tokenize(plain: string): string[] {
  const tokens: string[] = []; const seps: string[] = []; let last = -1;
  for (const m of plain.matchAll(/[a-z0-9@!|$]+/g)) {
    if (last >= 0) seps.push(plain.slice(last, m.index));
    tokens.push(m[0]); last = (m.index as number) + m[0].length;
  }
  const out: string[] = []; let i = 0;
  while (i < tokens.length) {
    let j = i;
    while (j + 1 < tokens.length && tokens[j].length === 1 && tokens[j + 1].length === 1 && seps[j].length === 1 && ' .-*_'.includes(seps[j])) j++;
    if (j - i + 1 >= 3) { out.push(tokens.slice(i, j + 1).join('')); i = j + 1; } else { out.push(tokens[i]); i++; }
  }
  return out;
}
/** Step 7 and 8: the three forms of one token (leet applied, repeated letters collapsed). */
export function tokenForms(token: string): [string, string, string] {
  return [
    collapse(leet(token)),
    collapse(leet(token.replace(/^[!|$]+/, '').replace(/[!|$]+$/, ''))),
    collapse(leet(token.replace(/^[!|$@]+/, '').replace(/[!|$@]+$/, ''))),
  ];
}
const tokenLabel = (f: [string, string, string]): string => Array.from(new Set(f)).join('/');
const words = (plain: string): string[] => plain.split(/[^a-z0-9]+/).filter((w) => w.length > 0);

export function cpfValid(digits: string): boolean {
  if (!/^\d{11}$/.test(digits) || /^(\d)\1{10}$/.test(digits)) return false;
  for (const len of [9, 10]) {
    let sum = 0; for (let k = 0; k < len; k++) sum += Number(digits[k]) * (len + 1 - k);
    const check = ((sum * 10) % 11) % 10; if (check !== Number(digits[len])) return false;
  }
  return true;
}

export function createCommentFilter(lex: CommentLexicon) {
  const fillers = new Set(lex.invisible_fillers);
  const norm = (entry: string): string => words(plainText(entry, lex.confusables)).map(collapse).join(' ');
  const normSet = (list: string[]): Set<string> => new Set(list.map(norm));
  const block = normSet(lex.block);
  const phrases = normSet(lex.block_phrases);
  const substrings = lex.block_substring.map((e) => norm(e).replace(/ /g, ''));
  const allow = normSet(lex.allow);
  const ctxSet = (list: string[]): Set<string> => new Set(list.map((e) => words(plainText(e, lex.confusables)).join(' ')));
  const phoneContext = ctxSet(lex.phone_context);
  const socialContext = ctxSet(lex.social_context);
  const ddd = new Set(lex.ddd);
  const domains = lex.allowed_link_domains;
  const tlds = [...lex.link_tlds].sort((x, y) => y.length - x.length);
  const secondLevelBr = tlds.filter((t) => t.includes('.') && t.endsWith('.br'));
  const bareHosts = new Set(lex.bare_hosts);
  const tldAlt = tlds.map(escapeRe).join('|');
  const EMAIL = new RegExp(`(?<![a-z0-9._%+-])[a-z0-9._%+-]+@[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:${tldAlt})(?![a-z0-9-])`, 'g');
  const AT = '(?:\\s+arroba\\s+|\\s*\\(at\\)\\s*|\\s*\\[at\\]\\s*)';
  const DOT = '(?:\\s+ponto\\s+|\\s+dot\\s+|\\s*\\(dot\\)\\s*|\\s*\\[dot\\]\\s*)';
  const OBFUSCATED = new RegExp(`(?<![a-z0-9_.-])[a-z0-9_.-]+${AT}[a-z0-9_.-]+${DOT}(?:com|br|net|org)(?![a-z0-9])`);
  const HANDLE = /(?<![a-z0-9._%+-])@[a-z0-9._]{3,30}/g;
  const DIGITS = /(?<![\p{L}\p{N}])\+?\d(?:[\s.()-]{0,2}\d)*(?![\p{L}\p{N}])/gu;
  const SCHEME = /(?<![a-z0-9])https?:\/\/([^\s/?#<>"']*)/gi;
  const WWW = /(?<![a-z0-9@/.-])www\.([^\s/?#<>"']+)/gi;
  const BARE = /(?<![a-zA-Z0-9@/.-])((?:[a-zA-Z0-9-]+\.)+[a-zA-Z0-9-]+)(?![a-zA-Z0-9@-])/g;

  const contextNear = (s1: string, start: number, end: number, ctx: ReadonlySet<string>): boolean =>
    words(plainText(s1.slice(0, start), lex.confusables)).slice(-3).some((w) => ctx.has(w))
    || words(plainText(s1.slice(end), lex.confusables)).slice(0, 3).some((w) => ctx.has(w));
  const allowedHost = (host: string): boolean => domains.some((d) => host === d || host.endsWith('.' + d));

  function phoneOrCpf(s1: string, start: number, raw: string): 'cpf' | 'phone' | null {
    const before = s1.slice(Math.max(0, start - 8), start);
    if (/(?:r\$|us\$|€|£)\s*$/i.test(before)) return null;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(raw)) return null;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(raw)) return null;
    const digits = raw.replace(/\D/g, ''); const n = digits.length;
    if (n > 13) return null;
    if ((/^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(raw) || /^\d{11}$/.test(raw)) && cpfValid(digits)) return 'cpf';
    const plus = raw.startsWith('+'); let nat = digits;
    if (plus) { if (!nat.startsWith('55')) return null; nat = nat.slice(2); }
    else if (nat.startsWith('0') && (n - 3 === 10 || n - 3 === 11)) nat = nat.slice(3);
    else if (nat.startsWith('55') && (n === 12 || n === 13)) nat = nat.slice(2);
    const end = start + raw.length; const len = nat.length;
    if (len === 10 || len === 11) {
      if (!ddd.has(nat.slice(0, 2))) return null;
      const third = nat[2];
      if (len === 11 ? third !== '9' : !'2345'.includes(third)) return null;
      const lead = s1[start - 1] === '(' && /^\+?\d{2}\)/.test(raw);
      if (plus || lead || /-\d{4}$/.test(raw) || /^\+?\d(?:[\s.()-]{1,2}\d)+$/.test(raw)) return 'phone';
      return contextNear(s1, start, end, phoneContext) ? 'phone' : null;
    }
    if ((len === 9 && nat[0] === '9') || (len === 8 && '2345'.includes(nat[0]))) {
      return /^(?:\d{4,5}-\d{4}|\d+)$/.test(raw) && contextNear(s1, start, end, phoneContext) ? 'phone' : null;
    }
    return null;
  }
  function badAuthority(authority: string, requireTld: boolean): boolean {
    if (authority.includes('@')) return true;
    const host = asciiLower(authority.replace(/:\d*$/, '').replace(/[.,;:!?)\]}]+$/, ''));
    if (/[\u0080-\uffff]/.test(host) || host.split('.').some((l) => l.startsWith('xn--'))) return true;
    if (requireTld && !tlds.some((t) => host.endsWith('.' + t))) return false;
    return !allowedHost(host);
  }
  function badBare(s1: string, m: RegExpMatchArray): boolean {
    const raw = m[1]; const host = asciiLower(raw); const end = (m.index as number) + m[0].length;
    if (allowedHost(host)) return false;
    if (bareHosts.has(host)) return true;
    if (secondLevelBr.some((t) => host.endsWith('.' + t))) return true;
    return (raw.endsWith('.com') || raw.endsWith('.br')) && !/^[ \t]+\p{L}/u.test(s1.slice(end));
  }
  /** Name of the first PII detector that fires (stage B), or null. */
  function pii(s1: string): string | null {
    const low = asciiLower(s1);
    for (const m of low.matchAll(EMAIL)) {
      const i = m.index as number; const e = i + m[0].length;
      if (low[i - 1] === '<' && low[e] === '>') continue;
      if (low[e] === ':' && e + 1 < low.length && !/\s/.test(low[e + 1])) continue;
      return 'email';
    }
    const plain = plainText(s1, lex.confusables);
    if (OBFUSCATED.test(plain)) return 'email_obfuscated';
    for (const m of plain.matchAll(HANDLE)) {
      const i = m.index as number;
      if (contextNear(plain, i, i + m[0].length, socialContext)) return 'social_handle';
    }
    for (const m of s1.matchAll(DIGITS)) { const kind = phoneOrCpf(s1, m.index as number, m[0]); if (kind) return kind; }
    for (const m of s1.matchAll(SCHEME)) if (badAuthority(m[1], true)) return 'link_scheme';
    for (const m of s1.matchAll(WWW)) if (badAuthority(m[1], true)) return 'link_www';
    for (const m of s1.matchAll(BARE)) if (badBare(s1, m)) return 'link_bare';
    return null;
  }

  function termsHit(forms: [string, string, string][]): { kind: 'term' | 'phrase' | 'substring'; term: string }[] {
    const n = forms.length;
    const hits: [number, number, 'term' | 'phrase' | 'substring', string][] = []; const allowed: [number, number][] = [];
    const seqs = (i: number, len: number): string[] => {
      let acc: string[] = [''];
      for (let k = i; k < i + len; k++) acc = acc.flatMap((p) => [...new Set(forms[k])].map((f) => (p ? p + ' ' : '') + f));
      return acc;
    };
    for (let i = 0; i < n; i++) {
      const blocked = forms[i].find((f) => block.has(f)); if (blocked !== undefined) hits.push([i, i, 'term', blocked]);
      if (forms[i].some((f) => allow.has(f))) allowed.push([i, i]);
      for (let len = 2; len <= MAX_PHRASE && i + len <= n; len++) {
        const cand = seqs(i, len);
        const phrase = cand.find((c) => phrases.has(c)); if (phrase !== undefined) hits.push([i, i + len - 1, 'phrase', phrase]);
        if (cand.some((c) => allow.has(c))) allowed.push([i, i + len - 1]);
      }
    }
    for (let form = 0; form < 3; form++) {
      const starts: number[] = []; let concat = '';
      for (const f of forms) { starts.push(concat.length); concat += f[form]; }
      for (const term of substrings) {
        for (let at = concat.indexOf(term); at >= 0; at = concat.indexOf(term, at + 1)) {
          const stop = at + term.length - 1; let a = 0; let z = 0;
          for (let k = 0; k < n; k++) { if (starts[k] <= at) a = k; if (starts[k] <= stop) z = k; }
          hits.push([a, z, 'substring', term]);
        }
      }
    }
    return hits.filter(([a, z]) => !allowed.some(([x, y]) => x <= a && z <= y)).map(([, , kind, term]) => ({ kind, term }));
  }

  function check(text: string): CommentCheck {
    const s1 = stageA(text, fillers);
    if (pii(s1)) return { verdict: 'contact', tokens: [] };
    const forms = tokenize(plainText(s1, lex.confusables)).map(tokenForms);
    return { verdict: termsHit(forms).length > 0 ? 'terms' : 'ok', tokens: forms.map(tokenLabel) };
  }
  /** Which rule fired (for the corpus scan); same decision as `check`. */
  function explain(text: string): { verdict: CommentVerdict; detector: string | null; hits: { kind: 'term' | 'phrase' | 'substring'; term: string }[] } {
    const s1 = stageA(text, fillers); const detector = pii(s1);
    if (detector) return { verdict: 'contact', detector, hits: [] };
    const hits = termsHit(tokenize(plainText(s1, lex.confusables)).map(tokenForms));
    return { verdict: hits.length > 0 ? 'terms' : 'ok', detector: null, hits };
  }
  return { check, explain, normalizeEntry: norm, stageA: (t: string) => stageA(t, fillers), plain: (s: string) => plainText(s, lex.confusables) };
}

const defaultFilter = createCommentFilter(lexicon as CommentLexicon);
export const checkComment = defaultFilter.check;
export const explainComment = defaultFilter.explain;
export const normalizeLexiconEntry = defaultFilter.normalizeEntry;
export const commentStageA = defaultFilter.stageA;
export const commentPlain = defaultFilter.plain;
