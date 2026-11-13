/** Give the frozen CGU taxonomy its own identities; never overwrite shared taxonomy. */
const {createHash}=require('node:crypto');
const RELEASE='98c43134-66fc-5b0c-bcaf-d913dfea0201';
function scopedId(kind,source){
 const namespace=Buffer.from(RELEASE.replaceAll('-',''),'hex');
 const bytes=createHash('sha1').update(namespace).update('cgu-preview-taxonomy-v1:'+kind+':'+source).digest().subarray(0,16);
 bytes[6]=(bytes[6]&15)|80;bytes[8]=(bytes[8]&63)|128;
 const h=bytes.toString('hex');return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}
function scopeCguTaxonomy(snapshot){
 const releases=new Map(snapshot.taxonomy_releases.map(r=>[r.id,scopedId('release',r.id)]));
 const nodes=new Map(snapshot.taxonomy_nodes.map(n=>[n.release_id+':'+n.id,scopedId('node',n.release_id+':'+n.id)]));
 const release=id=>{if(!releases.has(id))throw Error('UNKNOWN_CGU_TAXONOMY_RELEASE');return releases.get(id);};
 const node=(r,id)=>{if(!nodes.has(r+':'+id))throw Error('UNKNOWN_CGU_TAXONOMY_NODE');return nodes.get(r+':'+id);};
 return {...snapshot,
  taxonomy_releases:snapshot.taxonomy_releases.map(r=>({...r,id:release(r.id),revision_no:1000000000+(Number.parseInt(createHash('sha256').update('cgu-preview-taxonomy-v1:'+r.id).digest('hex').slice(0,8),16)%1000000000)})),
  taxonomy_nodes:snapshot.taxonomy_nodes.map(n=>({...n,release_id:release(n.release_id),id:node(n.release_id,n.id),parent_id:n.parent_id===null?null:node(n.release_id,n.parent_id)})),
  classifications:snapshot.classifications.map(c=>({...c,taxonomy_release_id:release(c.taxonomy_release_id),category_id:node(c.taxonomy_release_id,c.category_id)})),
 };
}
module.exports={scopeCguTaxonomy};
