import {ScrollRegion} from './ScrollRegion';
import {ResourceEditor} from './ResourceEditor';
import type {RecommendationAPI} from '../shared/work-recommendations';
import React,{useEffect,useMemo,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {WorkOverviewDetail,type ObservationDraft} from './WorkOverviewDetail';
import type {WhiteResource} from '../shared/work-overview';
import {Modal,ModalActions} from './Modal';
import {experienceWidths,experienceTypes,experienceType,experienceLabel,dayMs,backlogForecast,overviewResourceDistribution,type WorkOverviewData,type OverviewPerson,type ExperienceSegment,type OverviewResource,type OverviewGap,type ExperienceType} from '../shared/work-overview';
import {KnowledgeStatistics} from './KnowledgeStatistics';
import type {KnowledgeApi} from '../shared/knowledge';
import {ForecastChart, ResourceChart} from './OverviewCharts';
import './work-overview.css';
import './overview-charts.css';

export type OverviewSave={entity:'resource'|'resource_delete'|'gap'|'placement'|'white_resource'|'current_need';id:string;expected_version:number;[key:string]:unknown};
export type WorkOverviewProps={knowledgeRead?:KnowledgeApi['read'];onResources?:()=>void;embedded?:boolean;report?:boolean;initialData?:WorkOverviewData;externalScope?:'all'|'person'|'org';externalRevision?:number;trend?:ReactNode;onObservationSaved?:()=>void;recommendations:RecommendationAPI;load:(type:'all'|'person'|'org')=>Promise<WorkOverviewData>;save:(input:OverviewSave)=>Promise<unknown>;onArchive:(person:OverviewPerson)=>void;onTask:(id:string)=>void;onCreateTask:(person:OverviewPerson,specific?:boolean)=>void;observe:(draft:ObservationDraft)=>Promise<unknown>;preview?:boolean};
type Editing={entity:'gap';value?:OverviewGap};
const resourceName=(resources:OverviewResource[],id:string)=>{const r=resources.find(r=>r.id===id);return r?r.name+(r.deleted?'（已删除）':''):'资源不可用';};
const fmt=(s:string)=>new Date(s).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
const duration=(n:number)=>n<1?'不足 1 天':`${Math.floor(n)}天`;
function Legend(){return <div className="wo-legend">{experienceTypes.map(t=><span key={t.id}><i style={{background:t.color}}/>{t.label}</span>)}</div>;}

export function WorkOverview({knowledgeRead,embedded=false,report=false,initialData,externalScope,externalRevision=0,trend,onObservationSaved,onResources,recommendations,load,save,onArchive,onTask,onCreateTask,observe,preview=false}:WorkOverviewProps){
 const pendingObservation=useRef<string|null>(null);
 const [detailGuard,setDetailGuard]=useState({dirty:false,busy:false});
 const [localScope,setScope]=useState<'person'|'org'>('person'),[data,setData]=useState<WorkOverviewData|null>(initialData??null),[loading,setLoading]=useState(!initialData),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 const scope=externalScope??localScope,Root=embedded?'div':'main';
 const [query,setQuery]=useState(''),[type,setType]=useState('all'),[onlyDue,setOnlyDue]=useState(false),[mode,setMode]=useState<'count'|'capacity'>('count'),[day,setDay]=useState(7);
 const [membersOnly,setMembersOnly]=useState(false);
 const [showResources,setShowResources]=useState(false);
 const [whiteEdit,setWhiteEdit]=useState<{observation_id:string;value?:WhiteResource}|null>(null);
 const [editing,setEditing]=useState<Editing|null>(null),[detail,setDetail]=useState<{person:OverviewPerson;segment:ExperienceSegment}|null>(null),[forecastList,setForecastList]=useState(false);
 useEffect(()=>{if(report)return;let active=true;setLoading(true);setError('');load(scope).then(d=>{if(active)setData(d);}).catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[load,scope,revision,externalRevision,report]);
 function selectDetail(next:{person:OverviewPerson;segment:ExperienceSegment}){if(detailGuard.busy)return;if(detailGuard.dirty&&!window.confirm('舍弃尚未保存的内容？'))return;setDetail(next);}
 function openArchive(person:OverviewPerson){if(detailGuard.busy)return;if(detailGuard.dirty&&!window.confirm('舍弃尚未保存的内容？'))return;onArchive(person);}
 const matching=useMemo(()=>data?.people.filter(p=>p.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())&&(!onlyDue||p.due_at<=data.as_of))??[],[data,query,onlyDue]);
 const candidates=useMemo(()=>matching.filter(p=>p.type==='org'||(p.person_role!=='member'&&p.status!=='已入伙')),[matching]);
 const timelinePeople=useMemo(()=>type==='all'?candidates:candidates.filter(p=>experienceType(p.status)===type),[candidates,type]);
 // The intake list ends at membership. Follow-up can continue for current members.
 const canFilterMembers=!report&&type==='all'&&scope!=='org';
 const forecastStage=canFilterMembers&&membersOnly?'member':type;
 const people=useMemo(()=>forecastStage==='all'?matching:matching.filter(p=>experienceType(p.status)===forecastStage),[matching,forecastStage]);
 const forecastFilters=[
   query&&`名称「${query}」`,
   type!=='all'&&(experienceTypes.find(t=>t.id===type)?.label??''),
   onlyDue&&'仅看已满30天'
 ].filter(Boolean) as string[];
 const forecast=useMemo(()=>backlogForecast(people,data?.as_of??new Date().toISOString()),[people,data]),distribution=useMemo(()=>data?overviewResourceDistribution(data):[],[data]);
 const maxDays=Math.max(0,...timelinePeople.map(p=>p.segments.reduce((sum,s)=>sum+s.days,0))),scaleDays=maxDays||1;
 const fullDays=Math.floor(maxDays),parts=Math.min(4,fullDays);
 const ticks=parts ? Array.from({length:parts+1},(_,i)=>Math.round(fullDays*i/parts)) : [0];
 const newEdit=(e:Editing)=>{setEditing(e);};
 async function saved(input:OverviewSave){await save(input);setEditing(null);setRevision(v=>v+1);}
 const selectedPerson=data?.people.find(p=>p.id===detail?.person.id),selectedSegment=selectedPerson?.segments.find(s=>s.id===detail?.segment.id);
 async function changed(input:OverviewSave){const result=await save(input);setRevision(v=>v+1);return result;}
 useEffect(()=>{const id=pendingObservation.current;if(!id||!data)return;for(const person of data.people){const segment=person.segments.find(s=>s.observation_id===id);if(segment){pendingObservation.current=null;setDetail({person,segment});break;}}},[data]);
 async function observed(input:ObservationDraft){const result=await observe(input);if(result&&typeof result==='object'&&'id' in result)pendingObservation.current=String(result.id);setRevision(v=>v+1);onObservationSaved?.();return result;}
 const unit=scope==='person'?'人':scope==='org'?'家':'个对象';
 const resourceLink=<a className="button quiet" href="/tools/resources" onClick={e=>{if(onResources){e.preventDefault();onResources();}}}>资源工具</a>;
 const resourceDetails=data&&<>
     <div className="wo-resource-tools"><div className="wo-switch">{(['count','capacity'] as const).map(m=><button key={m} aria-pressed={mode===m} onClick={()=>setMode(m)}>{m==='count'?'资源个数':'可接收人数'}</button>)}</div></div>
     <ResourceChart rows={distribution} mode={mode}/>
     <div className="wo-gaps"><div><b>阶段缺口</b><button className="button quiet" onClick={()=>newEdit({entity:'gap'})}>＋ 记录缺口</button></div>{data.gaps.filter(g=>!g.resolved).map(g=><button key={g.id} className="wo-gap" onClick={()=>newEdit({entity:'gap',value:g})}><strong>{g.work}</strong><span>{g.missing}</span></button>)}{!data.gaps.some(g=>!g.resolved)&&<p className="wo-caption">暂无已登记缺口</p>}</div>
 </>;
 const toolbar=!report&&<div className="wo-toolbar">
    {!embedded&&<div className="wo-switch" aria-label="对象范围">{(['person','org'] as const).map(t=><button key={t} aria-pressed={scope===t} onClick={()=>{setData(null);setScope(t);setDetail(null);}}>{t==='person'?'人员':'组织'}</button>)}</div>}
    <label className="wo-search"><span className="visually-hidden">搜索人员或组织</span><input placeholder="搜索名称" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <label className="wo-check"><input type="checkbox" checked={onlyDue} onChange={e=>setOnlyDue(e.target.checked)}/>仅看已满30天</label>
 </div>;
 return <Root className={`wo-page ${embedded?'wo-embedded':''} ${report?'wo-report':''}`}>
  {!embedded&&<header className="wo-heading"><div><h1>工作总览 {preview&&<small>示例数据</small>}</h1></div><Legend/><button className="button" disabled={loading} onClick={()=>setRevision(v=>v+1)}>刷新</button></header>}
  {!embedded&&toolbar}
  {error&&<p className="form-error" role="alert">{error}<button className="button quiet" onClick={()=>setRevision(v=>v+1)}>重试</button></p>}
  {loading&&<p role="status">正在读取工作记录…</p>}
  {data&&!loading&&<div className="wo-visuals">
   {!report&&trend}
   <section id="entry-progress" className="wo-panel wo-main" aria-label="人员经历"><header className="wo-panel-head"><div><h2>{scope==='org'?'组织经历':'入社进度'}</h2>{report?<Legend/>:embedded&&toolbar}</div></header>
    {!report&&<div className="wo-stages" role="group" aria-label="按当前阶段筛选档案">
      {[{id:'all',label:'全部',color:'var(--plot-ink)'},...experienceTypes.filter(t=>t.id!=='member')].map(stage=>{
        const count=stage.id==='all'?candidates.length:candidates.filter(p=>experienceType(p.status)===stage.id).length;
        return <button key={stage.id} type="button" aria-pressed={type===stage.id}
          style={{'--stage':stage.color} as CSSProperties} onClick={()=>{setMembersOnly(false);setType(type===stage.id?'all':stage.id);}}>
          <span>{stage.label}</span><b>{count}</b>
          <i aria-hidden="true"><span style={{width:`${100*count/Math.max(1,candidates.length)}%`}}/></i>
        </button>;
      })}
    </div>}

    <ScrollRegion className="wo-timeline-scroll" label="完整经历列表" rows=".wo-row" sticky=".wo-ruler" report={report}><div>
     <div className="wo-ruler"><div>{ticks.map(n=><span key={n} style={{left:`${n/scaleDays*87.5}%`}}>{n}天</span>)}</div></div>
     {timelinePeople.map(p=>{const widths=experienceWidths(p.segments,scaleDays);return <div className="wo-row" key={p.id}><div className="wo-person"><button onClick={()=>openArchive(p)}>{p.name}</button>{scope==='all'&&p.type==='org'&&<small>组织</small>}<span className={p.assignment==='assigned'?'':'wo-unassigned'}>{p.assignment==='conflict'?'多任务待核对':p.owner_name??'待分派'}</span>{p.due_at<=data.as_of&&<small>待联系</small>}{!p.history_complete&&<small className="wo-history-warning">状态历史需核对</small>}</div><div className="wo-track">{p.segments.map((s,i)=>{const palette=experienceTypes.find(t=>t.id===s.type)??{label:'其他',color:'#81776e',tint:'#ebe9e6'};const resourceNames=s.placements.flatMap(v=>v.resource_ids.map(id=>resourceName(data.resources,id)));return <button key={s.id} data-source={s.source} data-observation-id={s.observation_id??undefined} aria-pressed={detail?.person.id===p.id&&detail?.segment.id===s.id} className={`wo-segment ${s.current?'is-current':''}`} style={{width:`${widths[i]}%`,'--wo-color':palette.color,'--wo-tint':palette.tint} as CSSProperties} title={`${experienceLabel(s.status)} · ${fmt(s.start)} — ${fmt(s.end)} · ${duration(s.days)}`} aria-label={`${p.name} ${experienceLabel(s.status)} ${duration(s.days)} 第${i+1}段`} onClick={()=>selectDetail({person:p,segment:s})}><span className="wo-segment-content"><span className="wo-segment-head"><b>{experienceLabel(s.status)}</b><strong>{palette.label}</strong><em>{duration(s.days)}</em></span><span className="wo-segment-note">{[resourceNames.join(' · '),...s.placements.map(p=>p.note),s.observations.at(-1)?.body].filter(Boolean).join(' · ')||''}</span></span>{s.current&&<span className="wo-current-dot" aria-label="当前阶段"/>}</button>;})}</div></div>;})}
     {!timelinePeople.length&&<p className="wo-empty">{scope==='org'?'当前范围没有组织档案':'当前范围没有未入社人员或组织'}</p>}
    </div></ScrollRegion>
    {knowledgeRead&&!report&&<>
      <div className="wo-resource-access">
        <button type="button" aria-expanded={showResources} onClick={()=>setShowResources(v=>!v)}>
          资源与缺口 <span aria-hidden="true">{showResources?'−':'＋'}</span>
        </button>
        {resourceLink}
      </div>
      {showResources&&<section className="wo-resources wo-supplement" aria-label="资源与缺口">{resourceDetails}</section>}
    </>}
   </section>
   {report&&trend}<div className="wo-charts">
    {knowledgeRead&&!report
      ? <KnowledgeStatistics read={knowledgeRead} preview={preview}/>
      : <section className="wo-panel wo-resources" aria-label="资源与缺口">
          <header className="wo-panel-head"><h2>资源与缺口</h2>{resourceLink}</header>
          {resourceDetails}
        </section>}
    <ForecastChart asOf={data.as_of} stage={forecastStage} filters={forecastFilters}
      onClear={()=>{setQuery('');setType('all');setOnlyDue(false);setMembersOnly(false);}}
      membersOnly={membersOnly} onMembers={canFilterMembers?setMembersOnly:undefined}
      forecast={forecast} day={day} unit={forecastStage==='member'?'人':unit}
      onDay={setDay} onList={()=>setForecastList(true)}/>
   </div>
  </div>}
  {data&&selectedPerson&&selectedSegment&&<WorkOverviewDetail key={selectedPerson.id} person={selectedPerson} segment={selectedSegment} data={data} recommendations={recommendations} onInteractionState={setDetailGuard} refresh={()=>setRevision(v=>v+1)} select={segment=>setDetail({person:selectedPerson,segment})} close={()=>setDetail(null)} save={changed} observe={observed} archive={()=>onArchive(selectedPerson)} task={onTask} create={specific=>onCreateTask(selectedPerson,specific)} white={(observation_id,value)=>setWhiteEdit({observation_id,value})}/>}
  {data&&whiteEdit&&<WhiteResourceEditor source={whiteEdit} resources={data.resources} save={changed} close={()=>setWhiteEdit(null)}/>}

  {data&&forecastList&&<Modal title={`${day===0?'今天':`${day}天后`}待跟进`} onClose={()=>setForecastList(false)}>
    <div className="wo-detail">
      {!forecast[day].total&&<p className="wo-empty">当天暂无待跟进对象</p>}
      {people.filter(p=>Date.parse(p.due_at)<=Date.parse(data.as_of)+day*dayMs)
        .sort((a,b)=>Date.parse(a.due_at)-Date.parse(b.due_at)).map(p=>
          <div className="wo-followup-row" key={p.id}>
            <button onClick={()=>openArchive(p)}>{p.name}</button>
            <span>{experienceLabel(p.status)}</span>
            <span>{p.owner_name??(p.assignment==='conflict'?'多任务待核对':'待分派')}</span>
            <small>{fmt(p.due_at)}到期</small>
            {p.tasks.length?p.tasks.map(t=><button className="button" key={t.id} onClick={()=>onTask(t.id)}>{t.owner_id?'打开任务':'领取 / 分派'}</button>)
              :<button className="button" onClick={()=>onCreateTask(p)}>创建任务</button>}
          </div>)}
    </div>
  </Modal>}
  {editing&&data&&<OverviewEditor key={`${editing.entity}:${editing.value?.id??'new'}`} editing={editing} save={saved} close={()=>setEditing(null)}/>}
 </Root>;
}

function OverviewEditor({editing,save,close}:{editing:Editing;save:(v:OverviewSave)=>Promise<void>;close:()=>void}){
 const g=editing.value,id=useRef(g?.id??crypto.randomUUID());
 const [purpose,setPurpose]=useState<ExperienceType>(g?.purpose??'contact'),[work,setWork]=useState(g?.work??''),[missing,setMissing]=useState(g?.missing??''),[resolved,setResolved]=useState(g?.resolved??false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setError('');try{await save({entity:'gap',id:id.current,expected_version:g?.version??0,purpose,work,missing,resolved});}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <Modal title="记录阶段缺口" onClose={close} busy={busy}><form className="wo-editor" onSubmit={submit}><fieldset disabled={busy}><label>对应经历类型<select value={purpose} onChange={e=>setPurpose(e.target.value as ExperienceType)}>{experienceTypes.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label><label>为了完成什么工作<input required maxLength={1000} value={work} onChange={e=>setWork(e.target.value)}/></label><label>目前缺什么<textarea required maxLength={1000} rows={4} value={missing} onChange={e=>setMissing(e.target.value)}/></label><label className="wo-check"><input type="checkbox" checked={resolved} onChange={e=>setResolved(e.target.checked)}/>已经补齐</label></fieldset>{error&&<p className="form-error" role="alert">{error}</p>}<ModalActions><button className="button primary" disabled={busy}>{busy?'保存中…':'保存'}</button></ModalActions></form></Modal>;
}

function WhiteResourceEditor({source,resources,save,close}:{source:{observation_id:string;value?:WhiteResource};resources:OverviewResource[];save:(v:OverviewSave)=>Promise<unknown>;close:()=>void}){
 const v=source.value,id=useRef(v?.id??crypto.randomUUID()),[resourceId,setResourceId]=useState(v?.resource_id??''),[capacity,setCapacity]=useState(v?.capacity?.toString()??''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[newResource,setNewResource]=useState(false);
 async function submit(removed=false){if(busy)return;setBusy(true);setError('');try{await save({entity:'white_resource',id:id.current,expected_version:v?.version??0,observation_id:source.observation_id,resource_id:resourceId||null,capacity:capacity===''?null:Number(capacity),removed});close();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 if(newResource)return <ResourceEditor save={async input=>{await save(input);setResourceId(input.id);setNewResource(false);}} close={()=>setNewResource(false)}/>;
 return <Modal title={v?'补齐资源':'登记白色资源'} onClose={close} busy={busy}><form className="wo-editor" onSubmit={e=>{e.preventDefault();void submit();}}><fieldset disabled={busy}>{v&&<><label>关联资源<select aria-label="关联资源" value={resourceId} onChange={e=>setResourceId(e.target.value)}><option value="">暂未补齐</option>{resources.filter(r=>(r.active&&!r.deleted)||r.id===resourceId).map(r=><option key={r.id} value={r.id}>{r.name}{r.deleted?'（已删除）':''}</option>)}</select></label><button type="button" className="text-button" onClick={()=>setNewResource(true)}>＋ 新建资源</button></>}{!resourceId&&<label>可接收人数<input type="number" min="0" max="100000" step="1" placeholder="未填写" value={capacity} onChange={e=>setCapacity(e.target.value)}/></label>}</fieldset>{error&&<p className="form-error" role="alert">{error}</p>}<ModalActions><button className="button primary" disabled={busy}>{busy?'保存中…':v?'保存':'登记'}</button></ModalActions>{v&&!v.removed&&<button type="button" className="text-button wo-white-remove" disabled={busy} onClick={()=>void submit(true)}>撤下此项登记</button>}</form></Modal>;
}
