import React, {useEffect, useRef, useState, type FormEvent} from 'react';
import type {RemovalReviewSummary} from '../../shared/member-removal-review';
import {RemovalReviewFields, RemovalReviewPanel} from '../../ui/MemberRemovalReview';
import {api, ApiError} from '../api';
import {PageError} from '../ConnectionPages';
import {Modal, ModalActions} from '../Modal';
import {avatarUrl} from '../AvatarEditor';
import type {Observation} from '../../server/observations';
import {ObservationEvidencePicker} from '../ObservationEvidencePicker';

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
  const [evidence, setEvidence] = useState<Observation | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const attempts = useRef(new Map<string, string>());

  async function submit(event: FormEvent) {
    event.preventDefault();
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
    <RemovalReviewFields name={name} evidence={evidence} reason={reason} setReason={setReason} disabled={busy}>
      <ObservationEvidencePicker archiveId={id} selected={evidence} disabled={busy} onSelect={setEvidence} />
    </RemovalReviewFields>
    <PageError error={error} />
    <ModalActions><button className="button primary" disabled={busy || !evidence || !reason.trim()}>
      {busy ? '正在提交…' : '提交提议'}
    </button></ModalActions>
  </form></Modal>;
}
