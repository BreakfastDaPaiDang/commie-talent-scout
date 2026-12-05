import React,{useEffect,useState} from 'react';
import {monthDistance,votingMonth,type VotingOverview,type VotingRecord} from '../shared/voting';
import './voting-rights.css';

export function votingStatus(r:VotingRecord) {
  if(!r.membership) return '未绑定正式社员';
  if(!r.eligible) return '账号无投票资格';
  if(!r.held) return '尚未取得';
  return r.points>=r.threshold?'本月达标 · 持权':'宽限期 · 持权';
}
export function VotingEvidence({record:r}:{record:VotingRecord}) {
  const months=[...new Set([r.month,...r.history.map(h=>h.month)])];
  const [selected,setSelected]=useState(r.month);
  const rows=r.evidence.filter(e=>votingMonth(e.at)===selected);
  return <details className="voting-evidence"><summary>核对贡献依据</summary>
    <label>计分月份 <select value={selected} onChange={e=>setSelected(e.target.value)}>{months.map(m=><option key={m}>{m}</option>)}</select></label>
    {rows.length?<ul>{rows.map(e=><li key={e.url+e.at}>{e.url?<a href={e.url}>{({archive:'建档满期',observation:'观察',task:'任务',knowledge:'知识采纳'})[e.kind]} · {e.title}</a>:e.title}
      <small>{new Date(e.at).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai'})} · {e.points?'+'+e.points+' 分':'与跟进成果合并计分'}</small></li>)}</ul>:<p>本月暂无计分贡献。</p>}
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
  return <section className="voting-overview" id="voting" aria-label="活跃成员投票权">
    <h2>我的投票权</h2><p>通过人事工作取得入社审核提议权、社员清退复核提议权和知识库认可投票权。清退复核流程待开放。</p>
    <VotingProgress record={r}/>
    <div className="voting-domains">
      <section><h3>档案</h3><p>本月有观察 {t.followed} 份 · 待月度跟进 {t.pendingFollowUp} 份</p><a href="/members">查看社员档案</a></section>
      <section><h3>任务</h3><p>本月完成 {t.completed} 项 · 积压 {t.open} 项</p><a href="/tasks">查看可领取的任务</a></section>
      <section><h3>知识库</h3><p>本月采纳 {t.adopted} 篇 · 待认可 {t.pendingKnowledge} 篇</p><a href="/knowledge?scope=public">查看待认可条目</a></section>
    </div>
    <details><summary>如何取得和保留资格</summary><p>每月按北京时间计分。补充有实际内容的观察得 1 分，同一人同一档案每月一次。新建外部人物或组织档案，连续开启满 30 天得 1 分。完成 P2 任务得 1 分，P1 或 P0 得 2 分。自己提交的人事组或全组织知识条目、修订获采纳得 2 分。</p>
    <p>同一次跟进取较高分，已经计分的只补差额。投票本身不计分。满 {r.threshold} 分立即取得或恢复资格；连续两个自然月在月末未达标，次月 1 日失去资格。</p></details>
  </section>;
}
