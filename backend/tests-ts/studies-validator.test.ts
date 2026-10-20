import { ClaudeValidator, LocalTestValidator, ValidationPacket } from '../src/services/studies/validator';
const packet:ValidationPacket={policy:'study-editorial-v1',batch_id:'a',batch_version:1,manifest_hash:'b',subject_id:'c',
  expected_release_id:'d',release_id:'e',topics:[],content:[],nodes:[],adoptions:[],changed_revision_ids:[],validation_revision_ids:[],
  new_topic_revision_ids:[],coverage:[],grounding:true,carried_validation:[]};
describe('pluggable independent validation transport',()=>{
  test('local fixture validator is explicitly not semantic and costs zero',async()=>{
    const v=new LocalTestValidator();expect(v.mode).toBe('local_test');expect((await v.validate(packet)).costMicrousd).toBe(0);
  });
  test('Claude dispatch uses a fixed endpoint, bounded output, no retries/redirects, and reconciles tokens',async()=>{
    const request=jest.fn().mockResolvedValue({ok:true,text:async()=>JSON.stringify({stop_reason:'tool_use',
      usage:{input_tokens:100,output_tokens:10},content:[{type:'tool_use',name:'report_validation',input:{decision:'pass',reason:'Checked',items:[],topics:[]}}]})});
    const v=new ClaudeValidator('runtime-only',request as any);const result=await v.validate(packet);
    expect(result.costMicrousd).toBe(450);expect(v.reserveMicrousd(packet)).toBeGreaterThan(result.costMicrousd);
    expect(request).toHaveBeenCalledTimes(1);expect(request.mock.calls[0][0]).toBe('https://api.anthropic.com/v1/messages');
    expect(request.mock.calls[0][1].redirect).toBe('error');
    const body=JSON.parse(request.mock.calls[0][1].body);expect(body.model).toBe('claude-sonnet-4-6');expect(body.max_tokens).toBe(8000);
  });
  test('truncated output becomes uncertain and missing usage cannot become a receipt',async()=>{
    let body:any={stop_reason:'max_tokens',usage:{input_tokens:1,output_tokens:1},content:[]};
    const request=jest.fn().mockImplementation(async()=>({ok:true,text:async()=>JSON.stringify(body)}));
    const v=new ClaudeValidator('runtime-only',request as any);
    expect((await v.validate(packet)).result).toMatchObject({decision:'uncertain'});
    body={stop_reason:'tool_use',content:[]};await expect(v.validate(packet)).rejects.toThrow('CLAUDE_USAGE_UNKNOWN');
  });
  test('missing key blocks spending without blocking read/stage server startup',()=>{
    const v=new ClaudeValidator('');expect(()=>v.reserveMicrousd(packet)).toThrow('CLAUDE_API_KEY_REQUIRED');
  });
});
