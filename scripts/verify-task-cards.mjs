import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {historicalArchive} from '../tests/personnel-fixture.mjs';
import {Archives} from '../app/server/archives.ts';
import {generateMemberMonthlyFollowUps} from '../app/server/member-monthly-follow-ups.ts';

export async function verifyTaskCards({page, base, f, out}) {
  const archives = new Archives(f.env, f.actor, 'web');
  const names = ['小岚', '云岚WhisperingPinesStudio'];
  const ids = [];
  for (const name of names) {
    const {id} = await historicalArchive(f, archives, {type:'person', name, status:'已入伙', request_id:randomUUID()});
    f.sqlite.prepare("UPDATE archives SET created_at='2025-01-01T00:00:00Z' WHERE id=?").run(id);
    ids.push(id);
  }
  const batch = await generateMemberMonthlyFollowUps(f.env, f.actor, {archive_ids:ids, request_id:randomUUID()});
  assert.equal(batch.created_count, 2);
  const stored = f.sqlite.prepare("SELECT title,owner_id FROM work_tasks WHERE archive_id=? AND kind='monthly'");
  const {title} = stored.get(ids[0]);
  assert.equal(stored.get(ids[1]).title, title);
  const headings = names.map(name => name + ' · ' + title);
  const row = i => page.locator('.task-list-row').filter({hasText:headings[i]});
  const group = name => page.getByRole('region',{name,exact:true});
  const panels = page.locator('.task-index-panel');
  const search = async () => {
    await page.goto(base+'/tasks');
    await page.getByRole('textbox',{name:'搜索任务',exact:true}).fill('岚');
    await page.waitForFunction(expected => {
      const titles = [...document.querySelectorAll('.task-row-title strong')].map(el => el.textContent);
      return titles.length === expected.length && expected.every(title => titles.includes(title));
    }, headings);
  };
  await page.setViewportSize({width:390,height:844});
  await search();
  assert.deepEqual(await panels.locator('h2').allTextContents(),['待接取']);
  assert.equal(await group('待接取').locator('.task-index-item').count(),2);
  await row(0).getByText('待接取',{exact:true}).click();
  await page.getByRole('button',{name:'领取任务',exact:true}).click();
  await page.locator('.task-scene-badge').getByText('进行中',{exact:true}).waitFor();
  await page.getByRole('button',{name:'返回任务簿',exact:true}).click();
  await group('我的任务').getByText(headings[0],{exact:true}).waitFor();
  assert.equal(stored.get(ids[0]).owner_id,f.actor.id);
  assert.equal(stored.get(ids[0]).title,title);
  assert.equal(stored.get(ids[1]).owner_id,null);
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:950});
    await search();
    assert.deepEqual(await page.locator('.task-row-title strong').allTextContents(),headings);
    assert.deepEqual(await panels.locator('h2').allTextContents(),['我的任务','待接取']);
    assert.deepEqual(await panels.locator('.task-book-toolbar small').allTextContents(),['（1）','（1）']);
    assert.deepEqual(await group('我的任务').locator('.task-index-status').allTextContents(),['进行中']);
    assert.deepEqual(await group('待接取').locator('.task-index-status').allTextContents(),['待接取']);
    assert.equal(await page.locator('.task-recommendation h3').textContent(),headings[1]);
    for (const mode of ['light','night']) {
      if (await page.locator('html').getAttribute('data-theme') !== mode)
        await page.getByRole('button',{name:/切换到(日间|深夜)模式/}).click();
      await page.waitForFunction(value => document.documentElement.dataset.theme === value,mode);
      const [mine,waiting] = await panels.evaluateAll(els => els.map(el => el.getBoundingClientRect()));
      assert.ok(waiting.top - mine.bottom >= 16, 'leave a visible gap between task groups');
      assert.deepEqual(await panels.locator('.task-mark').allTextContents(),['?','!']);
      assert.ok(await page.locator('.task-workspace,.task-index-item,.task-recommendation').evaluateAll(els =>
        els.every(el => el.scrollWidth <= el.clientWidth + 1)));
      await page.screenshot({path:out+'/task-book-'+mode+'-'+width+'.png'});
    }
    await page.getByRole('button',{name:'看板大厅',exact:true}).click();
    await page.locator('.task-board-column.stage-active h3').filter({hasText:headings[0]}).waitFor();
    await page.locator('.task-board-column.stage-waiting h3').filter({hasText:headings[1]}).waitFor();
    assert.ok(await page.locator('.task-workspace,.task-board-card-main').evaluateAll(els =>
      els.every(el => el.scrollWidth <= el.clientWidth + 1)));
    await page.screenshot({path:out+'/task-hall-'+width+'.png'});
  }
  await page.getByRole('button',{name:'切换到日间模式'}).click();
  await search();
  await row(0).click();
  await page.getByRole('button',{name:'放弃',exact:true}).click();
  await page.getByRole('button',{name:'交还任务',exact:true}).click();
  await page.getByRole('button',{name:'领取任务',exact:true}).waitFor();
  await page.getByRole('button',{name:'返回任务簿',exact:true}).click();
  await group('待接取').getByText(headings[0],{exact:true}).waitFor();
  assert.equal(await panels.count(),1);
  assert.equal(stored.get(ids[0]).owner_id,null);
  console.log('task cards: P2 people, separate groups, mobile claim/release, persistence, day/night and hall passed');
}
