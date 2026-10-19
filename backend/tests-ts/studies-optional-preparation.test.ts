import {optionalPreparation} from '../src/services/studies/optional-preparation';
const nodes=[{id:'root',parent_id:null,topic_revision_id:null},{id:'prep',parent_id:'root',topic_revision_id:null},
 {id:'one',parent_id:'prep',topic_revision_id:'topic-one'},{id:'two',parent_id:'prep',topic_revision_id:'topic-two'},
 {id:'functions',parent_id:'root',topic_revision_id:'topic-functions'}];
const metadata={unit_node_id:'prep',topic_revision_ids:['topic-one','topic-two']};
describe('optional preparation public navigation metadata',()=>{
 test('projects exact release subtree without private context or access policy',()=>{
  expect(optionalPreparation({optional_preparation:{...metadata,grant_xp:999},private_source:'do not publish'},nodes)).toEqual(metadata);
  expect(JSON.stringify(nodes)).toContain('functions');
 });
 test.each([undefined,null,{}, {optional_preparation:{}}, {optional_preparation:{...metadata,unit_node_id:'absent'}},
  {optional_preparation:{...metadata,unit_node_id:'one'}}, {optional_preparation:{...metadata,topic_revision_ids:['topic-functions']}},
  {optional_preparation:{...metadata,topic_revision_ids:['topic-one']}}, {optional_preparation:{...metadata,topic_revision_ids:['topic-one','topic-two','topic-two']}},
  {optional_preparation:{...metadata,topic_revision_ids:[1,'topic-two']}}])('omits malformed or stale metadata: %j',context=>{
   expect(optionalPreparation(context,nodes)).toBeUndefined();
 });
 test('cycle terminates and omitted additional assessable descendants invalidate a stale contract',()=>{
  expect(optionalPreparation({optional_preparation:metadata},[...nodes,{id:'nested',parent_id:'prep',topic_revision_id:'extra'}])).toBeUndefined();
  expect(optionalPreparation({optional_preparation:metadata},[...nodes,{id:'prep',parent_id:'one',topic_revision_id:null}])).toEqual(metadata);
 });
});
