import React, {useEffect, useRef, useState} from 'react';
import {ObservationEvidenceSelect} from '../ui/ObservationEvidenceSelect';
import type {Observation} from '../server/observations';
import {api} from './api';
import {PageError} from './ConnectionPages';

export function ObservationEvidencePicker({archiveId, selected, disabled, onSelect}: {
  archiveId: string;
  selected?: Observation | null;
  disabled?: boolean;
  onSelect: (observation: Observation | null) => void;
}) {
  const [observations, setObservations] = useState<Observation[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const sequence = useRef(0);

  async function load(before?: string) {
    const request = ++sequence.current;
    setLoading(true);
    setError('');
    try {
      const data = await api<{observations: Observation[]; next_cursor: string | null}>('/observations?' +
        new URLSearchParams({archive_id: archiveId, ...(before ? {before} : {})}));
      if (request !== sequence.current) return;
      setObservations(old => before ? [...old, ...data.observations] : data.observations);
      setCursor(data.next_cursor);
    } catch (error) {
      if (request === sequence.current) setError((error as Error).message);
    } finally {
      if (request === sequence.current) setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    return () => { sequence.current++; };
  }, [archiveId]);

  return <>
    {!!observations.length && <ObservationEvidenceSelect observations={observations} selected={selected?.id ?? ''} disabled={disabled}
      onSelect={id => onSelect(observations.find(o => o.id === id) ?? null)} />}
    {loading && <p role="status">正在读取观察…</p>}
    {!loading && !error && !observations.length && <p>请先发布一条观察。</p>}
    <PageError error={error} retry={() => void load(cursor ?? undefined)} />
    {!loading && !error && cursor && <button type="button" className="text-button" disabled={disabled} onClick={() => void load(cursor)}>加载更早观察</button>}
  </>;
}
