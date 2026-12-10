import React from 'react';
import type {RemovalReviewProposal, RemovalReviewSummary} from '../shared/member-removal-review';
import {RecognitionSummary} from './PersonnelRecognition';
import './member-removal-review.css';

export function RemovalReviewProposals({proposals}: {proposals: RemovalReviewProposal[]}) {
  return <ol className="removal-review-proposals">{proposals.map(proposal => <li key={proposal.id}>
    <strong>{proposal.name}</strong>
    <p>{proposal.reason}</p>
    {proposal.evidence ? <a href={proposal.evidence.url}>查看观察 · 版本 {proposal.evidence.content_version}</a> : <small>观察当前不可读</small>}
  </li>)}</ol>;
}

export function RemovalReviewPanel({summary, onPropose, onRetry, voterAvatar}: {
  summary: RemovalReviewSummary;
  onPropose: () => void;
  onRetry: () => void;
  voterAvatar?: (memberArchiveId: string) => string;
}) {
  const {round, previous_round: previous, count, required} = summary;
  const records = round ?? previous;
  const taskId = records?.task_id;
  const expires = round && !taskId ? new Date(round.expires_at).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false
  }) : null;
  const voters = round?.proposals.map(proposal => ({
    id: proposal.id, name: proposal.name, avatarSrc: voterAvatar?.(proposal.member_archive_id)
  })) ?? [];
  return <div className="removal-review">
    <RecognitionSummary label="清退提案" count={count} required={required} voters={voters} votersLabel="提议成员" showEmpty
      showEvidence={round ? '查看提议依据' : '查看上轮提议'} hideEvidence="收起提议依据"
      action={summary.can_propose && <button className="recognition-disclosure" type="button" onClick={onPropose}>提议清退</button>}
      reviewTask={taskId ? {
        href: '/tasks?task=' + encodeURIComponent(taskId),
        started: !!round,
        label: round ? '查看复核任务' : '查看上轮任务'
      } : undefined}>
      {!!records?.proposals.length && <RemovalReviewProposals proposals={records.proposals} />}
    </RecognitionSummary>
    {expires && <p className="removal-review-note">{summary.mine ? '你已提议 · ' : ''}本轮截止 {expires}（北京时间）</p>}
    {summary.eligibility_unavailable && <button className="text-button" type="button" onClick={onRetry}>重新核对投票资格</button>}
  </div>;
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
    <p>对象为 <strong>{name}</strong>。首票起 30 天内满三票即发起复核，由执委会裁决。</p>
    <label>观察依据<select required disabled={disabled} value={selected} onChange={event => select(event.target.value)}>
      <option value="">请选择一条观察</option>
      {observations.map(o => <option key={o.id} value={o.id}>{o.author_name} · {o.body.slice(0, 45) || '图片观察'}</option>)}
    </select></label>
    {evidence && <blockquote className="removal-review-excerpt">
      <small>观察版本 {evidence.content_version}</small>
      <p>{evidence.body ? evidence.body.slice(0, 360) + (evidence.body.length > 360 ? '…' : '') : '图片观察'}</p>
    </blockquote>}
    <label>提议理由<textarea required rows={4} maxLength={2000} disabled={disabled} value={reason}
      onChange={event => setReason(event.target.value)} /></label>
  </>;
}
