type CurriculumNode = {id:string;parent_id:string|null;topic_revision_id:string|null};
/** Project only explicit public navigation metadata matching this release's subtree.
 * No arbitrary subject context, proficiency, or access policy reaches the client. */
export function optionalPreparation(context:unknown,nodes:CurriculumNode[]):{unit_node_id:string;topic_revision_ids:string[]}|undefined {
 if(!context||typeof context!=='object')return undefined;
 const value=(context as any).optional_preparation;
 if(!value||typeof value.unit_node_id!=='string'||!Array.isArray(value.topic_revision_ids)||!value.topic_revision_ids.length||value.topic_revision_ids.some((id:unknown)=>typeof id!=='string'))return undefined;
 const unit=nodes.find(n=>n.id===value.unit_node_id);if(!unit||unit.topic_revision_id!==null)return undefined;
 const ids=new Set([unit.id]),stack=[unit.id];
 while(stack.length){const parent=stack.pop();for(const node of nodes.filter(n=>n.parent_id===parent)){if(!ids.has(node.id)){ids.add(node.id);stack.push(node.id);}}}
 const actual=new Set(nodes.filter(n=>ids.has(n.id)&&n.topic_revision_id!==null).map(n=>n.topic_revision_id!));
 const expected=new Set<string>(value.topic_revision_ids);
 if(!actual.size||expected.size!==value.topic_revision_ids.length||actual.size!==expected.size||[...actual].some(id=>!expected.has(id)))return undefined;
 return {unit_node_id:unit.id,topic_revision_ids:[...actual]};
}
