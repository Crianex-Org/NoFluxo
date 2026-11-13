import {ModerationEvent,ModerationNotifier,Housekeeping,StudyCommunity} from './community';
/** Moderation queue shown in the alerts; the domain is fixed by the deploy (CLAUDE.md asks for deploy verification). */
export const MODERATION_QUEUE_URL='https://no-fluxo.crianex.com/admin/estudos';
export const ALERT_THROTTLE_MS=30000,ALERT_TIMEOUT_MS=3000,DIGEST_INTERVAL_MS=12*3600000;
export type AlertOptions={token?:string;chatIds?:string;fetch?:typeof fetch;now?:()=>number;log?:(message:string)=>void;throttleMs?:number;timeoutMs?:number};
/** Parses TELEGRAM_CHAT_IDS: comma-separated, trimmed, empties dropped, deduped; each entry is a numeric chat id or an @channel username. */
export const CHAT_ID_PATTERN=/^(-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/;
export function parseChatIds(raw:string|undefined):{valid:string[];invalid:number}{
 const valid:string[]=[];let invalid=0;
 for(const part of (raw??'').split(',')){const id=part.trim();if(!id||valid.includes(id))continue;if(CHAT_ID_PATTERN.test(id))valid.push(id);else invalid++;}
 return {valid,invalid};
}
/**
 * Telegram alerts for the moderation queue (Apple 1.2 response-time promise).
 * Best effort: callers invoke it after COMMIT, nothing is awaited or retried, and the bot URL (it carries the token)
 * is never logged. Messages hold counts, a comment uuid and the queue link only: no text, user ids or free-form reasons.
 */
export class TelegramModerationAlert implements ModerationNotifier {
 private lastSent=Number.NEGATIVE_INFINITY;private suppressed=0;private lastDigest=Number.NEGATIVE_INFINITY;
 private readonly token:string;private readonly chatIds:string[];private readonly invalidChatIds:number;private readonly fetcher:typeof fetch;private readonly now:()=>number;private readonly log:(m:string)=>void;private readonly throttleMs:number;private readonly timeoutMs:number;
 constructor(o:AlertOptions={}){this.token=o.token?.trim()??'';const parsed=parseChatIds(o.chatIds);this.chatIds=parsed.valid;this.invalidChatIds=parsed.invalid;this.fetcher=o.fetch??fetch;this.now=o.now??Date.now;this.log=o.log??(m=>void process.stderr.write(m+'\n'));this.throttleMs=o.throttleMs??ALERT_THROTTLE_MS;this.timeoutMs=o.timeoutMs??ALERT_TIMEOUT_MS;}
 get enabled():boolean{return this.token.length>0&&this.chatIds.length>0;}
 /** Boot-time notice when the bot is not configured; names the variables, never values. */
 warnIfDisabled():void{this.warnInvalidChatIds();if(!this.enabled)this.log('Moderation alerts are disabled: TELEGRAM_BOT_TOKEN and at least one valid TELEGRAM_CHAT_IDS entry are required.');}
 /** Boot-time notice about ignored TELEGRAM_CHAT_IDS entries: a count only, never the entries or the token. */
 warnInvalidChatIds():void{if(this.invalidChatIds>0)this.log(`TELEGRAM_CHAT_IDS: ${this.invalidChatIds} invalid entr${this.invalidChatIds===1?'y':'ies'} ignored.`);}
 private async postOne(chatId:string,index:number,text:string):Promise<boolean>{
  try{const response=await this.fetcher(`https://api.telegram.org/bot${this.token}/sendMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chatId,text,disable_web_page_preview:true}),signal:AbortSignal.timeout(this.timeoutMs),redirect:'error'});return response.ok;}
  catch{this.log(`Moderation alert delivery failed (recipient ${index+1}).`);return false;}
 }
 /** Sends to every recipient in parallel (each with its own timeout); true when at least one delivery succeeded. */
 private async post(text:string):Promise<boolean>{const results=await Promise.all(this.chatIds.map((id,i)=>this.postOne(id,i,text)));return results.some(Boolean);}
 /** Fire-and-forget: returns immediately; at most one message per throttle window, extra events are counted into the next one. */
 notify(event:ModerationEvent):void{
  if(!this.enabled)return;const t=this.now();
  if(t-this.lastSent<this.throttleMs){this.suppressed++;return;}
  const grouped=this.suppressed;this.suppressed=0;this.lastSent=t;
  const reason=/^[a-z]{1,16}$/.test(event.reason)?event.reason:'denuncia';
  void this.post(`NoFluxo Estudos — comentário ${event.comment_id} em análise (${reason}). Pendentes: ${event.pending} · Em análise: ${event.held}.${grouped>0?` Outros alertas agrupados: ${grouped}.`:''} Fila: ${MODERATION_QUEUE_URL}`);
 }
 /** 12-hour digest of old pending items: counts only, at most one per 12 h (in memory; a restart may repeat one, harmlessly). */
 async digest(h:Pick<Housekeeping,'ran'|'pending_over_12h'|'oldest_hours'>):Promise<boolean>{
  if(!this.enabled||!h.ran||!(h.pending_over_12h>0))return false;const t=this.now();if(t-this.lastDigest<DIGEST_INTERVAL_MS)return false;
  const hours=h.oldest_hours===null||h.oldest_hours===undefined?null:Math.round(Number(h.oldest_hours));
  const ok=await this.post(`NoFluxo Estudos — pendentes há mais de 12 h: ${Math.trunc(h.pending_over_12h)}${hours===null||!Number.isFinite(hours)?'':` (mais antigo: ${hours} h)`}. Fila: ${MODERATION_QUEUE_URL}`);
  if(ok)this.lastDigest=t;return ok;
 }
}
export function createModerationAlert(env:NodeJS.ProcessEnv=process.env,options:AlertOptions={}):TelegramModerationAlert{return new TelegramModerationAlert({token:env.TELEGRAM_BOT_TOKEN,chatIds:env.TELEGRAM_CHAT_IDS,...options});}
/** Hourly job (server side only). Cleared and unref'd on shutdown; the SQL function takes its own advisory lock so two pods never double-run. */
export function startModerationHousekeeping(community:Pick<StudyCommunity,'housekeeping'>,alert:Pick<TelegramModerationAlert,'digest'>,intervalMs=3600000,log:(m:string)=>void=m=>void process.stderr.write(m+'\n')):{stop:()=>void;tick:()=>Promise<void>}{
 const tick=async()=>{try{await alert.digest(await community.housekeeping());}catch{log('Moderation housekeeping deferred.');}};
 void tick();const timer=setInterval(()=>void tick(),intervalMs);timer.unref();
 return {stop:()=>clearInterval(timer),tick};
}
