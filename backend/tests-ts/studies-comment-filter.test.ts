import fs from 'node:fs';import path from 'node:path';
import {checkComment,createCommentFilter,commentStageA,commentPlain,tokenize,tokenForms,cpfValid,COMMENT_FILTER_VERSION,CommentLexicon} from '../src/services/studies/comment-filter';
const dir=path.resolve(__dirname,'../src/services/studies');
const lexicon:CommentLexicon=JSON.parse(fs.readFileSync(path.join(dir,'comment-filter.pt-BR.json'),'utf8'));
const vectors:{input:string;tokens:string[];verdict:string}[]=JSON.parse(fs.readFileSync(path.join(dir,'comment-filter.vectors.json'),'utf8'));
const verdictOf=(t:string)=>checkComment(t).verdict;
const ok=(...t:string[])=>t.forEach(x=>expect([x,verdictOf(x)]).toEqual([x,'ok']));
const terms=(...t:string[])=>t.forEach(x=>expect([x,verdictOf(x)]).toEqual([x,'terms']));
const contact=(...t:string[])=>t.forEach(x=>expect([x,verdictOf(x)]).toEqual([x,'contact']));

describe('comment filter golden vectors (shared with flutter test)',()=>{
 test('file is well formed and covers all three verdicts',()=>{
  expect(vectors.length).toBeGreaterThan(150);
  expect(new Set(vectors.map(v=>v.input)).size).toBe(vectors.length);
  for(const v of vectors){expect(typeof v.input).toBe('string');expect(Array.isArray(v.tokens)).toBe(true);expect(['ok','terms','contact']).toContain(v.verdict);}
  expect(new Set(vectors.map(v=>v.verdict))).toEqual(new Set(['ok','terms','contact']));
 });
 test.each(vectors.map(v=>[JSON.stringify(v.input),v] as const))('vector %s',(_n,v)=>{
  const r=checkComment(v.input);expect(r.verdict).toBe(v.verdict);expect(r.tokens).toEqual(v.tokens);
 });
 test('every vector character is ASCII, in a table range, a confusable, a filler, Cf/Mn, or unchanged by NFKC/NFKD',()=>{
  const ranges=[[0x80,0xFF],[0x100,0x17F],[0x180,0x24F],[0x2B0,0x2FF],[0x1D00,0x1DBF],[0x1E00,0x1EFF],[0x2070,0x209F],[0x2100,0x214F],[0x2460,0x24FF],[0xFB00,0xFB06],[0xFF00,0xFFEF],[0x1D400,0x1D7FF]];
  const known=new Set([...Object.keys(lexicon.confusables),...lexicon.invisible_fillers]);
  for(const v of vectors)for(const c of Array.from(v.input)){
   const cp=c.codePointAt(0)!;
   const covered=cp<0x80||ranges.some(([a,b])=>cp>=a&&cp<=b)||known.has(c)||/[\p{Cf}\p{Mn}]/u.test(c)||(c.normalize('NFKC')===c&&c.normalize('NFKD')===c);
   if(!covered)throw new Error('vector character outside table coverage: U+'+cp.toString(16)+' in '+JSON.stringify(v.input));
  }
 });
 test('the version comes from the lexicon json',()=>{expect(COMMENT_FILTER_VERSION).toBe(lexicon.version);expect(lexicon.version).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);});
});

describe('normalization step by step (plan 3.2)',()=>{
 test('NFKC folds fullwidth, mathematical, circled and superscript letters',()=>{
  expect(commentStageA('ｐｕｔａ')).toBe('puta');expect(commentStageA('𝐩𝐮𝐭𝐚')).toBe('puta');expect(commentStageA('ⓟⓤⓣⓐ')).toBe('puta');expect(commentStageA('pᵘᵗᵃ')).toBe('puta');
 });
 test('Cf characters (zero-width, bidi, soft hyphen) and invisible fillers are removed',()=>{
  expect(commentStageA('p​u‍t⁠a')).toBe('puta');expect(commentStageA('p‮u­ta')).toBe('puta');
  for(const f of lexicon.invisible_fillers)expect(commentStageA('pu'+f+'ta')).toBe('puta');
  expect(commentStageA('pㅤuᅟtᅠaﾠ⠀')).toBe('puta');
 });
 test('confusables (Cyrillic/Greek look-alikes) map to Latin before NFKD',()=>{
  expect(commentPlain('рута')).toBe('pyтa'.replace('т','т'));
  expect(commentPlain('рutа')).toBe('puta');expect(commentPlain('ρυtα')).toBe('puta');expect(commentPlain('ΑΒΕ')).toBe('abe');
 });
 test('diacritics are stripped (NFKD without Mn) and lowercase is ASCII-only',()=>{
  expect(commentPlain('PÚTÀ')).toBe('puta');expect(commentPlain('você')).toBe('voce');expect(commentPlain('púta')).toBe('puta');expect(commentPlain('Ǆ')).toBe('dz');
 });
 test('tokenization uses explicit classes and keeps !, |, $, @ inside tokens',()=>{
  expect(tokenize('que porra! ok')).toEqual(['que','porra!','ok']);expect(tokenize('a@b|c$d')).toEqual(['a@b|c$d']);expect(tokenize('xx_yy zz-ww')).toEqual(['xx','yy','zz','ww']);
 });
 test('single-letter joining needs 3+ one-character tokens and exactly one of space . - * _',()=>{
  for(const s of [' ','.','-','*','_'])expect(tokenize(['p','u','t','a'].join(s))).toEqual(['puta']);
  expect(tokenize('a, b, c')).toEqual(['a','b','c']);expect(tokenize('p u')).toEqual(['p','u']);expect(tokenize('p  u  t  a')).toEqual(['p','u','t','a']);expect(tokenize('p u t a oi')).toEqual(['puta','oi']);
 });
 test('leet applies only to tokens with a letter; digits-only tokens are untouched',()=>{
  expect(tokenForms('p0rr4')[0]).toBe('pora');expect(tokenForms('put@')[0]).toBe('puta');expect(tokenForms('8112')[0]).toBe('8112');expect(tokenForms('2147483647')[0]).toBe('2147483647');expect(tokenForms('$hit')[0]).toBe('shit');
 });
 test('border punctuation: whole-token form, [!|$]-stripped form and [!|$@]-stripped form',()=>{
  expect(tokenForms('porra!')).toEqual(['porai','pora','pora']);expect(tokenForms('p0rr@!')).toEqual(['porai','pora','por']);expect(tokenForms('put@')).toEqual(['puta','puta','put']);
  expect(tokenForms('|diota')).toEqual(['idiota','diota','diota']);expect(tokenForms('idiota!!!')).toEqual(['idiotai','idiota','idiota']);
 });
 test('repeated letters collapse (2+) on both sides, digits do not',()=>{
  expect(tokenForms('porrraaa')[0]).toBe('pora');expect(tokenForms('puuuta')[0]).toBe('puta');expect(tokenForms('1000')[0]).toBe('1000');
  const f=createCommentFilter(lexicon);expect(f.normalizeEntry('porra')).toBe('pora');expect(f.normalizeEntry('Você vai morrer')).toBe('voce vai morer');
 });
 test('tokens in the result list the distinct forms joined by /',()=>{
  expect(checkComment('Que porra!').tokens).toEqual(['que','porai/pora']);expect(checkComment('PII 61 98765-4321').tokens).toEqual([]);
 });
});

describe('terms: lexicon rules (plan 3.4)',()=>{
 test('insults, sexual and slur words, spaced or obfuscated, are refused',()=>terms('puta','p u t a','P.U.T.A','1d10t4','vai tomar no cu','filhodaputa','seu viado','fuck','porra!','p0rr@!','put@','idiot@','|diota','seu idiota!!!','merda!!','Que porra!'));
 test('threats are phrases, including the subject-verb-object variants',()=>terms('vou te matar','vou matar voce','vou matar você','vou matar vc','vou matar tu','te mato','mato você','te matar','vou te pegar','vou te bater','vou bater em você','você vai morrer','vc vai morrer'));
 test('ambiguous words stay out of the single-word list (D10)',()=>ok('cu','Cu','circuito','cuidado','paulista','estupro','homicídio','racismo','drogas','aborto','kill -9','abort','dump','master slave','matar processo','CRL','fdp da normal','Chaos Monkey','macaco','lixo eletrônico','rola','pau','pinto','bicha'));
 test('arrombado and piranha only inside offensive expressions',()=>{ok('cofre arrombado','porta arrombada','arrombado','piranha','A piranha é um peixe','piranha the fish');terms('seu arrombado','sua piranha');});
 test('no single-word block entry is also allowed, and block entries have no legit-use collisions in the allow list',()=>{
  const f=createCommentFilter(lexicon);const allow=new Set(lexicon.allow.map(f.normalizeEntry));
  for(const e of [...lexicon.block,...lexicon.block_phrases])expect(allow.has(f.normalizeEntry(e))).toBe(false);
  for(const e of lexicon.block_substring)expect(f.normalizeEntry(e).replace(/ /g,'').length).toBeGreaterThanOrEqual(7);
 });
 test('allow takes precedence over the hit it covers, and only that hit',()=>{
  const base={...lexicon,block:['foo'],block_phrases:['mau cheiro'],block_substring:['bazbazbaz'],allow:['foo bar','bom cheiro'],invisible_fillers:lexicon.invisible_fillers};
  const f=createCommentFilter(base).check;
  expect(f('foo').verdict).toBe('terms');expect(f('foo bar').verdict).toBe('ok');expect(f('foo bar foo').verdict).toBe('terms');expect(f('mau cheiro').verdict).toBe('terms');
  const g=createCommentFilter({...base,allow:['foo','mau cheiro']}).check;expect(g('foo').verdict).toBe('ok');expect(g('mau cheiro').verdict).toBe('ok');expect(g('bazbazbaz').verdict).toBe('terms');
  const h=createCommentFilter({...base,allow:['xx bazbaz baz yy']}).check;expect(h('bazbazbaz').verdict).toBe('terms');
 });
 test('block_substring catches agglutination inside the concatenation of tokens',()=>terms('bullshits','vaitomarnocu','vai tomar no cu seu','motherfucker'));
});

describe('contact: phone, CPF, email, handles and links (plan 3.3)',()=>{
 test('phones with formatting or context are refused',()=>contact('(61) 98765-4321','61 98765-4321','+55 61 987654321','6 1 9 8 7 6 5 4 3 2 1','zap 98765-4321','meu whats 61987654321','tel 6133334444','11 3333-4444','liga 3333-4444','zap 987654321','whatsapp: 5561987654321'));
 test('numbers that are not phones pass',()=>ok('INT_MAX = 2147483647','1234567890','R$ 1.234.567.890','numero 25.000.000','2^32 = 4294967296','1697040000','20231018143000','550e8400-e29b-41d4-a716-446655440000','123e4567-e89b-12d3-a456-426614174000','18446744073709551616','192.168.0.1','Lei 8.112/1990','10.000.000','R$ 1.234,56','00190.100123/2023-45','CNPJ 12.345.678/0001-95','61987654321','US$ 61987654321','R$ 61 98765-4321','€ 61 98765-4321','£61 98765-4321','sala 3333-4444'));
 test('more than 13 digits is never a phone',()=>ok('liga 55619876543210','tel 61987654321098'));
 test('CPF needs valid check digits and not all equal digits',()=>{contact('529.982.247-25','52998224725','meu cpf 529.982.247-25');ok('111.111.111-11','529.982.247-24','52998224724');expect(cpfValid('52998224725')).toBe(true);expect(cpfValid('11111111111')).toBe(false);});
 test('emails: plain, upper, fullwidth and obfuscated; protocol examples and scp pass',()=>{
  contact('fulano@gmail.com','FULANO@GMAIL.COM','meu email é fulano@unb.br','ｆｕｌａｎｏ＠ｇｍａｉｌ．ｃｏｍ','fulano arroba gmail ponto com','fulano (at) gmail (dot) com','fulano [at] gmail [dot] com.br');
  ok('git@github.com:org/repo.git','RCPT TO:<a@b.c>','RCPT TO:<a@b.com>','a @ b','email arroba');
 });
 test('@handles are contact only with a social context word nearby',()=>{contact('meu insta é @fulano.estuda','segue @fulano_ok','telegram @fulano123','@fulano123 é meu insta');ok('@Override','@param name','@fulano123');});
 test('links: scheme/www with a curated TLD, bare .com/.br hosts and shorteners are refused',()=>contact('bit.ly/x','wa.me/5561987654321','t.me/fulano','fulano.com.br','fulano.com','fulano.com/x','fulano.com.','www.fulano.net','https://x.io','https://gov.br.evil.com/x','gov.br.evil.com','evilgov.br','https://evilgov.br/x','https://gov.br@evil.com','https://exämple.com','https://xn--e1afmkfd.xn--p1ai','http://x.io:8080/a','docs.google.com/abc'));
 test('technical names and sentences with a dot pass',()=>ok('ASP.NET','VB.NET','Socket.io','Node.js','setup.py','README.md','errei.me ajuda','questao.Com certeza','errei.com certeza','import os.path','a.b.c','e.g. isso','Lei 14.133/2021'));
 test('allowed official domains pass, by registrable suffix',()=>ok('www.planalto.gov.br/ccivil_03/leis/l8112cons.htm','planalto.gov.br/ccivil_03','https://www.stj.jus.br/sites/portalp/','stj.jus.br','cebraspe.org.br','https://cebraspe.org.br/concursos','camara.leg.br','https://www.gov.br:443/pt-br'));
 test('PII is decided first: no terms evaluation when it hits',()=>{const r=checkComment('puta fulano@gmail.com');expect(r.verdict).toBe('contact');expect(r.tokens).toEqual([]);});
});

describe('robustness',()=>{
 test('empty, whitespace, and non-Latin text are ok',()=>{ok('','   ','\n','こんにちは','😀','😀 😀');});
 test('long inputs do not blow up',()=>{const t=('palavra normal '.repeat(2000))+'x'.repeat(10000);const s=Date.now();expect(verdictOf(t)).toBe('ok');expect(Date.now()-s).toBeLessThan(3000);});
 test('lone surrogates and control characters do not throw',()=>{expect(()=>checkComment('a\ud800b\u0000c')).not.toThrow();});
});
