import type {Evidence,TagBinding,TagLabel} from '../shared/tags.ts';
export type {Evidence,TagBinding,TagLabel} from '../shared/tags.ts';
import {z} from 'zod';
import {Failure,type Actor,type Env} from './types.ts';

export const evidenceInput=z.object({kind:z.enum(['observation','self_statement','member_instruction']),note:z.string().trim().min(1).max(2000),observation_id:z.uuid().optional(),content_version:z.number().int().positive().optional()}).strict().refine(e=>!!e.observation_id===!!e.content_version&&(e.kind!=='observation'||!!e.observation_id),'观察来源须同时提供记录 ID 与实际读取的版本');



const sourceVisible="((EXISTS(SELECT 1 FROM archives ar WHERE ar.id=src.archive_id AND ar.deleted=0) AND (src.deleted=0 OR src.author_id=?)) OR ?='admin')";
// Trusted SQL expressions only; the actor is supplied through the two bind parameters.
export function evidenceVisibilitySql(expression:string){return `(json_array_length(${expression})=0 OR EXISTS(SELECT 1 FROM json_each(${expression}) ev WHERE json_extract(ev.value,'$.observation_id') IS NULL OR EXISTS(SELECT 1 FROM observations src WHERE src.id=json_extract(ev.value,'$.observation_id') AND ${sourceVisible})))`;}
export const bindingJson=`json_object('tag_id',t.id,'category_id',c.id,'type',c.type,'category_name',c.name,'category_description',c.description,'name',t.name,'description',t.description,'definition_version',t.version,'category_version',c.version,'color',c.color,'enabled',t.enabled,'category_enabled',c.enabled,'deleted',t.deleted,'category_deleted',c.deleted,'merged_into',t.merged_into,'added_by',b.added_by,'added_at',b.added_at,'confirmed_by',b.confirmed_by,'confirmed_at',b.confirmed_at,'evidence',json(b.evidence_json),'focus',b.focus)`;

// Correlated with one archive (a) after pagination. Only labels leave SQLite.
// Resolve evidence first so hidden labels affect neither focus nor totals.
export const tagSummarySql = `(
  WITH labels AS (
    SELECT t.id tag_id, c.name category_name, t.name, c.color, b.focus, b.evidence_json evidence
    FROM archive_tags b JOIN tags t ON t.id=b.tag_id JOIN tag_categories c ON c.id=t.category_id
    WHERE a.closed=0 AND a.deleted=0 AND b.archive_id=a.id
    UNION ALL
    SELECT s.tag_id, json_extract(s.data_json,'$.category_name'), json_extract(s.data_json,'$.name'),
           c.color, json_extract(s.data_json,'$.focus'), json_extract(s.data_json,'$.evidence')
    FROM archive_tag_snapshots s JOIN tags t ON t.id=s.tag_id JOIN tag_categories c ON c.id=t.category_id
    WHERE (a.closed=1 OR a.deleted=1) AND s.archive_id=a.id
      AND s.close_version=CASE WHEN a.deleted=1 THEN a.deleted_snapshot_version ELSE a.tag_snapshot_version END
  ), visible_labels AS (
    SELECT tag_id, category_name, name, color, focus, count(*) OVER() total, max(focus) OVER() any_focus
    FROM labels WHERE ${evidenceVisibilitySql('evidence')}
  ), top_labels AS (
    SELECT * FROM visible_labels WHERE any_focus=0 OR focus>0
    ORDER BY focus, category_name, name, tag_id LIMIT 3
  )
  SELECT json_object('total', coalesce(max(total),0), 'tags', json_group_array(json_object(
    'tag_id',tag_id,'category_name',category_name,'name',name,'color',color,'focus',focus)))
  FROM top_labels
)`;

// A source reference controls every derived rendering, including immutable historical snapshots.
export class TagState {
 constructor(readonly env:Env,readonly actor:Actor){}
 async visible(binding:TagBinding):Promise<TagBinding|null>{
  return (await this.visibleBindings([binding]))[0]??null;
 }
 private async visibleBindings(bindings:TagBinding[]){
  const ids=new Set<string>();
  for(const b of bindings)for(const e of b.evidence)if(e.observation_id)ids.add(e.observation_id);
  if(!ids.size)return bindings;
  const rows=await this.env.DB.prepare(`SELECT src.id FROM observations src
   WHERE src.id IN (SELECT value FROM json_each(?)) AND ${sourceVisible}`)
   .bind(JSON.stringify([...ids]),this.actor.id,this.actor.role).all<{id:string}>();
  const allowed=new Set(rows.results.map(r=>r.id));
  return bindings.flatMap(binding=>{
   const evidence=binding.evidence.filter(e=>!e.observation_id||allowed.has(e.observation_id));
   return !binding.evidence.length||evidence.length?[{...binding,evidence}]:[];
  });
 }
 async raw(archiveId:string,closed=false,snapshotVersion?:number|null):Promise<TagBinding[]>{
  const rows=closed?await this.env.DB.prepare('SELECT s.data_json,t.enabled,c.enabled category_enabled,t.deleted,c.deleted category_deleted,t.merged_into,c.color FROM archive_tag_snapshots s JOIN tags t ON t.id=s.tag_id JOIN tag_categories c ON c.id=t.category_id WHERE s.archive_id=? AND s.close_version=?').bind(archiveId,snapshotVersion??0).all<{data_json:string;enabled:number;category_enabled:number;deleted?:number;category_deleted?:number;merged_into:string|null;color:string}>():await this.env.DB.prepare(`SELECT ${bindingJson} data_json FROM archive_tags b JOIN tags t ON t.id=b.tag_id JOIN tag_categories c ON c.id=t.category_id WHERE b.archive_id=?`).bind(archiveId).all<{data_json:string}>();
  return rows.results.map(({data_json,...current})=>({...JSON.parse(data_json),...current} as TagBinding)).sort((a,b)=>`${a.category_name}：${a.name}:${a.tag_id}`.localeCompare(`${b.category_name}：${b.name}:${b.tag_id}`,'zh'));
 }
 async list(archiveId:string,closed=false,snapshotVersion?:number|null){const raw=await this.raw(archiveId,closed,snapshotVersion);return this.visibleBindings(raw);}
 async summary(archiveId:string,closed=false,snapshotVersion?:number|null){
  const source=closed?"SELECT json_set(s.data_json,'$.color',c.color) data_json FROM archive_tag_snapshots s JOIN tags t ON t.id=s.tag_id JOIN tag_categories c ON c.id=t.category_id WHERE s.archive_id=? AND s.close_version=?":`SELECT ${bindingJson} data_json FROM archive_tags b JOIN tags t ON t.id=b.tag_id JOIN tag_categories c ON c.id=t.category_id WHERE b.archive_id=?`;
  const rows=await this.env.DB.prepare(`WITH source AS (${source}), visible AS (SELECT data_json FROM source WHERE ${evidenceVisibilitySql("json_extract(data_json,'$.evidence')")}), ranked AS (SELECT data_json,count(*) OVER() total,max(json_extract(data_json,'$.focus')) OVER() any_focus FROM visible) SELECT json_extract(data_json,'$.tag_id') tag_id,json_extract(data_json,'$.category_name') category_name,json_extract(data_json,'$.name') name,json_extract(data_json,'$.color') color,json_extract(data_json,'$.focus') focus,total FROM ranked WHERE any_focus=0 OR json_extract(data_json,'$.focus')>0 ORDER BY focus,category_name,name,tag_id LIMIT 3`).bind(archiveId,...(closed?[snapshotVersion??0]:[]),this.actor.id,this.actor.role).all<TagLabel&{total:number}>();
  return {tags:rows.results.map(({total:_,...t})=>t),total:rows.results[0]?.total??0};
 }
 async summaries(ids:string[]){
  const result=new Map<string,{tags:TagLabel[];total:number}>();if(!ids.length)return result;
  const rows=await this.env.DB.prepare(`SELECT a.id,${tagSummarySql} summary FROM archives a
   WHERE a.id IN (SELECT value FROM json_each(?))`).bind(this.actor.id,this.actor.role,JSON.stringify(ids)).all<{id:string;summary:string}>();
  for(const {id,summary} of rows.results)result.set(id,JSON.parse(summary));
  return result;
 }
 snapshot(archiveId:string,version:number){return this.env.DB.prepare(`INSERT INTO archive_tag_snapshots(archive_id,close_version,tag_id,data_json) SELECT b.archive_id,?,b.tag_id,${bindingJson} FROM archive_tags b JOIN tags t ON t.id=b.tag_id JOIN tag_categories c ON c.id=t.category_id WHERE b.archive_id=?`).bind(version,archiveId);}
 async validateEvidence(evidence:Evidence[],archiveId:string,requireRead:boolean){
  for(const e of evidence){if(!e.observation_id)continue;
   const row=await this.env.DB.prepare("SELECT 1 FROM observations o JOIN observation_versions v ON v.observation_id=o.id WHERE o.id=? AND o.archive_id=? AND v.version=? AND (o.deleted=0 OR o.author_id=? OR ?='admin')").bind(e.observation_id,archiveId,e.content_version!,this.actor.id,this.actor.role).first();
   if(!row)throw new Failure(400,'SOURCE_UNAVAILABLE','依据记录或版本不存在、属于其他档案，或当前不可读');
   if(requireRead&&!await this.env.DB.prepare('SELECT 1 FROM observation_reads WHERE credential_id=? AND observation_id=? AND content_version=?').bind(this.actor.credential_id,e.observation_id,e.content_version!).first())throw new Failure(409,'SOURCE_NOT_READ','请先实际读取所引用的观察版本，再确认依据');
  }
 }
 async filterEvent(value:unknown){
  if(!Array.isArray(value))return value;
  return this.visibleBindings(value as TagBinding[]);
 }
}
