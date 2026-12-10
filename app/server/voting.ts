import {catalogOrigin} from './catalog-bridge.ts';
import {memberArchiveSql} from '../rules/person-identity.ts';
import {summarizeVoting, votingMonth, type Credit, type VotingOverview} from '../shared/voting.ts';
import {personnelCredits} from './voting-contributions.ts';
import {Failure, now, type Actor, type Env} from './types.ts';

type Account = {id:string; name:string; frozen:number; identity_kind:string; membership:string|null};
type Accepted = {account:string; document_id:string; version_id:string; at:string; title:string};
type Knowledge = {accepted:Accepted[]; adopted:number; pending:number};

export const votingMemberSql = `SELECT a.id FROM archives a JOIN members m ON m.id=a.linked_account_id
  WHERE a.linked_account_id=? AND ${memberArchiveSql()} AND a.closed=0 AND a.deleted=0 AND m.frozen=0 AND m.identity_kind='human'`;

async function knowledgeFacts(env:Env, actor:Actor, all:boolean, at:string):Promise<Knowledge> {
  if(!env.CATALOG || !env.CATALOG_ORIGIN) throw new Failure(503,'KNOWLEDGE_UNAVAILABLE','暂时无法核对知识贡献，请稍后重试');
  const url=new URL('/api/voting-contributions',catalogOrigin(env));
  url.searchParams.set('at',at);
  if(all) url.searchParams.set('all','1');
  const response=await env.CATALOG.fetch(new Request(url,{headers:actor.catalog_headers,redirect:'manual',signal:AbortSignal.timeout(10000)}));
  if(!response.ok) throw new Failure(503,'KNOWLEDGE_UNAVAILABLE','暂时无法核对知识贡献，请稍后重试');
  return response.json<Knowledge>();
}

export async function votingRecords(env:Env, actor:Actor, all=false, at=now(), eligibilityOnly=false) {
  if(all && actor.role!=='admin') throw new Failure(403,'ADMIN_REQUIRED','只有管理员可查看全员资格');
  const id=all?null:actor.id, month=votingMonth(at);
  const accounts=(await env.DB.prepare(`SELECT m.id,m.name,m.frozen,m.identity_kind,a.id membership
    FROM members m LEFT JOIN archives a ON a.linked_account_id=m.id AND ${memberArchiveSql()} AND a.closed=0 AND a.deleted=0
    WHERE (?1 IS NULL OR m.id=?1) ORDER BY m.name,m.id`).bind(id).all<Account>()).results;
  const threshold=Number(env.ACTIVE_VOTING_THRESHOLD??3);
  if(!Number.isSafeInteger(threshold)||threshold<1) throw new Failure(503,'VOTING_CONFIGURATION','投票门槛配置无效');
  const eligible=(a:Account)=>a.identity_kind==='human' && !a.frozen && !!a.membership;
  const credits=await personnelCredits(env.DB,id,at,actor.role==='admin');
  // Personnel points alone can prove a positive vote; a missing knowledge source can never prove a negative.
  const own=accounts[0];
  const localSuffices=eligibilityOnly && !all && own && eligible(own) &&
    summarizeVoting(own.id,own.name,own.membership,true,credits,month,threshold).held;
  const knowledge=(all || accounts.some(eligible)) && !localSuffices
    ? await knowledgeFacts(env,actor,all,at) : {accepted:[],pending:0,adopted:0};
  for(const k of knowledge.accepted) credits.push({account:k.account,at:k.at,kind:'knowledge',points:2,title:k.title,
    url:'/knowledge?scope=main&document='+k.document_id+'&version='+k.version_id});
  const byAccount=new Map<string,Credit[]>();
  for(const c of credits){
    const entries=byAccount.get(c.account);
    if(entries)entries.push(c);else byAccount.set(c.account,[c]);
  }
  return {records:accounts.map(a=>summarizeVoting(a.id,a.name,a.membership,eligible(a),byAccount.get(a.id)??[],month,threshold)),
    adopted:knowledge.adopted,pending:knowledge.pending};
}

export async function hasVotingRights(env:Env,actor:Actor) {
  return (await votingRecords(env,actor,false,now(),true)).records[0]?.held ?? false;
}

export async function votingOverview(env:Env,actor:Actor):Promise<VotingOverview> {
  const at=now(),month=votingMonth(at);
  const [voting,counts]=await Promise.all([votingRecords(env,actor,false,at),env.DB.prepare(`
    SELECT (SELECT count(DISTINCT o.archive_id) FROM observations o JOIN archives a ON a.id=o.archive_id
      WHERE o.deleted=0 AND a.deleted=0 AND strftime('%Y-%m',o.created_at,'+8 hours')=?1) followed,
    (SELECT count(DISTINCT t.archive_id) FROM work_tasks t WHERE t.kind='monthly' AND t.status='open' AND t.period_key=?1) pendingFollowUp,
    (SELECT count(*) FROM work_tasks WHERE status='completed' AND strftime('%Y-%m',completed_at,'+8 hours')=?1) completed,
    (SELECT count(*) FROM work_tasks WHERE status='open') open`).bind(month).first<{followed:number;pendingFollowUp:number;completed:number;open:number}>()]);
  return {record:voting.records[0],totals:{...counts!,adopted:voting.adopted,pendingKnowledge:voting.pending}};
}
