import React,{useEffect,useState} from 'react';
import {monthDistance,votingMonth,type VotingOverview,type VotingRecord} from '../shared/voting';
import {Icon} from './icons';
import './voting-rights.css';

export function votingStatus(r:VotingRecord) {
  if(!r.membership) return '未绑定正式社员';
  if(!r.eligible) return '账号无投票资格';
  if(!r.held) return '尚未取得';
  return r.points>=r.threshold?'本月达标 · 持权':'宽限期 · 持权';
}
export function VotingEvidence({record:r, personal=false}:{record:VotingRecord;personal?:boolean}) {
  const months=[...new Set([r.month,...r.history.map(h=>h.month)])];
  const [selected,setSelected]=useState(r.month);
  const rows=personal?r.evidence:r.evidence.filter(e=>votingMonth(e.at)===selected);
  return <details className="voting-evidence"><summary>{personal?'贡献依据':'核对贡献依据'}</summary>
    {!personal&&<label>计分月份 <select value={selected} onChange={e=>setSelected(e.target.value)}>{months.map(m=><option key={m}>{m}</option>)}</select></label>}
    {rows.length?<ul>{rows.map(e=><li key={e.url+e.at}>{e.url?<a href={e.url}>{({archive:'建档满期',observation:'观察',task:'任务',knowledge:'知识采纳'})[e.kind]} · {e.title}</a>:e.title}
      <small>{new Date(e.at).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai'})} · {e.points?'+'+e.points+' 分':'与跟进成果合并计分'}</small></li>)}</ul>:<p>{personal?'暂无计分贡献。':'本月暂无计分贡献。'}</p>}
  </details>;
}
export function VotingProgress({record:r}:{record:VotingRecord}){
  const gap=Math.max(0,r.threshold-r.points);
  return <section className="voting-progress"><h3>{votingStatus(r)}</h3>
    <p><strong>{r.points} / {r.threshold} 分</strong> · {r.month}。
      {!r.eligible?'投票需要可用的正式社员个人账号。':r.held && gap===0?'本月已保留三项投票权。':r.held?
        `上次达标于 ${r.lastQualified}。本月再得 ${gap} 分可重新达标。${monthDistance(r.lastQualified!,r.month)===2?'若本月末仍未达标，下月 1 日失去资格。':''}`:
        `再得 ${gap} 分即可取得三项投票权。`}</p>
    <VotingEvidence record={r}/>
  </section>;
}
export function VotingStatistics({load,revision}:{load:()=>Promise<VotingOverview>;revision:number}){
  const [data,setData]=useState<VotingOverview|null>(null),[error,setError]=useState('');
  useEffect(()=>{let current=true;setError('');load().then(d=>{if(current)setData(d);}).catch(e=>{if(current)setError(e.message);});return()=>{current=false;};},[load,revision]);
  if(error)return <p role="alert">投票资格暂时无法核对。{error}</p>;
  if(!data)return <p role="status">正在核对本月贡献…</p>;
  const {record:r,totals:t}=data;
  const rows=[
    {name:'档案',icon:'folder',current:t.followed,done:'份有观察',pending:t.pendingFollowUp,todo:'份待跟进',href:'/members'},
    {name:'任务',icon:'check',current:t.completed,done:'项已完成',pending:t.open,todo:'项积压',href:'/tasks'},
    {name:'知识库',icon:'file',current:t.adopted,done:'篇已采纳',pending:t.pendingKnowledge,todo:'篇待认可',href:'/knowledge?scope=public'}
  ];
  const gap=Math.max(0,r.threshold-r.points);
  return <div className="voting-overview" id="voting">
    <section className="vote-card" aria-label="我的投票权">
      <h2>我的投票权</h2>
      <div className="vote-balance">
        <div className="vote-score">
          <strong>{r.points}<small> 分</small></strong>
          <b className={r.held?'vote-status held':'vote-status'}>{r.held && <Icon name="check"/>}{r.held&&gap===0?'已持权':votingStatus(r)}</b>
          <span>达标线 {r.threshold} 分</span>
        </div>
        <img src="/art/statistics-sail-v1.webp" alt="" width="1448" height="1086" />
      </div>
      {!r.eligible?<p>投票需要可用的正式社员个人账号。</p>:gap>0&&<p>{r.held?
        `上次达标于 ${r.lastQualified}。本月还差 ${gap} 分。${monthDistance(r.lastQualified!,r.month)===2?'若本月末仍未达标，下月 1 日失去资格。':''}`:
        `再得 ${gap} 分即可取得三项投票权。`}</p>}
      <ul className="vote-rights"><li><a href="/people">入社审核提议<span>→</span></a></li>
        <li><a href="/members">社员清退复核提议<span>→</span></a></li>
        <li><a href="/knowledge?scope=public">知识库认可投票<span>→</span></a></li></ul>
      <div className="vote-notes"><VotingEvidence record={r} personal/><details><summary>计分规则</summary><p>每月按北京时间计分。补充有实际内容的观察得 1 分，同一人同一档案每月一次。新建外部人物或组织档案，连续开启满 30 天得 1 分。完成 P2 任务得 1 分，P1 或 P0 得 2 分。自己提交的人事组或全组织知识条目、修订获采纳得 2 分。</p>
    <p>同一次跟进取较高分，已经计分的只补差额。投票本身不计分。满 {r.threshold} 分立即取得或恢复资格；连续两个自然月在月末未达标，次月 1 日失去资格。</p></details></div>
    </section>
    <section className="group-work" aria-label="全组工作"><header><h2>全组工作</h2><span>本月进展</span><span>待处理</span></header>
      {rows.map(row=><a key={row.name} href={row.href} className="group-row"><b><Icon name={row.icon}/>{row.name}</b>
        <span><strong>{row.current}</strong>{row.done}</span><span><strong>{row.pending}</strong>{row.todo}</span><Icon name="arrow" size={18}/></a>)}
    </section>
  </div>;
}
