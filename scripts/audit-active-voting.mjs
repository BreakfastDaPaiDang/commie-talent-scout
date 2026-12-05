// Read-only reconstruction against the two independently owned production databases.
import {cf,managementDatabase,projectConfig} from './lib/cloudflare-admin.mjs';
import {acceptedContributions} from '../knowledge/src/contributions.ts';
import {votingRecords} from '../app/server/voting.ts';

const {config}=projectConfig(), environment='production';
const databases=await cf('/accounts/'+config.account_id+'/d1/database?per_page=100');
const knowledge=databases.find(d=>d.name==='commie-knowledge-'+environment);
if(!knowledge) throw Error('Knowledge database unavailable');
const db=managementDatabase(config.env.production.d1_databases[0].database_id);
const knowledgeDb=managementDatabase(knowledge.uuid);
const env={DB:db,CATALOG_ORIGIN:'https://knowledge.dapaidang.org',CATALOG:{async fetch(req){
  const at=new URL(req.url).searchParams.get('at');
  return Response.json(await acceptedContributions(knowledgeDb,null,at));
}}};
const dates=['2026-11-30T15:59:59.999Z','2026-12-05T15:59:59.999Z'];
const snapshots=[];
for(const at of dates){
  const {records}=await votingRecords(env,{role:'admin'},true,at);
  const holders=records.filter(r=>r.held);
  snapshots.push(holders);
  if(!process.argv.includes('--summary')) console.log(JSON.stringify({at,held:holders.length,holders:holders.map(r=>({
    name:r.name,points:r.points,lastQualified:r.lastQualified,history:r.history,
    ...(process.argv.includes('--evidence')?{evidence:r.evidence}:{})
  }))},null,2));
}
const [nov,dec]=snapshots;
const newcomers=dec.filter(r=>!nov.some(old=>old.account===r.account));
console.log('November qualified:',nov.length,'December 5 holders:',dec.length,'new holders:',newcomers.length);
if(nov.length!==6 || dec.length!==7 || newcomers.length!==1 || newcomers[0].name!=='散言')
  throw Error('Historical baseline differs from issue #182; inspect the private contribution evidence.');
