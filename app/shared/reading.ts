export type ArchiveReadDelivery = { ticket: string; archive_id: string; through_seq: number };

export type ArchiveReadConfirmation = {
  member_id: string;
  archive_id: string;
  through_seq: number;
  confirmed: true;
  unread_event_ids: string[];
};

export type ReadDelivery = { event_id: string; ticket: string };
