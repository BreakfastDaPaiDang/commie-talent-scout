import {votingMonth, votingStartUtc, type Credit} from '../shared/voting.ts';
import {memberArchiveSql} from '../rules/person-identity.ts';

type ObservationRow = {id:string; account:string; archive:string; title:string; path:string; at:string; occurred:string|null};
type TaskRow = {id:string; account:string; archive:string|null; title:string; at:string; started:string; priority:string; refs:string};
type ArchiveRow = {id:string; account:string; title:string; path:string; at:string};
type Entry = Credit & {account:string};
const archivePath = `CASE WHEN a.type='org' THEN '/organizations' WHEN ${memberArchiveSql()} THEN '/members' ELSE '/' END || '?archive=' || a.id`;

export async function personnelCredits(db:D1Database, account:string|null, until:string, admin=false):Promise<Entry[]> {
  const observations = db.prepare(`WITH meaningful AS (
    SELECT o.id,o.author_id account,o.archive_id archive,CASE WHEN a.deleted=0 OR ?4=1 THEN a.name ELSE '已删除档案' END title,
      CASE WHEN a.deleted=0 OR ?4=1 THEN ${archivePath} ELSE '' END path,
      v.created_at at,v.occurred_at occurred,o.deleted_at observationDeleted,a.deleted_at archiveDeleted,
      min(?2,strftime('%Y-%m-%dT%H:%M:%fZ',v.created_at,'+8 hours','start of month','+1 month','-8 hours','-0.001 seconds')) cutoff,
      row_number() OVER(PARTITION BY o.id ORDER BY v.version) pos
    FROM observations o JOIN observation_versions v ON v.observation_id=o.id JOIN archives a ON a.id=o.archive_id
    WHERE (?1 IS NULL OR o.author_id=?1) AND v.created_at<=?2
      AND (length(trim(v.body,' 　。，、！？；：…·.,!?-0123456789'||char(9,10,13)))>0 OR EXISTS (
        SELECT 1 FROM version_attachments im WHERE im.observation_id=o.id AND im.content_version=v.version))
  ) SELECT id,account,archive,title,path,at,occurred FROM meaningful m WHERE pos=1 AND at>=?3
    AND COALESCE((SELECT e.kind='observation.deleted' FROM archive_events e WHERE e.archive_id=m.archive
      AND e.observation_id=m.id AND e.kind IN ('observation.deleted','observation.restored')
      AND e.created_at<=m.cutoff ORDER BY e.seq DESC LIMIT 1),m.observationDeleted<=m.cutoff,0)=0
    AND COALESCE((SELECT e.kind='archive.deleted' FROM archive_events e WHERE e.archive_id=m.archive
      AND e.kind IN ('archive.deleted','archive.restored') AND e.created_at<=m.cutoff ORDER BY e.seq DESC LIMIT 1),
      m.archiveDeleted<=m.cutoff,0)=0 ORDER BY at,id`).bind(account,until,votingStartUtc,Number(admin));
  const tasks = db.prepare(`WITH finished AS (
    SELECT e.*,row_number() OVER(PARTITION BY e.task_id ORDER BY e.created_at,e.rowid) pos
    FROM work_task_events e WHERE e.kind IN ('task.completed','completed') AND e.created_at<=?2
  ) SELECT t.id,e.actor_id account,
    CASE WHEN json_type(e.after_json,'$.archive_id') IS NOT NULL THEN json_extract(e.after_json,'$.archive_id') ELSE t.archive_id END archive,
    COALESCE(json_extract(e.after_json,'$.title'),t.title) title,e.created_at at,
    COALESCE((SELECT max(r.created_at) FROM work_task_events r WHERE r.task_id=t.id AND r.kind='task.reopened' AND r.created_at<e.created_at),t.created_at) started,
    COALESCE(json_extract(e.after_json,'$.priority'),(SELECT json_extract(edit.before_json,'$.priority') FROM work_task_events edit
      WHERE edit.task_id=t.id AND edit.kind='task.edited' AND edit.created_at>e.created_at ORDER BY edit.created_at LIMIT 1),t.priority) priority,
    COALESCE(json_extract(e.after_json,'$.result_references'),CASE WHEN t.completed_at=e.created_at THEN t.result_references_json END,'[]') refs
    FROM finished e JOIN work_tasks t ON t.id=e.task_id WHERE pos=1 AND (?1 IS NULL OR e.actor_id=?1) AND e.created_at>=?3
    UNION ALL SELECT t.id,t.owner_id,t.archive_id,t.title,t.completed_at,t.created_at,t.priority,t.result_references_json
    FROM work_tasks t WHERE t.status='completed' AND (?1 IS NULL OR t.owner_id=?1) AND t.completed_at BETWEEN ?3 AND ?2
      AND NOT EXISTS(SELECT 1 FROM finished e WHERE e.task_id=t.id) ORDER BY at,id`).bind(account,until,votingStartUtc);
  // Replay open intervals, including later reopenings. A closure after maturity cannot undo earned credit.
  const archives = db.prepare(`WITH starts AS (
    SELECT a.id,a.created_by account,CASE WHEN a.deleted=0 OR ?4=1 THEN a.name ELSE '已删除档案' END title,
      CASE WHEN a.deleted=0 OR ?4=1 THEN ${archivePath} ELSE '' END path,a.created_at start FROM archives a
    WHERE (?1 IS NULL OR a.created_by=?1) AND a.created_at<=?2 AND (a.type='org' OR
      COALESCE((SELECT COALESCE(json_extract(e.after_json,'$.person_role'),CASE json_extract(e.after_json,'$.status') WHEN '已入伙' THEN 'member' ELSE 'external' END)
        FROM archive_events e WHERE e.archive_id=a.id AND e.kind='archive.created' ORDER BY seq LIMIT 1),
        CASE WHEN ${memberArchiveSql()} THEN 'member' ELSE 'external' END)='external')
  ), opened AS (SELECT id,start FROM starts UNION ALL SELECT e.archive_id,e.created_at FROM archive_events e JOIN starts s ON s.id=e.archive_id
    WHERE (e.kind='archive.reopened' OR (e.kind='archive.restored' AND
      COALESCE((SELECT prev.kind FROM archive_events prev WHERE prev.archive_id=e.archive_id AND prev.seq<e.seq
        AND prev.kind IN ('archive.closed','archive.reopened') ORDER BY prev.seq DESC LIMIT 1),'archive.reopened')='archive.reopened')) AND e.created_at<=?2),
  matured AS (SELECT o.id,min(strftime('%Y-%m-%dT%H:%M:%fZ',o.start,'+30 days')) at FROM opened o
    WHERE NOT EXISTS (SELECT 1 FROM archive_events e WHERE e.archive_id=o.id AND e.kind IN ('archive.closed','archive.deleted')
      AND e.created_at>=o.start AND julianday(e.created_at)<julianday(o.start)+30) GROUP BY o.id)
  SELECT s.id,s.account,s.title,s.path,m.at FROM starts s JOIN matured m ON m.id=s.id WHERE m.at BETWEEN ?3 AND ?2`).bind(account,until,votingStartUtc,Number(admin));
  const [obs,done,mature] = await Promise.all([observations.all<ObservationRow>(),tasks.all<TaskRow>(),archives.all<ArchiveRow>()]);
  return reconcileCredits(obs.results,done.results,mature.results);
}

export function reconcileCredits(observations:ObservationRow[], tasks:TaskRow[], archives:ArchiveRow[]):Entry[] {
  const entries:Entry[]=archives.map(a=>({account:a.account,at:a.at,kind:'archive',points:1,title:a.title,url:a.path}));
  const observed=new Set<string>(), byId=new Map<string,ObservationRow>(), awarded=new Map<string,number>();
  for(const o of observations) {
    byId.set(o.id,o);
    const key=[o.account,o.archive,votingMonth(o.at)].join('/');
    if(observed.has(key)) continue;
    observed.add(key);
    awarded.set(o.id,1);
    entries.push({account:o.account,at:o.at,kind:'observation',points:1,title:o.title,url:o.path?o.path+'&observation='+o.id:''});
  }
  for(const task of tasks) {
    const refs=JSON.parse(task.refs) as {observation_id:string}[];
    const fresh=refs.map(r=>byId.get(r.observation_id)).filter((o):o is ObservationRow=>
      !!o && o.account===task.account && o.archive===task.archive && o.at>=task.started && o.at<=task.at &&
      (!o.occurred || Date.parse(o.occurred)>=Date.parse(task.started)));
    const value=task.priority==='P2'?1:2;
    const credited=fresh.reduce((sum,o)=>sum+(awarded.get(o.id)??0),0);
    const points=Math.max(0,value-credited);
    if(points && fresh.length) awarded.set(fresh[0].id,(awarded.get(fresh[0].id)??0)+points);
    entries.push({account:task.account,at:task.at,kind:'task',points,title:task.title,url:'/tasks?task='+task.id});
  }
  return entries;
}
