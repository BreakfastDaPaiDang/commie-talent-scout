export type Identity={id:string;name:string;username:string;role:'member'|'admin';eligible:boolean;membership_id:string|null;membership_name?:string|null;verified_at:string;environment:string;hasVotingRights?:()=>Promise<boolean>};
export async function requireVotingRights(actor:Identity) {
 if (!await actor.hasVotingRights?.()) throw new KnowledgeError(403,'ACTIVE_VOTE_REQUIRED','当前尚未取得投票权，可到统计页查看贡献和差额');
}
export type Env={KNOWLEDGE_DB:D1Database;IDENTITY:Fetcher;CATALOG_FILES?:R2Bucket;ENVIRONMENT:'staging'|'production';IDENTITY_ORIGIN:string;APP_ORIGIN:string};
export class KnowledgeError extends Error{
 constructor(readonly status:number,readonly code:string,message:string){super(message);}
}
export const uid=()=>crypto.randomUUID();
export const now=()=>new Date().toISOString();
export async function hash(value:string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('');}
export function canonical(value:unknown):string{
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';
 return JSON.stringify(value);
}
