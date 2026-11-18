/** Independent offline expiry/binding regressions; no database/provider/native actions. */
import {isReusableAcceptanceReceipt} from '../src/services/studies/acceptance-contracts';
import {POLICY} from '../src/services/studies/contracts';
const now=Date.parse('2026-10-15T10:00:00.000Z');
const expected={receipt_id:'receipt-current',batch_id:'batch-current',batch_version:3,packet_hash:'packet-current'};
function receipt():any{return {id:expected.receipt_id,batch_id:expected.batch_id,batch_version:expected.batch_version,
 packet_hash:expected.packet_hash,policy_version:POLICY,provider:'offline-agent-artifact',model:'gpt-6.1-sol',
 mode:'local_review',decision:'pass',expires_at:new Date(now+60000).toISOString()};}
describe('independent acceptance receipt recovery freshness (offline)',()=>{
 test('an exact unexpired current receipt can be reused',()=>{
  expect(isReusableAcceptanceReceipt(receipt(),expected,now)).toBe(true);
 });
 test.each([now-1,now,now-86400000])('expiry %s must request fresh validation rather than permanently retry stale publish',expires=>{
  expect(isReusableAcceptanceReceipt({...receipt(),expires_at:new Date(expires).toISOString()},expected,now)).toBe(false);
 });
 test.each(['invalid-date',null,undefined])('unknown expiry %s cannot be reused',expires_at=>{
  expect(isReusableAcceptanceReceipt({...receipt(),expires_at},expected,now)).toBe(false);
 });
 test.each([
  ['id','another-receipt'],['batch_id','another-batch'],['batch_version',2],['packet_hash','another-packet'],
  ['policy_version','old-policy'],['provider','another-provider'],['model','another-model'],
  ['mode','semantic'],['mode','local_test'],['decision','uncertain'],['decision','fail'],
 ])('changed %s binding requires fresh exact local review receipt', (field,value)=>{
  expect(isReusableAcceptanceReceipt({...receipt(),[field]:value},expected,now)).toBe(false);
 });
 test('actual node-postgres Date expiry remains reusable without string coercion drift',()=>{
  expect(isReusableAcceptanceReceipt({...receipt(),expires_at:new Date(now+60000)},expected,now)).toBe(true);
  expect(isReusableAcceptanceReceipt({...receipt(),expires_at:new Date('invalid')},expected,now)).toBe(false);
 });
 test.each([Number.NaN,Number.POSITIVE_INFINITY,Number.NEGATIVE_INFINITY])('unknown comparison clock%s fails closed',clock=>{
  expect(isReusableAcceptanceReceipt(receipt(),expected,clock)).toBe(false);
 });
 test('missing actual receipt and missing current receipt pointer cannot be reused',()=>{
  expect(isReusableAcceptanceReceipt(null,expected,now)).toBe(false);
  expect(isReusableAcceptanceReceipt(receipt(),{...expected,receipt_id:null},now)).toBe(false);
 });
});
