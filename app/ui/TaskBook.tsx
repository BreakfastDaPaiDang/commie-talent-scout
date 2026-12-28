import {ShareLink} from './ShareLink';
import  {type ReactNode} from 'react';
import {Icon} from './icons';
import type {TaskProcessingState} from '../rules/task-book';
import './task-book.css';

export type TaskStage = TaskProcessingState;
export const taskStageLabels: Record<TaskStage,string> = {failed:'未完成关闭',cancelled:'已取消',ready:'待提交',active:'进行中',waiting:'待接取',closed:'已完成'};
export function RelatedTasksFrame({history=false,onHistory,hasHistory,empty,create,children}:{
 history?:boolean;onHistory?:(value:boolean)=>void;hasHistory?:boolean;empty?:boolean;create?:{href:string}|{onClick:()=>void};children?:ReactNode;
}){
 const createLabel=empty?<><span className="related-task-create-mark" aria-hidden="true">＋</span>新建任务</>:'＋ 新建关联任务';
 const createAction=create && ('href' in create
  ? <a className="text-button" href={create.href}>{createLabel}</a>
  : <button className="text-button" type="button" onClick={create.onClick}>{createLabel}</button>);
 return <section className={empty ? 'related-tasks is-empty' : 'related-tasks'} aria-label={history?'已关闭关联任务':'关联任务'}>
  {empty && <div className="related-tasks-empty"><span>关联任务 0</span>{createAction}</div>}
  {onHistory && (history || hasHistory) && <header><button className="text-button" type="button" onClick={()=>onHistory(!history)}>{history?'返回开启任务':'查看已关闭任务'}</button></header>}
  <div className="related-task-list">{!empty && createAction}{children}</div>
 </section>;
}
export function DetailActions({children,className=''}:{children:ReactNode;className?:string}){return <div className={'task-scene-actions '+className}>{children}</div>;}
export function ObservationReferenceOption({id,author,time,preview,checked,onChange}:{id:string;author:string;time:string;preview:string;checked:boolean;onChange:()=>void}){
 return <label className={`task-observation-option${checked?' is-selected':''}`} data-observation-id={id}><input type="checkbox" checked={checked} onChange={onChange} aria-label={`引用 ${author} ${time} 的观察`}/><span className="task-reference-copy"><span className="task-reference-heading"><span><strong>{author}</strong><time>{time}</time></span><span className="task-reference-state" aria-hidden="true">{checked?'已引用':'选择'}</span></span><span className="task-reference-preview">{preview}</span></span></label>;
}
export function TaskMark({stage}: {stage:TaskStage}) {
 return <span className={`task-mark task-mark-${stage}`} aria-hidden="true">{stage==='closed'?'✓':stage==='ready'||stage==='active'?'?':'!'}</span>;
}
export function TaskBookLayout({left,detail,selected}: {left:ReactNode;detail:ReactNode;selected:boolean}) {
 return <div className={`task-workspace-grid ${selected?'has-selection':''}`}><div className="task-book-left">{left}</div>{detail}</div>;
}
export function TaskBookSection({title, count, partial, controls, filters, children}: {
 title: string;
 count: number;
 partial: boolean;
 controls?: ReactNode;
 filters?: ReactNode;
 children: ReactNode;
}) {
 return <section className="task-index-panel" aria-label={title}>
  <header className="task-book-toolbar">
   <h2>{title}</h2><small>（{count}{partial ? '＋' : ''}）</small>
   {controls}
  </header>
  {filters}
  <div className="task-index">{children}</div>
 </section>;
}
export function TaskCompletionRecord({month,total,p0,p1}:{month:number;total:number;p0:number;p1:number}){
 return <section className="task-completion-record" aria-label="我的完成记录"><div className="task-progress-month"><span>本月完成</span><div><strong>{month}</strong><span>项</span></div><small>其中 P0 {p0} 项 · P1 {p1} 项</small></div><div className="task-progress-total"><span>累计完成</span><div><strong>{total}</strong><span>项</span></div><small><a href="/statistics#voting">贡献得分与投票权</a></small></div></section>;
}
export function TaskRecommendationCard({title,kind,labels,subject,deadline,purpose,portrait,onSelect,onRefresh}: {title?:string;kind?:string;labels?:string[];subject?:string;deadline?:string;purpose?:string;portrait?:ReactNode;onSelect?:()=>void;onRefresh?:()=>void}) {
 return <section className="task-recommendation"><header><span className="task-star" aria-hidden="true">★</span><h2>推荐任务 <small>（测试版）</small></h2>{onRefresh&&<button className="text-button" onClick={onRefresh}>换一换 <Icon name="history" size={15}/></button>}</header>{title?<div className="task-recommendation-body"><div className="task-recommendation-portrait">{portrait??<TaskMark stage="waiting"/>}</div><div className="task-recommendation-copy"><div className="task-recommendation-labels">{(labels??(kind?[kind]:[])).map(label=><span className="task-kind" key={label}>{label}</span>)}</div><h3>{title}</h3>{subject&&<small>{subject}</small>}{deadline&&<time>{deadline}</time>}</div><div className="task-recommendation-note">{purpose&&<p>{purpose}</p>}<button className="button primary" onClick={onSelect}>查看详情</button></div></div>:<p className="task-recommendation-empty">暂无待接取任务</p>}</section>;
}

export function TaskListRow({stage,title,kind,labels,priority,subject,owner,deadline,remaining,urgent,selected,onSelect,onDismiss,compact=false}: {compact?:boolean;stage:TaskStage;title:ReactNode;kind:string;labels?:string[];priority?:string;subject?:ReactNode;owner?:ReactNode;deadline:string;remaining?:string;urgent?:boolean;selected:boolean;onSelect:()=>void;onDismiss?:()=>void}) {
 if(compact)return <div className={`task-list-row compact ${selected?'selected':''} stage-${stage}`}><button type="button" className="task-index-item" onClick={onSelect} aria-pressed={selected}><TaskMark stage={stage}/><strong>{title}</strong><span className="task-compact-owner">{owner??'尚未领取'}</span><span className="task-index-status task-status-icon" role="img" aria-label={taskStageLabels[stage]} title={taskStageLabels[stage]}><Icon name={stage==='active'?'progress':stage==='waiting'?'history':stage==='failed'?'warning':stage==='cancelled'?'close':stage==='ready'?'file':'check'} size={20}/></span></button></div>;
 return <div className={`task-list-row ${selected?'selected':''} stage-${stage}`}><button type="button" className="task-index-item" onClick={onSelect} aria-pressed={selected}>
  <TaskMark stage={stage}/><span className="task-row-content"><span className="task-row-title"><strong>{title}</strong>{priority&&<span className={`task-priority priority-${priority.toLowerCase()}`} aria-label={`优先级 ${priority}`}>{priority}</span>}{(labels?.length?labels:[kind]).map(label=><span className="task-kind" key={label}>{label}</span>)}</span><span className="task-row-meta">{subject && <span>{subject}</span>}<time className={urgent?'urgent':''}><Icon name="history" size={14}/>{deadline}{remaining&&<em>（{remaining}）</em>}</time>{owner&&<span><Icon name="people" size={14}/>{owner}</span>}</span></span><span className="task-index-status">{taskStageLabels[stage]}</span>
 </button>{onDismiss&&<div className="task-row-closure"><span>这项任务已关闭。</span><button className="text-button" onClick={onDismiss}>收起任务 <Icon name="close" size={13}/></button></div>}</div>;
}
export function TaskDetailCard({stage,title,kind,code,edit,sharePath,assignment,claim,labels,priority,metadata,features,purpose,delivery,evidence,result,actions,children}: {stage:TaskStage;title:string;kind:string;code:string;edit?:ReactNode;sharePath?:string;assignment?:ReactNode;claim?:ReactNode;labels?:string[];priority?:string;metadata:{label:string;icon:string;value:ReactNode}[];features?:ReactNode;purpose:string;delivery:string;evidence?:ReactNode;result?:ReactNode;actions?:ReactNode;children?:ReactNode}) {
 return <article className={`task-scene stage-${stage}`}><header className="task-scene-head"><div className="task-scene-top"><span>任务 <span className="task-separator">/</span> {kind}</span><span className="task-scene-id">#{code}</span>{edit}</div><div className="task-scene-title-row"><h2>{title}</h2>{priority&&<span className={`task-priority priority-${priority.toLowerCase()}`} aria-label={`优先级 ${priority}`}>{priority}</span>}</div><div className="task-scene-status-row"><div className="task-label-list" aria-label="任务标签">{labels?.map(label=><span className="task-kind" key={label}>{label}</span>)}</div><div className={`task-scene-badge stage-${stage}`}><TaskMark stage={stage}/><span>{taskStageLabels[stage]}</span></div></div></header>
 <dl className="task-scene-meta-grid">{metadata.map(item=><div key={item.label}><dt><Icon name={item.icon} size={17}/>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>
 {features&&<div className="task-object-features">{features}</div>}<section className="task-scene-section"><h3><Icon name="file" size={22}/>任务目的</h3><p>{purpose}</p></section>
 <section className="task-scene-section task-scene-delivery"><h3><Icon name="check" size={22}/>交付要求</h3><p>{delivery}</p></section>{evidence}{result}
 {(actions||sharePath||assignment||claim)&&<DetailActions className={claim?'task-claim-actions':'task-flat-actions'}>{claim?<div className="task-action-stack">{sharePath&&<ShareLink key={sharePath} path={sharePath} label="分享任务" text="分享任务"/>}{assignment}</div>:<>{sharePath&&<ShareLink key={sharePath} path={sharePath} label="分享任务" text="分享任务"/>}{assignment}</>}{claim}{actions}</DetailActions>}{children}
 </article>;
}

export function TaskBoardColumn({stage,title,subtitle,count,children}: {stage:TaskStage;title:string;subtitle:string;count:number;children:ReactNode}) {
 return <section className={`task-board-column stage-${stage}`} aria-label={title}><header><div className="task-board-column-title"><TaskMark stage={stage}/><div><h2>{title} <small>{count}</small></h2><p>{subtitle}</p></div></div></header><div className="task-board-column-list">{children}</div></section>;
}

export function TaskBoardCard({stage,title,subject,owner,initiator,labels,priority,deadline,overdue,result,selected,onSelect,action}: {stage:TaskStage;title:ReactNode;subject?:ReactNode;owner?:ReactNode;initiator?:ReactNode;labels?:string[];priority?:string;deadline:string;overdue?:boolean;result?:string;selected?:boolean;onSelect:()=>void;action?:ReactNode}) {
 return <article className={`task-board-card stage-${stage} ${selected?'selected':''} ${overdue?'overdue':''}`}><button type="button" className="task-board-card-main" onClick={onSelect} aria-pressed={selected}><div className="task-board-card-head"><TaskMark stage={stage}/><h3>{title}</h3>{priority&&<span className={`task-priority priority-${priority.toLowerCase()}`}>{priority}</span>}</div>{subject && <div className="task-board-card-subject">{subject}</div>}<div className="task-board-card-meta">{owner&&<span><Icon name="people" size={14}/>{owner}</span>}{initiator&&<span><span className="task-board-meta-label">发起</span>{initiator}</span>}<time className={overdue?'urgent':''}><Icon name="history" size={14}/>{overdue?'已逾期 · ':''}{deadline}</time></div><div className="task-board-card-foot">{labels?.map(label=><span className="task-board-label" key={label}>{label}</span>)}{result&&<span className="task-board-result">{result}</span>}</div></button>{action&&<div className="task-board-card-action">{action}</div>}</article>;
}
