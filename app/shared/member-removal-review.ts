export const removalReviewRule = 'member.removal_review';
export const removalReviewResult = 'removal_review_decided';
export const removalReviewRequired = 3;
export const removalReviewPurpose = '核实关于这位社员的三份清退复核提议。请查阅所附观察记录，联系本人了解情况，将核实结果提交执委会。清退决定由执委会裁决。';
export const removalReviewDelivery = '写明已核实的事实、本人回应或联系情况，并记录执委会的裁决及相应处理结果。请将结果登记为关联档案中的观察，并在交付时引用。尚待裁决时，请先记录进展，保持任务开启。';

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
