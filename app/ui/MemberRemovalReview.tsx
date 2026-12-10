import React from 'react';
import type {RemovalReviewProposal, RemovalReviewSummary} from '../shared/member-removal-review';
import {Icon} from './icons';
import './member-removal-review.css';

export function RemovalReviewProposals({proposals}: {proposals: RemovalReviewProposal[]}) {
  return <ol className="removal-review-proposals">{proposals.map(proposal => <li key={proposal.id}>
    <strong>{proposal.name}</strong>
    <p>{proposal.reason}</p>
    {proposal.evidence ? <a href={proposal.evidence.url}>查看观察 · 版本 {proposal.evidence.content_version}</a> : <small>观察当前不可读</small>}
  </li>)}</ol>;
}

export function RemovalReviewPanel({summary, onPropose, onRetry}: {
  summary: RemovalReviewSummary;
  onPropose: () => void;
  onRetry: () => void;
}) {
  const {round, previous_round: previous, count, required} = summary;
  const records = round ?? previous;
  const taskId = records?.task_id;
  const expires = round && !taskId ? new Date(round.expires_at).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
  }) : null;
  return <section className="removal-review" aria-label="清退复核">
    <div className="removal-review-bar">
      <div className="removal-review-status">
        <h2>清退复核</h2>
        <span className="recognition-count" aria-live="polite"><strong>{count}</strong>/{required} 人</span>
        {summary.mine && !taskId && <span className="removal-review-note">你已提议</span>}
      </div>
      {summary.can_propose && <button type="button" className="button quiet" onClick={onPropose}>提议复核</button>}
      {taskId && <a className="removal-review-task" href={'/tasks?task=' + encodeURIComponent(taskId)}>
        {round ? '查看复核任务' : '查看上轮任务'}<Icon name="arrow" size={15} />
      </a>}
    </div>
    {expires && <p className="removal-review-note">本轮截止 {expires}（北京时间）</p>}
    {summary.eligibility_unavailable && <button className="text-button" type="button" onClick={onRetry}>重新核对投票资格</button>}
    {!!records?.proposals.length && <details>
      <summary>{round ? '查看提议依据' : '查看上轮提议'}</summary>
      <RemovalReviewProposals proposals={records.proposals} />
    </details>}
  </section>;
}

export function RemovalReviewFields({name, observations, selected, reason, disabled, select, setReason}: {
  name: string;
  observations: {id: string; author_name: string; body: string; content_version: number}[];
  selected: string;
  reason: string;
  disabled: boolean;
  select: (id: string) => void;
  setReason: (reason: string) => void;
}) {
  const evidence = observations.find(observation => observation.id === selected);
  return <>
    <p>为 <strong>{name}</strong> 提议清退复核。首份提议起 30 天内集齐三名活跃社员的提议后，将发起复核任务，由执委会裁决。</p>
    <label>观察依据<select required disabled={disabled} value={selected} onChange={event => select(event.target.value)}>
      <option value="">请选择一条观察</option>
      {observations.map(o => <option key={o.id} value={o.id}>{o.author_name} · {o.body.slice(0, 45) || '图片观察'}</option>)}
    </select></label>
    {evidence && <blockquote className="removal-review-excerpt">
      <small>观察版本 {evidence.content_version}</small>
      <p>{evidence.body ? evidence.body.slice(0, 360) + (evidence.body.length > 360 ? '…' : '') : '图片观察'}</p>
    </blockquote>}
    <label>提议理由<textarea required rows={4} maxLength={2000} disabled={disabled} value={reason}
      onChange={event => setReason(event.target.value)} placeholder="说明观察中的事实，以及为什么需要复核" /></label>
  </>;
}
