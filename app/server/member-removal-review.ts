import {z} from 'zod';
import {isMemberArchive} from '../rules/archive-states.ts';
import {memberArchiveSql} from '../rules/person-identity.ts';
import {zaojiSubject} from '../rules/service-subjects.ts';
import {
  removalReviewDelivery, removalReviewPurpose, removalReviewRequired, removalReviewRule,
  type RemovalReviewDetails, type RemovalReviewSummary
} from '../shared/member-removal-review.ts';
import {Archives} from './archives.ts';
import {command, requestId, type Source} from './commands.ts';
import {Failure, now, uid, type Actor, type Env} from './types.ts';
import {hasVotingRights, votingMemberSql} from './voting.ts';
import {WorkTaskLabels} from './work-task-labels.ts';
import {referenceVisibility} from './reference-visibility.ts';

export const removalReviewReadInput = z.object({archive_id: z.uuid()}).strict();
export const removalReviewProposalInput = removalReviewReadInput.extend({
  round_number: z.number().int().positive(),
  observation_id: z.uuid(),
  content_version: z.number().int().positive(),
  reason: z.string().trim().min(1).max(2000),
  request_id: requestId
}).strict();

type Round = Omit<RemovalReviewDetails, 'round_number' | 'proposals'> & {id: string; number: number; count: number};
const roundQuery = `SELECT r.*, t.status task_status,
  (SELECT count(*) FROM member_removal_review_proposals p WHERE p.round_id=r.id) count
  FROM member_removal_review_rounds r LEFT JOIN work_tasks t ON t.id=r.task_id`;
const day = 86400000;
const isCurrent = (round: Round, at: string) => round.task_status === 'open' || (!round.task_id && at < round.expires_at);
const currentEvidence = 'SELECT 1 FROM observations WHERE id=? AND archive_id=? AND content_version=? AND deleted=0';

export class MemberRemovalReview {
  constructor(private env: Env, private actor: Actor, private source: Source) {}

  private stmt(sql: string, ...values: unknown[]) {
    return this.env.DB.prepare(sql).bind(...values);
  }

  private identity() {
    return this.stmt(votingMemberSql, this.actor.id).first<string>('id');
  }

  private latest(archiveId: string) {
    return this.stmt(roundQuery + ' WHERE r.archive_id=? ORDER BY r.number DESC LIMIT 1', archiveId).first<Round>();
  }

  private async details(round: Round, archiveUrl: string): Promise<RemovalReviewDetails> {
    const visibility = referenceVisibility(this.actor);
    const {results} = await this.stmt(`
      SELECT p.id,p.member_archive_id,m.name,p.reason,p.created_at,p.observation_id,p.content_version,
        (${visibility.sql}) readable
      FROM member_removal_review_proposals p
      JOIN archives m ON m.id=p.member_archive_id
      JOIN observations o ON o.id=p.observation_id JOIN archives ar ON ar.id=o.archive_id
      WHERE p.round_id=? ORDER BY p.created_at,p.id`, ...visibility.args, round.id).all<{
      id: string; member_archive_id: string; name: string; reason: string; created_at: string;
      observation_id: string; content_version: number; readable: number;
    }>();
    return {
      round_number: round.number, started_at: round.started_at, expires_at: round.expires_at,
      task_id: round.task_id, task_status: round.task_status,
      proposals: results.map(({observation_id, content_version, readable, ...proposal}) => ({
        ...proposal, evidence: readable ? {
          observation_id, content_version,
          url: `${archiveUrl}&observation=${observation_id}&version=${content_version}`
        } : null
      }))
    };
  }

  async taskDetails(taskId: string, archiveId: string, archiveUrl: string) {
    const round = await this.stmt(roundQuery + ' WHERE r.task_id=? AND r.archive_id=?', taskId, archiveId).first<Round>();
    return round ? this.details(round, archiveUrl) : null;
  }

  async summary(input: unknown): Promise<RemovalReviewSummary> {
    const {archive_id} = removalReviewReadInput.parse(input);
    const archives = new Archives(this.env, this.actor, this.source);
    const archive = await archives.get(archive_id);
    if (!isMemberArchive(archive)) throw new Failure(409, 'MEMBER_ARCHIVE_REQUIRED', '请选择正式社员档案');
    const [latest, voter] = await Promise.all([this.latest(archive_id), this.identity()]);
    const current = !!latest && isCurrent(latest, now());
    const details = latest ? await this.details(latest, archives.url(archive)) : null;
    const mine = current && !!details?.proposals.some(p => p.member_archive_id === voter);
    let canPropose = false;
    let eligibilityUnavailable = false;
    if (voter && voter !== archive_id && !mine && !archive.closed && !archive.deleted && latest?.task_status !== 'open') {
      try {
        canPropose = await hasVotingRights(this.env, this.actor);
      } catch (error) {
        if (!(error instanceof Failure) || error.status !== 503) throw error;
        eligibilityUnavailable = true;
      }
    }
    return {
      round_number: latest ? latest.number + (current ? 0 : 1) : 1,
      count: current ? details!.proposals.length : 0,
      required: removalReviewRequired,
      round: current ? details : null,
      previous_round: current ? null : details,
      can_propose: canPropose, mine, eligibility_unavailable: eligibilityUnavailable
    };
  }

  async propose(input: unknown) {
    const proposal = removalReviewProposalInput.parse(input);
    // A vote racing a different member's vote should be evaluated against the new count.
    for (let attempt = 0; ; attempt++) {
      try {
        return await command(this.env, this.actor, {
          requestId: proposal.request_id, operation: 'member_removal_review.propose', parameters: proposal
        }, () => this.prepareProposal(proposal));
      } catch (error) {
        if (!(error instanceof Failure) || error.code !== 'PRECONDITION_CHANGED' || attempt >= removalReviewRequired) throw error;
      }
    }
  }

  private async prepareProposal(proposal: z.infer<typeof removalReviewProposalInput>) {
    const {archive_id, observation_id, content_version, reason} = proposal;
    const archives = new Archives(this.env, this.actor, this.source);
    const archive = await archives.get(archive_id, undefined, true);
    if (!isMemberArchive(archive)) throw new Failure(409, 'MEMBER_ARCHIVE_REQUIRED', '请选择正式社员档案');
    const voter = await this.identity();
    if (!voter || !await hasVotingRights(this.env, this.actor))
      throw new Failure(403, 'ACTIVE_VOTE_REQUIRED', '当前尚未取得投票权，可到统计页查看贡献和差额');
    if (voter === archive_id) throw new Failure(403, 'SELF_REVIEW_PROPOSAL', '不能对自己提交清退复核提议');
    if (!await this.stmt(currentEvidence, observation_id, archive_id, content_version).first())
      throw new Failure(409, 'EVIDENCE_CHANGED', '观察已更新、删除或不属于此人，请重新阅读当前版本');

    const latest = await this.latest(archive_id);
    const at = now();
    const current = latest && isCurrent(latest, at) ? latest : null;
    const roundNumber = current?.number ?? (latest?.number ?? 0) + 1;
    if (proposal.round_number !== roundNumber)
      throw new Failure(409, 'ROUND_CHANGED', '提议轮次已变化，请重新读取后确认');
    if (current && await this.stmt('SELECT 1 FROM member_removal_review_proposals WHERE round_id=? AND member_archive_id=?', current.id, voter).first())
      throw new Failure(409, 'ALREADY_PROPOSED', '本轮已提交过清退复核提议');
    if (current?.task_id) throw new Failure(409, 'REVIEW_ALREADY_STARTED', '本轮已发起清退复核，请查看任务');

    const roundId = current?.id ?? uid();
    const expires = current?.expires_at ?? new Date(Date.parse(at) + 30 * day).toISOString();
    const count = (current?.count ?? 0) + 1;
    const id = uid(), key = uid(), taskId = count === removalReviewRequired ? uid() : null;
    const statements = [
      this.stmt(`INSERT INTO mutation_guards VALUES(?,CASE WHEN
        EXISTS(SELECT 1 FROM archives a WHERE a.id=? AND ${memberArchiveSql()} AND a.closed=0 AND a.deleted=0)
        AND EXISTS(${votingMemberSql} AND a.id=?) AND EXISTS(${currentEvidence})
        AND (SELECT id FROM member_removal_review_rounds WHERE archive_id=? ORDER BY number DESC LIMIT 1) IS ?
        AND (SELECT count(*) FROM member_removal_review_proposals WHERE round_id=?)=?
        AND (SELECT t.status FROM member_removal_review_rounds r JOIN work_tasks t ON t.id=r.task_id WHERE r.id=?) IS ?
        THEN 1 ELSE 0 END)`,
        key, archive_id, this.actor.id, voter, observation_id, archive_id, content_version,
        archive_id, latest?.id ?? null, latest?.id ?? null, latest?.count ?? 0, latest?.id ?? null, latest?.task_status ?? null)
    ];
    if (!current) statements.push(this.stmt(
      'INSERT INTO member_removal_review_rounds(id,archive_id,number,started_at,expires_at) VALUES(?,?,?,?,?)',
      roundId, archive_id, roundNumber, at, expires
    ));
    statements.push(this.stmt(`INSERT INTO member_removal_review_proposals
      (id,round_id,member_archive_id,account_id,observation_id,content_version,reason,created_at) VALUES(?,?,?,?,?,?,?,?)`,
      id, roundId, voter, this.actor.id, observation_id, content_version, reason, at));
    if (taskId) {
      const label = '清退复核', labels = new WorkTaskLabels(this.env, this.actor).prepare([label]);
      const deadline = new Date(Date.parse(at) + 7 * day).toISOString();
      statements.push(...labels.statements, this.stmt(`INSERT INTO work_tasks
        (id,archive_id,kind,labels_json,priority,initiator_kind,initiator_id,title,purpose,delivery,source,status,deadline_at,
          created_by,created_at,updated_at,automation_rule,automation_key)
        VALUES(?,?,'custom',?,'P1','system',?,?,?,?,'rule','open',?,?,?,?,?,?)`, taskId, archive_id,
        JSON.stringify(labels.keys), zaojiSubject.id, `清退复核 · ${archive.name}`, removalReviewPurpose, removalReviewDelivery,
        deadline, zaojiSubject.id, at, at, removalReviewRule, roundId),
      this.stmt('UPDATE member_removal_review_rounds SET task_id=? WHERE id=?', taskId, roundId),
      this.stmt(`INSERT INTO work_task_events(id,task_id,actor_id,source,kind,after_json,created_at)
        VALUES(?,?,?,'system','task.created',?,?)`, uid(), taskId, zaojiSubject.id,
        JSON.stringify({archive_id, status: 'open', round_number: roundNumber}), at));
    }
    statements.push(this.stmt('DELETE FROM mutation_guards WHERE id=?', key));
    return {
      statements, result: {
        id, archive_id, round_number: roundNumber, expires_at: expires, count,
        required: removalReviewRequired, task_id: taskId, triggered: !!taskId
      }
    };
  }
}
