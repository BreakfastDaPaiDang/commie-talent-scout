import React, {useEffect, useRef, useState, type FormEvent} from 'react';
import type {RemovalReviewSummary} from '../../shared/member-removal-review';
import {RemovalReviewFields, RemovalReviewPanel} from '../../ui/MemberRemovalReview';
import {api, ApiError} from '../api';
import {PageError} from '../ConnectionPages';
import {Modal, ModalActions} from '../Modal';
import {avatarUrl} from '../AvatarEditor';
import type {ObservationOption} from '../work-tasks/TaskDelivery';

export function MemberRemovalReview({id, name, version, onChanged}: {id: string; name: string; version: number; onChanged: () => void}) {
  const [summary, setSummary] = useState<RemovalReviewSummary | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [formRound, setFormRound] = useState<number | null>(null);
  const refresh = () => setRevision(value => value + 1);

  useEffect(() => {
    let active = true;
    setError('');
    api<RemovalReviewSummary>('/member-removal-review/' + id).then(value => {
      if (active) setSummary(value);
    }).catch(error => {
      if (active) setError(error.message);
    });
    return () => { active = false; };
  }, [id, version, revision]);
  const expires = summary?.round && !summary.round.task_id ? summary.round.expires_at : null;
  useEffect(() => {
    if (!expires) return;
    const deadline = Date.parse(expires);
    let timer: ReturnType<typeof setTimeout> | undefined;
    function schedule() {
      const remaining = deadline - Date.now();
      if (remaining <= 0) refresh();
      else timer = setTimeout(schedule, Math.min(remaining, 2 ** 31 - 1));
    }
    schedule();
    return () => clearTimeout(timer);
  }, [expires]);

  return <>
    <PageError error={error} retry={refresh} />
    {summary && <RemovalReviewPanel summary={summary} onRetry={refresh}
      onPropose={() => setFormRound(summary.round_number)} voterAvatar={memberId => avatarUrl('archive', memberId, 0)} />}
    {formRound !== null && <ProposalForm id={id} name={name} round={formRound}
      onClose={() => setFormRound(null)} onSubmitted={triggered => {
        setFormRound(null);
        refresh();
        if (triggered) onChanged();
      }} />}
  </>;
}

type ProposalResult = {triggered: boolean};
function ProposalForm({id, name, round, onClose, onSubmitted}: {
  id: string; name: string; round: number; onClose: () => void; onSubmitted: (triggered: boolean) => void;
}) {
  const [observations, setObservations] = useState<ObservationOption[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  const attempts = useRef(new Map<string, string>());

  async function load(before?: string) {
    const request = ++sequence.current;
    setLoading(true);
    setLoadError('');
    try {
      const data = await api<{observations: ObservationOption[]; next_cursor: string | null}>('/observations?' +
        new URLSearchParams({archive_id: id, ...(before ? {before} : {})}));
      if (request !== sequence.current) return;
      setObservations(old => before ? [...old, ...data.observations] : data.observations);
      setCursor(data.next_cursor);
    } catch (error) {
      if (request === sequence.current) setLoadError((error as Error).message);
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }
  useEffect(() => {
    void load();
    return () => { sequence.current++; };
  }, [id]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const evidence = observations.find(observation => observation.id === selected);
    if (!evidence || !reason.trim() || busy) return;
    setBusy(true);
    setError('');
    const input = {archive_id: id, round_number: round, observation_id: evidence.id, content_version: evidence.content_version, reason: reason.trim()};
    const fingerprint = JSON.stringify(input), request_id = attempts.current.get(fingerprint) ?? crypto.randomUUID();
    attempts.current.set(fingerprint, request_id);
    try {
      const result = await api<ProposalResult>('/member-removal-review/propose', {...input, request_id});
      onSubmitted(result.triggered);
    } catch (error) {
      const receipt = error instanceof ApiError && error.status < 500 ? null
        : await api<{result: ProposalResult | null}>('/commands/' + request_id).catch(() => null);
      if (receipt?.result) onSubmitted(receipt.result.triggered);
      else setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return <Modal title="提议清退复核" busy={busy} onClose={onClose}><form className="manage-form modal-form" onSubmit={submit}>
    <RemovalReviewFields name={name} observations={observations} selected={selected} select={setSelected}
      reason={reason} setReason={setReason} disabled={busy} />
    {loading && <p role="status">正在读取观察…</p>}
    {!loading && !loadError && !observations.length && <p>请先发布一条观察。</p>}
    <PageError error={loadError} retry={() => void load(cursor ?? undefined)} />
    {!loading && !loadError && cursor && <button type="button" className="text-button" onClick={() => void load(cursor)}>加载更早观察</button>}
    <PageError error={error} />
    <ModalActions><button className="button primary" disabled={busy || !selected || !reason.trim()}>
      {busy ? '正在提交…' : '提交提议'}
    </button></ModalActions>
  </form></Modal>;
}
