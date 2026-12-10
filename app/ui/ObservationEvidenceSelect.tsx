import React from 'react';

export type ObservationEvidence = {
  id: string;
  author_name: string;
  body: string;
  content_version: number;
};

export function ObservationEvidenceSelect({observations, selected, disabled, onSelect}: {
  observations: ObservationEvidence[];
  selected: string;
  disabled?: boolean;
  onSelect: (id: string) => void;
}) {
  return <label>观察依据<select required disabled={disabled} value={selected} onChange={event => onSelect(event.target.value)}>
    <option value="">请选择一条观察</option>
    {observations.map(o => <option key={o.id} value={o.id}>{o.author_name} · {o.body.slice(0, 45) || '图片观察'}</option>)}
  </select></label>;
}
