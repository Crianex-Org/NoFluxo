const test=require('node:test'),assert=require('node:assert/strict');
const {scopeCguTaxonomy}=require('./cgu_preview_taxonomy.cjs');
function fixture(){return {taxonomy_releases:[{id:'abb29881-1211-5709-9508-c4f82eac4ca8',revision_no:2,title:'CGU local'}],taxonomy_nodes:[{release_id:'abb29881-1211-5709-9508-c4f82eac4ca8',id:'root',parent_id:null,title:'Área'},{release_id:'abb29881-1211-5709-9508-c4f82eac4ca8',id:'child',parent_id:'root',title:'Redes'}],classifications:[{taxonomy_release_id:'abb29881-1211-5709-9508-c4f82eac4ca8',category_id:'child',topic_revision_id:'unchanged-topic',rationale:'unchanged rationale'}],revisions:[{payload:{question:'unchanged question',correct_option_id:'original-answer'}}],subject:{id:'unchanged-subject'}};}
test('shared production taxonomy survives because CGU gets disjoint deterministic identities',()=>{
 const s=fixture(),original=structuredClone(s),r=scopeCguTaxonomy(s);
 assert.notEqual(r.taxonomy_releases[0].id,s.taxonomy_releases[0].id);assert.notEqual(r.taxonomy_releases[0].revision_no,s.taxonomy_releases[0].revision_no);assert(r.taxonomy_releases[0].revision_no>=1000000000&&r.taxonomy_releases[0].revision_no<2000000000);assert.match(r.taxonomy_releases[0].id,/^[a-f0-9-]{14}5[a-f0-9-]{21}$/);
 assert.deepEqual(r,scopeCguTaxonomy(s));assert.deepEqual(s,original);
 assert.equal(r.taxonomy_nodes[1].parent_id,r.taxonomy_nodes[0].id);assert.equal(r.taxonomy_nodes[0].parent_id,null);
 assert.equal(r.classifications[0].category_id,r.taxonomy_nodes[1].id);assert.equal(r.classifications[0].taxonomy_release_id,r.taxonomy_releases[0].id);
 assert.deepEqual(r.revisions,s.revisions);assert.deepEqual(r.subject,s.subject);
 assert.equal(r.classifications[0].topic_revision_id,s.classifications[0].topic_revision_id);assert.equal(r.classifications[0].rationale,s.classifications[0].rationale);
 assert.equal(r.taxonomy_releases[0].title,s.taxonomy_releases[0].title);
});
test('missing taxonomy dependencies refuse instead of publishing broken references',()=>{
 const s=fixture();s.taxonomy_nodes[1].parent_id='missing';assert.throws(()=>scopeCguTaxonomy(s),/UNKNOWN_CGU_TAXONOMY_NODE/);
 const t=fixture();t.classifications[0].taxonomy_release_id='missing';assert.throws(()=>scopeCguTaxonomy(t),/UNKNOWN_CGU_TAXONOMY_RELEASE/);
});
