import assert from 'node:assert/strict';
import {randomUUID as uuid} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {extname, resolve, sep} from 'node:path';
import {chromium} from 'playwright-core';
import {zaojiSubject} from '../app/rules/service-subjects.ts';
import worker from '../app/server/index.ts';
import {digest} from '../app/server/types.ts';
import {removalReviewDelivery, removalReviewPurpose, removalReviewResult} from '../app/shared/member-removal-review.ts';
import {fixture} from '../tests/d1-fixture.mjs';
import {formalActor} from '../tests/personnel-fixture.mjs';

const f = fixture(), pending = [];
const output = process.env.CTS_REVIEW_SCREENSHOTS ?? 'tmp/verification/member-removal-review';
mkdirSync(output, {recursive: true});
const voters = ['许照', '程溪', '梁知远', '孟亭'].map(name => formalActor(f, {name}));
const subject = formalActor(f, {name: '陈雨禾'});
const unqualified = formalActor(f, {name: '何其', role: 'admin', qualified: false});
const service = formalActor(f, {name: '复核验收服务', identity_kind: 'service'});
const expiredSubject = formalActor(f, {name: '韩序'});
const [first, second, third, fourth] = voters;
const tokens = new Map();
for (const actor of [...voters, subject, unqualified, service]) {
  const token = uuid();
  tokens.set(actor.id, token);
  f.sqlite.prepare(`INSERT INTO credentials(id,member_id,hash,kind,name,auth_epoch,created_at,expires_at,purpose)
    VALUES(?,?,?,'mcp','验收',1,?,'2099-01-01T00:00:00Z',?)`).run(
    uuid(), actor.id, await digest(token), new Date().toISOString(), actor.identity_kind === 'service' ? 'verification' : 'interactive'
  );
}
const session = uuid();
f.sqlite.prepare(`INSERT INTO credentials(id,member_id,hash,kind,name,auth_epoch,created_at,expires_at)
  VALUES(?,?,?,'session','验收',1,?,'2099-01-01T00:00:00Z')`).run(uuid(), first.id, await digest(session), new Date().toISOString());

// D1 serializes concurrent write transactions. The shared in-memory adapter uses one SQLite connection.
const batch = f.env.DB.batch;
let previous = Promise.resolve();
f.env.DB.batch = statements => {
  const next = previous.then(() => batch(statements));
  previous = next.catch(() => {});
  return next;
};
const assets = resolve('dist');
const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.png':'image/png', '.webp':'image/webp', '.svg':'image/svg+xml', '.woff2':'font/woff2'};
f.env.ASSETS = {async fetch(request) {
  const requested = resolve(assets, '.' + decodeURIComponent(new URL(request.url).pathname));
  if (requested !== assets && !requested.startsWith(assets + sep)) return new Response('', {status: 403});
  const path = existsSync(requested) && extname(requested) ? requested : resolve(assets, 'index.html');
  return new Response(readFileSync(path), {headers: {'Content-Type': types[extname(path)] ?? 'application/octet-stream'}});
}};
const server = createServer(async (request, response) => {
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const result = await worker.fetch(new Request(f.env.APP_ORIGIN + request.url, {
      method: request.method, headers: request.headers, ...(body.length ? {body} : {})
    }), f.env, {waitUntil: promise => pending.push(promise)});
    response.writeHead(result.status, Object.fromEntries(result.headers));
    response.end(Buffer.from(await result.arrayBuffer()));
  } catch (error) {
    response.writeHead(500);
    response.end(String(error));
  }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = f.env.APP_ORIGIN = 'http://127.0.0.1:' + server.address().port;

async function web(path, {body, actor = first, status = 200} = {}) {
  const response = await fetch(base + '/api' + path, {
    method: body ? 'POST' : 'GET',
    headers: {Authorization: 'Bearer ' + tokens.get(actor.id), Origin: base, 'Content-Type': 'application/json'},
    body: JSON.stringify(body)
  });
  const data = await response.json();
  assert.equal(response.status, status, JSON.stringify(data));
  return status >= 400 ? data.error : data;
}
async function mcp(name, args, actor, errorCode) {
  const response = await fetch(base + '/mcp', {method: 'POST', headers: {
    Authorization: 'Bearer ' + tokens.get(actor.id), 'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-11-25'
  }, body: JSON.stringify({jsonrpc: '2.0', id: uuid(), method: 'tools/call', params: {name, arguments: args}})});
  const raw = await response.text();
  assert.equal(response.status, 200, raw);
  const data = JSON.parse(raw.split('\n').find(line => line.startsWith('data: '))?.slice(6) ?? raw);
  assert.ok(!data.error, JSON.stringify(data));
  const content = data.result.structuredContent ?? JSON.parse(data.result.content.find(part => part.type === 'text').text);
  if (errorCode) {
    assert.equal(data.result.isError, true, JSON.stringify(data));
    assert.match(JSON.stringify(content), new RegExp(errorCode));
  } else assert.ok(!data.result.isError, JSON.stringify(data));
  return content;
}
const record = (archive_id, body, actor = first) => web('/observations/create', {actor, body: {archive_id, body, request_id: uuid()}});
const propose = (archive_id, evidence, reason, round_number = 1) => ({
  archive_id, observation_id: evidence.id, content_version: evidence.content_version, reason, round_number, request_id: uuid()
});
const progress = archiveId => web('/member-removal-review/' + archiveId);
const proposalTool = 'propose_member_removal_review';
const reviewPath = '/member-removal-review/propose';
let browser;
try {
  const evidence = await Promise.all([
    record(subject.archiveId, '11 月 22 日例会后约定确认资料整理的交接时间，至 11 月 29 日未收到回复。', first),
    record(subject.archiveId, '12 月 2 日再次通过既定渠道联系，对方表示在处理家庭事务，需要另约时间。', second),
    record(subject.archiveId, '12 月 5 日检查协作清单，两项已认领的整理工作仍在等待交接。', third)
  ]);
  const evidenceOther = await record(expiredSubject.archiveId, '约定重新确认例会参加情况后，仍有一项工作等待交接。');
  const opening = await progress(subject.archiveId);
  assert.equal(opening.count, 0);
  assert.equal(opening.round, null);
  assert.equal(opening.can_propose, true);
  const guide = await mcp('get_usage_guide', {topic: 'member_removal_review'}, first);
  assert.ok(guide.rules.some(rule => rule.includes('明确授权')));
  assert.ok((await mcp('whoami', {}, first)).capabilities.includes(proposalTool));
  const firstInput = propose(subject.archiveId, evidence[0], '近期交接多次未能确认，希望通过复核联系本人了解实际情况。');
  assert.equal((await web(reviewPath, {actor: unqualified, body: firstInput, status: 403})).code, 'ACTIVE_VOTE_REQUIRED');
  const serviceProgress = await mcp('get_member_removal_review', {archive_id: subject.archiveId}, service);
  assert.equal(serviceProgress.can_propose, false);
  assert.equal((await web(reviewPath, {actor: subject, body: firstInput, status: 403})).code, 'SELF_REVIEW_PROPOSAL');
  assert.equal((await web(reviewPath, {body: propose(subject.archiveId, evidenceOther, '跨档案依据'), status: 409})).code, 'EVIDENCE_CHANGED');

  browser = await chromium.launch({channel: process.env.CTS_TEST_BROWSER ?? 'msedge', headless: true});
  const context = await browser.newContext({viewport: {width: 1440, height: 1000}});
  await context.addCookies([{name:'cts_session', value:session, url:base}]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const archiveUrl = base + '/members?archive=' + subject.archiveId;
  await page.goto(archiveUrl);
  const panel = page.getByRole('region', {name: '清退提案', exact: true});
  await panel.getByText('0/3 人', {exact: true}).waitFor();
  await page.getByRole('region', {name: '关联任务', exact: true}).waitFor();
  const proposeButton = panel.getByRole('button', {name: '提议清退', exact: true});
  async function checkStrip() {
    assert.ok(await panel.evaluate(strip => {
      const detail = strip.closest('.detail-inner');
      const follows = element => !!(strip.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING);
      const heading = strip.querySelector('.recognition-heading').getBoundingClientRect();
      const action = strip.querySelector('.recognition-actions').getBoundingClientRect();
      return follows(detail.querySelector('.related-tasks')) && follows(detail.querySelector('.timeline-tabs')) &&
        heading.right < action.left && Math.abs(heading.top - action.top) <= 2 && strip.scrollWidth <= strip.clientWidth + 1;
    }));
    assert.ok((await proposeButton.boundingBox()).height >= 44);
  }
  await page.evaluate(() => document.fonts.ready);
  await checkStrip();
  await page.screenshot({path: output + '/archive-zero-desktop.png', animations: 'disabled'});
  await page.setViewportSize({width:320, height:844});
  await checkStrip();
  await page.setViewportSize({width:390, height:844});
  await panel.scrollIntoViewIfNeeded();
  await checkStrip();
  await page.screenshot({path: output + '/archive-zero-mobile.png', animations: 'disabled'});
  await proposeButton.click();
  const dialog = page.getByRole('dialog', {name: '提议清退复核'});
  await dialog.getByRole('option', {name: /11 月 22 日/}).waitFor({state: 'attached'});
  await dialog.getByLabel('观察依据').selectOption(evidence[0].id);
  await dialog.getByLabel('提议理由').fill(firstInput.reason);
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  assert.ok((await dialog.getByRole('button', {name: '提交提议'}).boundingBox()).height >= 40);
  await dialog.screenshot({path: output + '/proposal-form-mobile.png', animations: 'disabled'});
  await dialog.getByRole('button', {name: '提交提议'}).click();
  await panel.getByText('1/3 人', {exact: true}).waitFor();
  await panel.getByRole('list', {name: '提议成员'}).getByText('许照', {exact: true}).waitFor();
  await panel.getByRole('button', {name: '查看提议依据'}).click();
  await panel.getByText(firstInput.reason, {exact: true}).waitFor();
  await mcp(proposalTool, firstInput, first, 'ALREADY_PROPOSED');
  const secondInput = propose(subject.archiveId, evidence[1], '需要核实本人是否已经安排了交接。');
  assert.equal((await mcp(proposalTool, secondInput, second)).count, 2);
  assert.equal((await web(reviewPath, {actor: second, body: secondInput})).replayed, true);
  assert.equal((await progress(subject.archiveId)).count, 2);
  const thirdInput = propose(subject.archiveId, evidence[2], '两项工作仍待交接，需要核对原因。');
  const fourthInput = propose(subject.archiveId, evidence[2], '核对工作交接是否落实。');
  const raced = await Promise.allSettled([mcp(proposalTool, thirdInput, third), web(reviewPath, {actor: fourth, body: fourthInput})]);
  const accepted = raced.filter(result => result.status === 'fulfilled');
  assert.equal(accepted.length, 1, JSON.stringify(raced));
  assert.match(String(raced.find(result => result.status === 'rejected').reason), /REVIEW_ALREADY_STARTED/);
  assert.equal(accepted[0].value.triggered, true);
  const taskId = accepted[0].value.task_id;
  const replay = raced[0].status === 'fulfilled'
    ? await mcp(proposalTool, thirdInput, third) : await web(reviewPath, {actor: fourth, body: fourthInput});
  assert.equal(replay.task_id, taskId);
  assert.equal(replay.replayed, true);
  assert.equal(f.sqlite.prepare('SELECT count(*) count FROM work_tasks WHERE archive_id=?').get(subject.archiveId).count, 1);
  const scoped = await mcp('get_member_removal_review', {archive_id: subject.archiveId}, second);
  assert.equal(scoped.count, 3);
  const lastVoter = raced[0].status === 'fulfilled' ? third : fourth;
  assert.deepEqual(scoped.round.proposals.map(p => p.member_archive_id).sort(), [first.archiveId, second.archiveId, lastVoter.archiveId].sort());
  assert.equal(scoped.round.task_id, taskId);
  assert.equal(Date.parse(scoped.round.expires_at) - Date.parse(scoped.round.started_at), 30 * 86400000);
  const {archive} = await web('/archives/' + subject.archiveId, {actor: subject});
  assert.equal(archive.person_role, 'member');
  const identity = await mcp('whoami', {}, subject);
  assert.equal(identity.member.role, 'member');
  assert.equal((await web('/voting/eligibility', {actor: subject})).held, true);
  const details = await mcp('get_work_task', {id: taskId}, first);
  assert.equal(details.task.archive_id, subject.archiveId);
  assert.equal(details.task.owner_id, null);
  assert.equal(details.task.initiator_kind, 'system');
  assert.equal(details.task.initiator_id, zaojiSubject.id);
  assert.equal(details.task.created_by, zaojiSubject.id);
  assert.equal(details.events.find(event => event.kind === 'task.created').actor_id, zaojiSubject.id);
  const listed = (await web('/work-tasks?scope=all&state=all&limit=100')).tasks.find(item => item.id === taskId);
  assert.equal(listed.initiator_name, zaojiSubject.name);
  assert.ok(listed.initiator_version);
  assert.equal(details.task.purpose, removalReviewPurpose);
  assert.equal(details.task.delivery, removalReviewDelivery);
  assert.deepEqual(details.member_removal_review.proposals.map(item => item.evidence.observation_id).sort(), evidence.map(o => o.id).sort());
  await page.setViewportSize({width:1440, height:1000});
  await page.reload();
  await panel.getByText('3/3 人', {exact: true}).waitFor();
  const detailRequests = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/work-tasks/' + taskId) detailRequests.push(request);
  });
  await panel.getByRole('link', {name: '查看复核任务'}).click();
  await page.locator('.task-scene-meta-grid > div').filter({hasText:'发起人'}).getByText(zaojiSubject.name, {exact:true}).waitFor();
  const references = page.getByRole('region', {name: '清退复核提议依据'});
  await references.getByRole('link', {name: '查看观察 · 版本 1'}).first().waitFor();
  assert.equal(await references.getByRole('link').count(), 3);
  assert.equal(detailRequests.length, 1);
  await references.scrollIntoViewIfNeeded();
  await page.screenshot({path: output + '/review-task-desktop.png', animations: 'disabled'});
  await references.getByRole('link').first().click();
  await page.locator('#focused-content').getByText(evidence[0].body ?? '11 月 22 日例会后约定确认资料整理的交接时间，至 11 月 29 日未收到回复。').waitFor();
  await page.goto(base + '/tasks');
  await page.getByRole('button', {name:'看板大厅', exact:true}).click();
  const card = page.locator('.task-board-card').filter({hasText:details.task.title});
  const initiator = card.locator('.task-board-card-meta > span').filter({hasText:'发起'});
  await initiator.getByText(zaojiSubject.name, {exact:true}).waitFor();
  assert.equal(await initiator.locator('img').getAttribute('src'), '/avatars/members/' + zaojiSubject.id + '?v=' + listed.initiator_version);
  await card.screenshot({path: output + '/review-board-card.png', animations: 'disabled'});
  await page.goto(base + '/tasks?task=' + taskId);
  await page.getByRole('button', {name: '领取任务'}).click();
  const task = (await web('/work-tasks/' + taskId)).task;
  assert.equal(task.owner_id, first.id);
  await web('/work-tasks/comments/create', {body: {task_id: taskId, body: '已联系本人并核对事实，已报执委会，等待裁决。', request_id: uuid()}});
  const completion = {id: taskId, expected_version: task.version, result_text: '核实交接延误，本人已说明原因。执委会决定保留社员身份，已重新确定交接时间。'};
  assert.equal((await web('/work-tasks/complete', {body: {...completion, result_kind:'continue', request_id:uuid()}, status:400})).code, 'COMMITTEE_DECISION_REQUIRED');
  assert.equal((await web('/work-tasks/' + taskId)).task.status, 'open');
  await page.getByRole('button', {name: '提交交付'}).click();
  const delivery = page.getByRole('dialog', {name: '提交交付'});
  await delivery.getByRole('option', {name: '执委会已裁决，结果已登记'}).waitFor({state:'attached'});
  await page.setViewportSize({width:390, height:844});
  assert.ok(await delivery.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await delivery.screenshot({path: output + '/delivery-mobile.png', animations: 'disabled'});
  assert.equal((await web('/work-tasks/complete', {body: {...completion, result_kind:removalReviewResult, request_id:uuid()}, status:400})).code, 'OBSERVATION_REFERENCE_REQUIRED');
  const result = await record(subject.archiveId, completion.result_text);
  const completed = await mcp('complete_work_task', {...completion, result_kind:removalReviewResult, request_id:uuid(),
    references:[{observation_id:result.id, content_version:result.content_version}]}, first);
  assert.equal(completed.status, 'completed');
  assert.equal((await progress(subject.archiveId)).previous_round.task_status, 'completed');

  const firstExpired = await web(reviewPath, {body: propose(expiredSubject.archiveId, evidenceOther, '第一轮需要核实交接。')});
  assert.equal(firstExpired.count, 1);
  const boundary = new Date().toISOString();
  f.sqlite.prepare('UPDATE member_removal_review_rounds SET started_at=?, expires_at=? WHERE archive_id=?').run(
    new Date(Date.parse(boundary) - 30 * 86400000).toISOString(), boundary, expiredSubject.archiveId
  );
  const expired = await progress(expiredSubject.archiveId);
  assert.equal(expired.count, 0);
  assert.equal(expired.previous_round.proposals.length, 1);
  assert.equal(expired.round_number, 2);
  await mcp(proposalTool, propose(expiredSubject.archiveId, evidenceOther, '仍需核对。'), second, 'ROUND_CHANGED');
  const next = await mcp(proposalTool, propose(expiredSubject.archiveId, evidenceOther, '第二轮联系后还需再次确认。', 2), first);
  assert.equal(next.count, 1);
  assert.equal(next.task_id, null);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({passed: true, screenshots: output, checks: [
    'zero on desktop and mobile, proposal form, task and delivery', 'shared voting eligibility, duplicate and receipt replay',
    'concurrent third and fourth votes create one pending task', 'three pinned observation links and no identity or permission change',
    'Saki initiates the review in the board, detail, MCP and creation event, retaining the three actual voters',
    'claim, record progress, require committee result with archive observation, deliver via MCP', '30-day boundary and no rollover'
  ]}, null, 2));
} finally {
  await browser?.close();
  await new Promise(done => server.close(done));
  await Promise.allSettled(pending);
  f.close();
}
