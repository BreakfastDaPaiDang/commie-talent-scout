import React, {useState} from 'react';
import {RemovalReviewPanel, RemovalReviewFields} from '../../../app/ui/MemberRemovalReview';
import {ObservationEvidenceSelect} from '../../../app/ui/ObservationEvidenceSelect';
import {Modal, ModalActions} from '../../../app/ui/Modal';
import {removalReviewRequired} from '../../../app/shared/member-removal-review';

export function MemberRemovalReviewPreview({entity, actor, memberName}) {
  const [open, setOpen] = useState(false);
  const [selected, select] = useState('');
  const [reason, setReason] = useState('');
  const [round, setRound] = useState(null);
  const options = entity.records.filter(record => !record.deleted).map(record => ({
    id: record.id, body: record.body, author_name: memberName(record.author), content_version: record.versions.length
  }));
  const summary = {round, previous_round: null, count: round ? 1 : 0, required: removalReviewRequired, can_propose: !round, mine: !!round};
  function submit(event) {
    event.preventDefault();
    const evidence = options.find(observation => observation.id === selected);
    if (!evidence || !reason.trim()) return;
    setRound({
      expires_at: new Date(Date.now() + 30 * 86400000).toISOString(), task_id: null,
      proposals: [{id: actor.id, name: actor.name, reason: reason.trim(), evidence: {
        content_version: evidence.content_version, url: '#observation-' + evidence.id
      }}]
    });
    setOpen(false);
  }
  return <>
    <RemovalReviewPanel summary={summary} onPropose={() => setOpen(true)} onRetry={() => {}} />
    {open && <Modal title="提议清退复核" onClose={() => setOpen(false)}>
      <form className="manage-form modal-form" onSubmit={submit}>
        <RemovalReviewFields name={entity.name} evidence={options.find(observation => observation.id === selected)} reason={reason} setReason={setReason}>
          <ObservationEvidenceSelect observations={options} selected={selected} onSelect={select} />
        </RemovalReviewFields>
        <ModalActions><button className="button primary" disabled={!selected || !reason.trim()}>提交提议</button></ModalActions>
      </form>
    </Modal>}
  </>;
}
