export const removalReviewRule = 'member.removal_review';
export const removalReviewResult = 'removal_review_decided';
export const removalReviewRequired = 3;
export const removalReviewPurpose = '核对三份提议依据，联系本人，将核实情况报执委会裁决。';
export const removalReviewDelivery = '在档案观察中记录核实的事实、本人回应或联系情况、执委会裁决及处理结果，交付时引用。待裁决时先在任务中记录进展。';

export type RemovalReviewProposal = {
  id: string;
  member_archive_id: string;
  name: string;
  reason: string;
  created_at: string;
  evidence: { observation_id: string; content_version: number; url: string } | null;
};

export type RemovalReviewDetails = {
  round_number: number;
  started_at: string;
  expires_at: string;
  task_id: string | null;
  task_status: 'open' | 'completed' | 'expired' | 'cancelled' | null;
  proposals: RemovalReviewProposal[];
};

export type RemovalReviewSummary = {
  round_number: number;
  count: number;
  required: number;
  round: RemovalReviewDetails | null;
  previous_round: RemovalReviewDetails | null;
  can_propose: boolean;
  mine: boolean;
  eligibility_unavailable: boolean;
};
