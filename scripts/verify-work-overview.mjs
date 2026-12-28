import {historicalSql} from '../tests/personnel-fixture.mjs';
import {verifyTaskCreation} from './verify-task-creation.mjs';
import {verifyTaskCards} from './verify-task-cards.mjs';
import {verifyMemberBackfill} from './verify-member-backfill.mjs';
import {verifyFeishuInvitation} from './verify-feishu-invitation.mjs';
import {verifyScrollHints} from './verify-scroll-hints.mjs';
import {verifyObservationContainers} from './verify-observation-containers.mjs';
import {verifyDisplayModes} from './verify-display-modes.mjs';
// Isolated real HTTP worker + SQLite services. No production records or credentials.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {createServer as createViteServer} from 'vite';
import {chromium} from 'playwright-core';
import {fixture} from '../tests/d1-fixture.mjs';
import {fixture as knowledgeFixture} from '../knowledge/tests/fixture.mjs';
import knowledgeWorker from '../knowledge/src/index.ts';
import {KnowledgeWorkspace} from '../knowledge/src/workspace.ts';
import worker from '../app/server/index.ts';
import {digest} from '../app/server/types.ts';
import {hashPassword} from '../app/server/password.ts';
import {overviewDemo} from '../app/shared/work-overview-demo.ts';
import {dayMs} from '../app/shared/work-overview.ts';

const f=fixture(),demo=overviewDemo(),token=randomUUID(),base='http://127.0.0.1:8796',out='tmp/verification/work-overview-v2';mkdirSync(out,{recursive:true});
f.sqlite.prepare('UPDATE members SET role=? WHERE id=?').run('admin',f.actor.id);f.actor.role='admin';f.sqlite.prepare("INSERT INTO credentials(id,member_id,hash,kind,name,auth_epoch,created_at,expires_at) VALUES(?,?,?,'session','ui-fixture',1,?,'2099-01-01T00:00:00.000Z')").run(randomUUID(),f.actor.id,await digest(token),new Date().toISOString());
// Seed the observed histories, not a second hand-built UI dataset.
historicalSql(f,()=>{for(const p of demo.people){
 f.sqlite.prepare("INSERT INTO archives(id,type,name,status,person_role,created_by,created_at,updated_at) VALUES(?,'person',?,?,?,?,?,?)").run(p.id,p.name,p.status,p.person_role,f.actor.id,p.created_at,p.created_at);
 for(const [i,s] of p.segments.filter(s=>s.source==='state').entries())f.sqlite.prepare("INSERT INTO archive_events(id,archive_id,actor_id,source,kind,before_json,after_json,created_at) VALUES(?,?,?,'web',?,?,?,?)").run(s.id,p.id,f.actor.id,i?'archive.state_changed':'archive.created',JSON.stringify(i?{status:p.segments[i-1].status}:null),JSON.stringify({status:s.status}),s.start);
 for(const s of p.segments)for(const x of s.placements)f.sqlite.prepare('INSERT INTO work_overview_placements(id,archive_id,event_id,resource_ids_json,note,usage,updated_at) VALUES(?,?,?,?,?,?,?)').run(x.id,p.id,s.id,JSON.stringify(x.resource_ids),x.note,x.usage,demo.as_of);
}
});
demo.resources[2].note='参与写作与编辑，一起完成文章';demo.resources[3].note='</style><script>window.__reportInjected=true</script>';
// FK resource references are JSON values, allowing imports of independently seeded fixtures.
for(const r of demo.resources)f.sqlite.prepare('INSERT INTO work_overview_resources(id,name,kind,purposes_json,capacity,active,note,updated_at) VALUES(?,?,?,?,?,1,?,?)').run(r.id,r.name,r.kind,JSON.stringify(r.purposes),r.capacity,r.note,demo.as_of);
for(const g of demo.gaps)f.sqlite.prepare('INSERT INTO work_overview_gaps(id,purpose,work,missing,updated_at) VALUES(?,?,?,?,?)').run(g.id,g.purpose,g.work,g.missing,demo.as_of);
const root=resolve('dist'),mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
f.env.ASSETS={async fetch(request){const pathname=decodeURIComponent(new URL(request.url).pathname);const file=resolve(root,'.'+pathname);if(!file.startsWith(root))return new Response('',{status:404});const target=existsSync(file)&&extname(file)?file:resolve(root,'index.html');return new Response(readFileSync(target),{headers:{'Content-Type':mime[extname(target)]??'application/octet-stream'}});}};
const pending=[];
f.actor.name=demo.people.find(p=>p.person_role==='member').name;
f.sqlite.prepare("UPDATE members SET name=? WHERE id=?").run(f.actor.name,f.actor.id);
f.sqlite.prepare("UPDATE archives SET linked_account_id=? WHERE person_role='member'").run(f.actor.id);
const k=knowledgeFixture();
const knowledgeEnv={ENVIRONMENT:'staging',KNOWLEDGE_DB:k.db,APP_ORIGIN:'https://knowledge.example',IDENTITY_ORIGIN:'https://identity.example',
 IDENTITY:{fetch:req=>worker.fetch(req,f.env,{waitUntil:promise=>pending.push(promise)})}};
f.env.CATALOG_ORIGIN=knowledgeEnv.APP_ORIGIN;
f.env.CATALOG={fetch:req=>knowledgeWorker.fetch(req,knowledgeEnv,{waitUntil:promise=>pending.push(promise)})};
const reviewers=k.actors.slice(0,3).map(actor=>new KnowledgeWorkspace(k.db,actor,k.clock));
const author=reviewers[0];
for(const name of ['审核','入社','协作']){
 const tag=await author.editCategory({name,definition:'',request_id:randomUUID()});
 for(const reviewer of reviewers)await reviewer.approveTag({id:tag.proposal_id,request_id:randomUUID()});
}
for(const [title,category] of [['交流准备','审核'],['作品整理','审核'],['跟进分工','入社'],['首次交流如何提问','审核'],['对接工作清单','入社'],['项目分工与交接','协作']]){
 k.advance(86400000);
 const branch=await author.createBranch({name:title,visibility:'private',request_id:randomUUID()});
 const doc=await author.save({branch_id:branch.id,expected_version:branch.version,title,body:'虚构验收材料',category,kind:'方法',message:'建立验收文档',request_id:randomUUID()});
 const version=await author.document(branch.id,doc.id);
 const merge=await author.submitReview({branch_id:branch.id,expected_version:doc.version,document_id:doc.id,version_id:version.id,reason:'虚构验收材料',request_id:randomUUID()});
 for(const reviewer of reviewers)await reviewer.approve({id:merge.id,head_id:merge.head_id,request_id:randomUUID()});
}
const server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const body=Buffer.concat(chunks);const request=new Request(base+req.url,{method:req.method,headers:req.headers,...(body.length?{body}: {})});const response=await worker.fetch(request,f.env,{waitUntil:p=>pending.push(p.catch(()=>{}))});res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));}catch(e){res.writeHead(500);res.end(String(e));}});
await new Promise(r=>server.listen(8796,'127.0.0.1',r));
const preview=await createViteServer({configFile:false,root:resolve('prototypes/frontend'),cacheDir:resolve('tmp/overview-verification-vite'),publicDir:resolve('public'),resolve:{dedupe:['react','react-dom']},server:{host:'127.0.0.1',port:5196,strictPort:true,fs:{allow:[resolve('.')]}}});await preview.listen();
const browser=await chromium.launch({channel:'msedge',headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1080}});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
await context.addCookies([{name:'cts_session',value:token,url:base}]);
async function assertFitted(){
 const layout=await page.evaluate(()=>{const tracks=[...document.querySelectorAll('.wo-track')];return {overflow:document.querySelector('.wo-timeline-scroll').scrollWidth>document.querySelector('.wo-timeline-scroll').clientWidth+1,ratios:tracks.map(el=>({width:el.getBoundingClientRect().width,sum:[...el.querySelectorAll('.wo-segment')].reduce((n,s)=>n+s.getBoundingClientRect().width,0),overflow:el.scrollWidth>el.clientWidth+1}))};});
 assert.equal(layout.overflow,false);assert.ok(layout.ratios.every(r=>!r.overflow&&r.sum<=r.width*.875+1));assert.ok(layout.ratios.some(r=>Math.abs(r.sum-r.width*.875)<1));
}

async function assertForecastAxis(view){
 const chart=page.getByRole('region',{name:'待跟进预测',exact:true}),axis=chart.getByRole('slider',{name:'预测天数',exact:true});
 assert.equal(await chart.getByText('查看未来',{exact:true}).count(),0);assert.equal(await chart.locator('.wo-forecast-control').count(),0);
 await axis.focus();await axis.press('End');assert.equal(await axis.inputValue(),'30');await chart.getByRole('button',{name:'查看30天后待跟进名单',exact:true}).click();await page.getByRole('dialog',{name:'30天后待跟进',exact:true}).waitFor();await page.keyboard.press('Escape');
 await axis.focus();await axis.press('Home');assert.equal(await axis.inputValue(),'0');await chart.getByRole('button',{name:'14天后',exact:true}).click();assert.equal(await axis.inputValue(),'14');
 await axis.scrollIntoViewIfNeeded();const box=await axis.boundingBox();await page.mouse.move(box.x+7+(box.width-14)*14/30,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+7+(box.width-14)*21/30,box.y+box.height/2,{steps:8});await page.mouse.up();assert.equal(await axis.inputValue(),'21');
 await axis.focus();await axis.press('ArrowLeft');assert.equal(await axis.inputValue(),'20');assert.match(await axis.getAttribute('aria-valuetext'),/^20天后/);await axis.press('Enter');await page.getByRole('dialog',{name:'20天后待跟进',exact:true}).waitFor();await page.keyboard.press('Escape');
 await chart.getByRole('button',{name:'7天后',exact:true}).click();await chart.screenshot({path:out+'/forecast-axis-'+view+'.png'});assert.equal(await chart.evaluate(el=>el.scrollWidth>el.clientWidth),false);
 const plot=await chart.locator('.wo-plot').boundingBox();
 assert.ok(Math.abs(box.x+7-plot.x)<1&&Math.abs(box.width-14-plot.width)<1,'slider thumb and line share both endpoints');
 const ticks=(await chart.locator('.wo-grid-line span').allTextContents()).map(Number);
 assert.equal(ticks[0],0);
 assert.ok(ticks.length>=3&&ticks.every((v,i)=>Number.isInteger(v)&&v===i*ticks[1]&&ticks[1]>0));
 const selected=await chart.locator('.wo-crosshair').boundingBox();
 const total=(await chart.locator('.wo-breakdown b').allTextContents()).reduce((n,v)=>n+Number(v),0);
 assert.match(await axis.getAttribute('aria-valuetext'),new RegExp('^7天后，'+total+'\\D'));
 assert.ok(Math.abs(selected.x-plot.x-plot.width*7/30)<1);
 assert.ok(Math.abs(selected.height-plot.height*total/ticks.at(-1))<1);
 const list=await chart.locator('.wo-forecast-selection').boundingBox();
 assert.ok(list.y+list.height<=plot.y);
 const library=page.getByRole('region',{name:'知识库',exact:true});
 await library.locator('.wo-documents a').first().waitFor({timeout:5000});
 assert.deepEqual(await library.locator('.wo-tag-bars b').allTextContents(),['3','2','1']);
 assert.equal(await library.locator('.wo-documents a').count(),3);
 assert.match(await library.locator('.wo-documents a').first().getAttribute('href'),/^\/knowledge\?document=.+&scope=main$/);
 await library.screenshot({path:out+'/knowledge-'+view+'.png'});
 assert.equal(await library.evaluate(el=>el.scrollWidth>el.clientWidth),false);
 const points=await chart.locator('.wo-forecast polyline').evaluate(el=>Array.from(el.points,p=>[p.x,p.y]));
 assert.equal(points.length,31);
 assert.ok(points.every(([x,y],i)=>x===i&&Number.isInteger(y)&&y>=0&&y<=ticks.at(-1)));
 const source=await page.request.get(base+'/api/work-overview?type=all');
 assert.ok(source.ok());
 const {as_of,people}=await source.json();
 for(const [i,y] of points){
   const due=people.filter(person=>Date.parse(person.due_at)<=Date.parse(as_of)+i*dayMs);
   assert.equal(ticks.at(-1)-y,due.length,`forecast day ${i}`);
 }
 assert.equal(ticks.at(-1)-points[7][1],total);
 assert.equal(await chart.locator('.wo-breakdown b').count(),5);
 assert.equal(await chart.locator('.wo-forecast rect').count(),0);
 await chart.getByRole('button',{name:'查看7天后待跟进名单',exact:true}).click();
 assert.equal(await page.getByRole('dialog').locator('.wo-followup-row').count(),total);
 await page.keyboard.press('Escape');
 await chart.locator('.wo-forecast').click({position:{x:plot.width/3,y:plot.height/2}});
 assert.equal(await axis.inputValue(),'10');
 await chart.getByRole('button',{name:'7天后',exact:true}).click();
 await page.locator('.wo-main').screenshot({path:out+'/entry-'+view+'.png'});
}

try{
 await page.goto(base+'/statistics/work');await page.getByRole('heading',{name:'人事工作总览',exact:true}).waitFor();await page.getByRole('button',{name:'林晓',exact:true}).waitFor();
 assert.equal(await page.getByRole('heading',{level:1}).count(),1);assert.equal(await page.getByRole('button',{name:'刷新统计',exact:true}).count(),1);assert.equal(await page.getByRole('button',{name:'刷新',exact:true}).count(),0);assert.equal(await page.locator('.wo-visuals > .wo-main, .wo-visuals > .statistics-trend, .wo-charts > .wo-panel').count(),4);assert.equal((await fetch(base+'/api/statistics/weekly-report')).status,401);
 assert.equal(await page.locator('.wo-row').count(),4);assert.equal(await page.getByRole('button',{name:'苏青',exact:true}).count(),0);
 await assertFitted();
 assert.ok((await page.locator('.wo-ruler span').allTextContents()).every(s=>/^\d+天$/.test(s)));assert.ok((await page.locator('.wo-segment-head em').allTextContents()).every(s=>/^(\d+天|不足 1 天)$/.test(s)));
 await page.screenshot({path:out+'/desktop-4x3.png',fullPage:true});
 await assertForecastAxis('desktop');
 await page.setViewportSize({width:320,height:850});
 await page.evaluate(()=>document.documentElement.dataset.theme='night');
 for(const card of ['wo-main','wo-knowledge','wo-prediction']){
   const region=page.locator('.'+card);
   assert.equal(await region.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
   await region.screenshot({path:out+'/'+card+'-night.png'});
 }
 assert.equal(await page.locator('.wo-forecast-axis input').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
 assert.ok(await page.locator('.wo-segment').evaluateAll(items=>items.every(el=>{
   const style=getComputedStyle(el);
   return style.backgroundColor!==style.getPropertyValue('--wo-tint')&&Number(style.backgroundColor.match(/\d+/)[0])<130;
 })));
 await page.evaluate(()=>document.documentElement.dataset.theme='light');
 await page.setViewportSize({width:1440,height:1080});
 const stages=page.getByRole('group',{name:'按当前阶段筛选档案'});
 assert.equal(await stages.locator('button b').first().innerText(),'4');
 await page.getByLabel('仅看社员').check();
 assert.equal(await page.locator('.wo-row').count(),4);
 assert.equal(await page.locator('.wo-breakdown b').innerText(),'1');
 await page.getByRole('button',{name:'查看7天后待跟进名单'}).click();
 await page.getByRole('dialog').getByRole('button',{name:'苏青',exact:true}).waitFor();
 await page.keyboard.press('Escape');
 await stages.getByRole('button',{name:/接触/}).click();
 assert.equal(await page.locator('.wo-row').count(),2);
 await page.locator('.wo-forecast-filters').getByText('接触',{exact:true}).waitFor();
 await page.getByPlaceholder('搜索名称',{exact:true}).fill('查无此名');
 await page.getByRole('button',{name:'查看7天后待跟进名单'}).click();
 await page.getByRole('dialog').getByText('当天暂无待跟进对象').waitFor();
 await page.keyboard.press('Escape');
 await page.locator('.wo-forecast-filters').getByRole('button',{name:'清除筛选'}).click();
 assert.equal(await page.locator('.wo-forecast-filters').count(),0);
 assert.equal(await page.locator('.wo-row').count(),4);
 await page.getByRole('button',{name:'资源与缺口',exact:true}).click();
 await page.getByRole('button',{name:'可接收人数',exact:true}).click();assert.equal(await page.getByRole('button',{name:'可接收人数',exact:true}).getAttribute('aria-pressed'),'true');await page.locator('.wo-visuals').screenshot({path:out+'/capacity-and-forecast.png'});
 await page.getByRole('link',{name:'资源工具',exact:true}).click();await page.getByRole('heading',{name:'资源工具',exact:true}).waitFor();await page.screenshot({path:out+'/resource-tool-desktop.png',fullPage:true});assert.equal((await fetch(base+'/api/resources')).status,401);await page.getByRole('button',{name:'＋ 新建资源',exact:true}).click();
 await page.getByLabel('资源名称',{exact:true}).fill('界面验证资源');await page.getByLabel('资源类型',{exact:true}).fill('共享设备');await page.getByLabel('用途',{exact:true}).fill('录音、直播支持');assert.equal(await page.locator('.wo-purposes').count(),0);await page.getByLabel('可接收人数',{exact:true}).fill('12');
 await page.screenshot({path:out+'/resource-form-desktop.png',fullPage:true});let resourceDropped=false;await page.route('**/api/resources/save',async route=>{if(!resourceDropped){resourceDropped=true;await route.fetch();await route.abort('failed');}else await route.continue();});await page.getByRole('button',{name:'保存',exact:true}).click();await page.getByRole('dialog').waitFor({state:'detached'});await page.unroute('**/api/resources/save');assert.equal(f.sqlite.prepare('SELECT count(*) n FROM work_overview_resources WHERE name=?').get('界面验证资源').n,1);await page.reload();await page.getByRole('searchbox',{name:'搜索资源',exact:true}).fill('直播支持');await page.getByRole('button',{name:/界面验证资源/}).click();assert.equal(await page.getByLabel('可接收人数',{exact:true}).inputValue(),'12');assert.equal(await page.getByLabel('用途',{exact:true}).inputValue(),'录音、直播支持');await page.getByLabel('说明',{exact:true}).fill('修改后保留');await page.getByRole('button',{name:'保存',exact:true}).click();await page.getByRole('dialog').waitFor({state:'detached'});await page.goto(base+'/statistics');await page.getByRole('button',{name:'林晓',exact:true}).waitFor();
 await page.getByRole('button',{name:'资源与缺口',exact:true}).click();
 await page.getByRole('button',{name:'＋ 记录缺口',exact:true}).click();await page.getByLabel('为了完成什么工作').fill('落实一次联系');await page.getByLabel('目前缺什么').fill('需要一位接待人');await page.getByRole('button',{name:'保存',exact:true}).click();await page.getByRole('dialog').waitFor({state:'detached'});await page.getByRole('button',{name:'落实一次联系 需要一位接待人'}).waitFor();
 await page.getByRole('button',{name:/林晓.*第1段/}).click();await page.getByRole('button',{name:'编辑本段落实'}).click();assert.equal(await page.locator('dialog[open]').count(),0);await page.getByLabel('实际行动与落实说明').fill('已经安排沟通');await page.getByRole('button',{name:'已落实',exact:true}).click();await page.locator('.wo-resource-select summary').click();await page.getByLabel('搜索关联资源',{exact:true}).fill('审核');assert.equal(await page.locator('.wo-resource-options label').count(),1);await page.getByLabel('搜索关联资源',{exact:true}).fill('');await page.screenshot({path:out+'/placement-inline-desktop.png',fullPage:true});await page.getByRole('button',{name:'保存落实',exact:true}).click();await page.getByRole('form',{name:'编辑本段落实'}).waitFor({state:'detached'});await page.getByRole('button',{name:'编辑本段落实'}).click();assert.equal(await page.getByLabel('实际行动与落实说明').inputValue(),'已经安排沟通');await page.getByLabel('实际行动与落实说明').fill('此修改应取消');await page.getByRole('button',{name:'取消',exact:true}).click();await page.getByRole('button',{name:'编辑本段落实'}).click();assert.equal(await page.getByLabel('实际行动与落实说明').inputValue(),'已经安排沟通');await page.getByRole('button',{name:'取消',exact:true}).click();await page.keyboard.press('Escape');
 // Drawer: observation -> recommendation -> assigned task, with historical white supply retained.
 await page.locator('.wo-row').filter({has:page.getByRole('button',{name:'林晓',exact:true})}).locator('.wo-segment').last().click();
 const drawer=page.getByRole('complementary',{name:'林晓的经历详情'});
 assert.equal(await drawer.getByRole('button',{name:'保存需求',exact:true}).count(),0);await drawer.getByRole('heading',{name:'推荐对接',exact:true}).waitFor();
 await drawer.getByRole('button',{name:'＋ 新增观察',exact:true}).click();await drawer.getByLabel('新增观察',{exact:true}).fill('刚联系，想参与写作，需要介绍一位协作人。');
 let dropped=false;await page.route('**/api/observations/create',async route=>{if(!dropped){dropped=true;await route.fetch();await route.abort('failed');}else await route.continue();});
 await drawer.getByRole('button',{name:'保存观察',exact:true}).click();await drawer.locator('.wo-observations').getByText('刚联系，想参与写作，需要介绍一位协作人。',{exact:true}).waitFor();await page.unroute('**/api/observations/create');
 assert.equal(f.sqlite.prepare('SELECT count(*) n FROM observations WHERE archive_id=?').get(demo.people[0].id).n,1);
 assert.equal(await drawer.locator('.wo-related-work').getAttribute('open'),null);assert.equal(await drawer.locator('.wo-stage-heading,.wo-segment-picker').count(),0);await drawer.getByLabel('新增观察',{exact:true}).waitFor({state:'detached'});
 // The recommendation uses the just-created observation; creation survives a lost response.
 await drawer.locator('.wo-candidate').filter({hasText:'项目A'}).getByRole('button',{name:'安排对接 →',exact:true}).click();
 const handoff=drawer.getByRole('form',{name:'安排对接',exact:true});await handoff.getByLabel('任务标题',{exact:true}).fill('为林晓安排写作对接');await handoff.getByLabel('要做什么',{exact:true}).fill('确认写作意愿，与项目接待人安排一次协作');await handoff.getByLabel('截止时间',{exact:true}).fill('2098-12-01T12:00');
 page.once('dialog',dialog=>dialog.dismiss());await page.getByRole('button',{name:'许安',exact:true}).click();assert.equal(await handoff.getByLabel('任务标题',{exact:true}).inputValue(),'为林晓安排写作对接');
 await page.screenshot({path:out+'/recommendation-form-desktop.png',fullPage:true});
 let droppedHandoff=false;await page.route('**/api/work-tasks/create',async route=>{if(!droppedHandoff){droppedHandoff=true;await route.fetch();await route.abort('failed');}else await route.continue();});
 await handoff.getByRole('button',{name:'确认并创建任务',exact:true}).click();await drawer.getByText('已创建对接任务',{exact:false}).waitFor();await page.unroute('**/api/work-tasks/create');
 const link=f.sqlite.prepare('SELECT * FROM work_recommendation_links WHERE archive_id=?').get(demo.people[0].id);assert.ok(link);assert.equal(f.sqlite.prepare('SELECT owner_id FROM work_tasks WHERE id=?').get(link.task_id).owner_id,f.actor.id);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM work_recommendation_links').get().n,1);assert.equal(f.sqlite.prepare('SELECT observation_id FROM work_recommendation_links').get().observation_id,f.sqlite.prepare('SELECT id FROM observations WHERE archive_id=?').get(demo.people[0].id).id);
 await drawer.locator('.wo-evidence-history summary').click();await page.screenshot({path:out+'/recommendations-desktop.png',fullPage:true});
 await drawer.getByRole('combobox',{name:'选择经历'}).selectOption(demo.people[0].segments[1].id);
 await drawer.getByRole('button',{name:'编辑本段落实'}).click();await page.locator('.wo-resource-select summary').click();for(const box of await page.locator('.wo-resource-options input:checked').all())await box.uncheck();await page.getByRole('button',{name:'保存落实',exact:true}).click();await page.getByRole('form',{name:'编辑本段落实'}).waitFor({state:'detached'});
 await drawer.getByRole('button',{name:'＋ 补记观察',exact:true}).click();await drawer.getByLabel('新增观察',{exact:true}).fill('审核期间提供过支持，对接资源待补齐。');await drawer.getByLabel('补记往事',{exact:true}).check();await drawer.getByLabel('发生时间',{exact:true}).fill(new Date(Date.parse(demo.people[0].segments[1].start)+86400000).toISOString().slice(0,16));await drawer.getByRole('button',{name:'保存观察',exact:true}).click();await drawer.getByRole('button',{name:'登记白色资源',exact:true}).waitFor();
 await drawer.getByRole('button',{name:'登记白色资源',exact:true}).click();await page.getByLabel('可接收人数',{exact:true}).fill('3');await page.getByRole('button',{name:'登记',exact:true}).click();await page.getByRole('dialog').waitFor({state:'detached'});await drawer.getByRole('button',{name:'白色资源 · 补齐',exact:true}).waitFor();
 await page.screenshot({path:out+'/drawer-desktop.png',fullPage:true});
 await drawer.getByRole('button',{name:'白色资源 · 补齐',exact:true}).click();await page.getByLabel('关联资源',{exact:true}).selectOption(demo.resources[0].id);await page.getByRole('button',{name:'保存',exact:true}).click();await page.getByRole('dialog').waitFor({state:'detached'});assert.equal(f.sqlite.prepare('SELECT resource_id FROM work_overview_white_resources').get().resource_id,demo.resources[0].id);
 await page.keyboard.press('Escape');
 // Actual task creation reuses the existing form and associates this exact archive.
 await page.getByRole('button',{name:/陈禾.*第1段/}).click();await page.locator('.wo-related-work summary').click();await page.getByRole('button',{name:'创建跟进任务'}).click();await page.getByRole('dialog',{name:'发布任务'}).waitFor();await page.getByText('相关对象：陈禾',{exact:true}).waitFor();await page.screenshot({path:out+'/task-form-desktop.png',fullPage:true});await page.getByRole('button',{name:'发布任务',exact:true}).click();await page.getByRole('dialog').waitFor({state:'detached'});assert.equal(f.sqlite.prepare('SELECT count(*) n FROM work_tasks WHERE archive_id=?').get(demo.people[1].id).n,1);
 const taskId=f.sqlite.prepare('SELECT task_id FROM work_overview_followups WHERE archive_id=?').get(demo.people[1].id).task_id;
 await page.goto(base+'/tasks?task='+taskId);await page.getByRole('button',{name:'指派负责人',exact:true}).click();await page.getByRole('button',{name:'负责人',exact:true}).click();await page.getByRole('option').filter({hasText:f.actor.name}).click();await page.getByLabel('指派说明',{exact:true}).fill('明确本次联系责任');await page.screenshot({path:out+'/assignment-desktop.png',fullPage:true});await page.getByRole('button',{name:'确认指派',exact:true}).click();await page.getByRole('dialog',{name:'指派负责人',exact:true}).waitFor({state:'detached'});assert.equal(f.sqlite.prepare('SELECT owner_id FROM work_tasks WHERE id=?').get(taskId).owner_id,f.actor.id);
 await page.getByRole('button',{name:'提交交付',exact:true}).click();await page.getByRole('button',{name:'记录本次观察',exact:true}).click();await page.getByLabel('本次观察',{exact:true}).fill('本轮尝试联系，未收到回复，三天后再联系。');await page.getByRole('button',{name:'保存到档案并引用',exact:true}).click();await page.getByText('已选 1 条',{exact:true}).waitFor();await page.getByLabel('完成结果',{exact:true}).selectOption('unable_to_contact');await page.getByLabel('结果说明',{exact:true}).fill('已记录联系尝试，继续跟进');await page.getByLabel('下一次联系时间',{exact:true}).fill('2098-12-01T12:00');await page.screenshot({path:out+'/contact-attempt-form.png',fullPage:true});await page.getByRole('button',{name:'记录尝试并继续跟进',exact:true}).click();await page.getByRole('dialog',{name:'提交交付',exact:true}).waitFor({state:'detached'});assert.equal(f.sqlite.prepare('SELECT status FROM work_tasks WHERE id=?').get(taskId).status,'open');assert.equal(f.sqlite.prepare("SELECT count(*) n FROM work_task_events WHERE task_id=? AND kind='task.contact_attempted'").get(taskId).n,1);
 await page.goto(base+'/statistics/work');await page.locator('.wo-row').filter({has:page.getByRole('button',{name:'陈禾',exact:true})}).locator('.wo-segment').last().click();await page.locator('.wo-related-work summary').click();await page.getByRole('button',{name:'＋ 新建任务',exact:true}).click();await page.getByRole('dialog',{name:'发布任务'}).waitFor();await page.getByLabel('标题',{exact:true}).fill('介绍写作协作人');await page.getByLabel('要处理什么',{exact:true}).fill('安排一次写作对接');await page.getByRole('button',{name:'发布任务',exact:true}).click();await page.getByRole('dialog').waitFor({state:'detached'});assert.equal(f.sqlite.prepare('SELECT count(*) n FROM work_tasks WHERE archive_id=?').get(demo.people[1].id).n,2);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM work_overview_followups WHERE archive_id=?').get(demo.people[1].id).n,1);
 await page.goto(base+'/statistics/work');await page.getByRole('button',{name:/陈禾.*第1段/}).click();await page.locator('.wo-related-work summary').click();await page.getByRole('button',{name:/联系跟进/}).waitFor();await page.keyboard.press('Escape');
 await page.setViewportSize({width:390,height:844});await assertFitted();await assertForecastAxis('mobile');await page.screenshot({path:out+'/mobile.png',fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.locator('.wo-row').filter({has:page.getByRole('button',{name:'林晓',exact:true})}).locator('.wo-segment').last().click();await page.getByRole('button',{name:'＋ 新增观察',exact:true}).click();await page.getByLabel('新增观察',{exact:true}).fill('手机端记录本次沟通，确认想参与写作');await page.getByRole('button',{name:'保存观察',exact:true}).click();await page.locator('.wo-observations').getByText('手机端记录本次沟通，确认想参与写作',{exact:true}).waitFor();await page.screenshot({path:out+'/drawer-mobile.png',fullPage:true});await page.locator('.wo-candidate').filter({hasText:'项目A'}).getByRole('button',{name:'安排对接 →',exact:true}).click();await page.screenshot({path:out+'/recommendation-form-mobile.png',fullPage:true});assert.equal(await page.locator('.wo-drawer').evaluate(el=>el.scrollWidth>el.clientWidth),false);await page.getByRole('form',{name:'安排对接',exact:true}).getByRole('button',{name:'确认并创建任务',exact:true}).click();await page.getByText('已创建对接任务',{exact:false}).waitFor();assert.equal(f.sqlite.prepare('SELECT count(*) n FROM work_recommendation_links').get().n,2);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.getByRole('button',{name:'编辑本段落实',exact:true}).click();await page.getByLabel('实际行动与落实说明').fill('手机端原地落实，无需填写资源');await page.locator('.wo-resource-select summary').click();for(const box of await page.locator('.wo-resource-options input:checked').all())await box.uncheck();await page.screenshot({path:out+'/placement-inline-mobile.png',fullPage:true});assert.equal(await page.locator('dialog[open]').count(),0);assert.equal(await page.locator('.wo-drawer').evaluate(el=>el.scrollWidth>el.clientWidth),false);await page.getByRole('button',{name:'保存落实',exact:true}).click();await page.getByRole('form',{name:'编辑本段落实'}).waitFor({state:'detached'});await page.getByRole('button',{name:'关闭经历详情',exact:true}).click();
 await page.getByRole('link',{name:'资源工具',exact:true}).click();await page.getByRole('button',{name:/界面验证资源/}).click();await page.getByLabel('说明',{exact:true}).fill('手机端保存');await page.locator('.resource-editor fieldset').evaluate(el=>{el.scrollTop=el.scrollHeight;});await page.screenshot({path:out+'/resource-form-mobile.png',fullPage:true});await page.getByRole('button',{name:'保存',exact:true}).click();await page.getByRole('dialog').waitFor({state:'detached'});assert.equal(f.sqlite.prepare('SELECT note FROM work_overview_resources WHERE name=?').get('界面验证资源').note,'手机端保存');await page.goto(base+'/statistics');await page.getByRole('button',{name:'林晓',exact:true}).waitFor();

 // Deleting a referenced resource removes live supply, not the person's history.
 await page.getByRole('link',{name:'资源工具',exact:true}).click();await page.locator('.resource-row').filter({hasText:'接触群A'}).click();await page.getByRole('button',{name:'删除资源',exact:true}).click();await page.screenshot({path:out+'/resource-delete-mobile.png',fullPage:true});await page.getByRole('button',{name:'确认删除资源',exact:true}).click();await page.getByRole('dialog').waitFor({state:'detached'});await page.reload();await page.getByRole('button',{name:/界面验证资源/}).waitFor();assert.equal(await page.locator('.resource-row').filter({hasText:'接触群A'}).count(),0);await page.goto(base+'/statistics');await page.getByRole('button',{name:'林晓',exact:true}).waitFor();
 await page.locator('.wo-row').filter({has:page.getByRole('button',{name:'林晓',exact:true})}).locator('.wo-segment').last().click();await page.getByRole('combobox',{name:'选择经历'}).selectOption(demo.people[0].segments[0].id);await page.getByRole('button',{name:'编辑本段落实',exact:true}).click();await page.locator('.wo-resource-select summary').click();await page.getByText('接触群A（已删除）',{exact:true}).waitFor();await page.getByRole('button',{name:'取消',exact:true}).click();await page.keyboard.press('Escape');
 // A multi-year row still fits; filtering and resizing recompute the shared scale.
 const longId=demo.people[3].id,firstEvent=demo.people[3].segments[0].id;
 f.sqlite.prepare('UPDATE archive_events SET created_at=? WHERE id=?').run(new Date(Date.now()-1600*dayMs).toISOString(),firstEvent);
 await page.reload();await page.getByRole('button',{name:'唐宁',exact:true}).waitFor();await assertFitted();await page.screenshot({path:out+'/long-history-mobile.png',fullPage:true});
 await page.setViewportSize({width:1440,height:1080});await assertFitted();await page.getByRole('textbox',{name:'搜索人员或组织'}).fill('林晓');await assertFitted();await page.getByRole('textbox',{name:'搜索人员或组织'}).fill('');await page.screenshot({path:out+'/long-history-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});
 await page.goto(base+'/tasks?task='+taskId);await page.getByRole('button',{name:'指派负责人',exact:true}).click();await page.getByRole('button',{name:'负责人',exact:true}).click();await page.getByRole('option').filter({hasText:f.actor.name}).click();await page.getByLabel('指派说明',{exact:true}).fill('手机端核对指派');await page.screenshot({path:out+'/assignment-mobile.png',fullPage:true});await page.getByRole('button',{name:'确认指派',exact:true}).click();await page.getByRole('dialog',{name:'指派负责人',exact:true}).waitFor({state:'detached'});
 // Unified statistics preserves filters in a copied URL and exports four real-data views offline.
 await page.goto(base+'/statistics');await page.getByRole('button',{name:'林晓',exact:true}).waitFor();await page.locator('.statistics-summary').waitFor();assert.equal(await page.getByRole('button',{name:'只看自己',exact:true}).count(),0);assert.ok(await page.locator('.statistics-self').count());
 assert.equal(await page.locator('.statistics-modes,.statistics-filters,.statistics-presets,.statistics-method').count(),0);assert.equal(await page.locator('.statistics-trend .statistics-details').count(),1);
 await page.getByText('查看逐期数据',{exact:true}).click();assert.ok(await page.locator('.statistics-periods tbody tr').count()>0);await page.getByText('查看逐期数据',{exact:true}).click();
 // The PDF captures the current filtered page directly, including its personal section.
 await page.getByRole('textbox',{name:'搜索人员或组织'}).fill('林晓');
 await page.getByRole('button',{name:'累计',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'唐宁',exact:true}).count(),0);
 assert.equal(await page.getByLabel('周报格式',{exact:true}).count(),0);
 const pendingDownload=page.waitForEvent('download');
 await page.getByRole('button',{name:'导出当前页 PDF'}).click();
 const pdf=await pendingDownload;
 assert.match(pdf.suggestedFilename(),/^人事工作总览-.*\.pdf$/);
 const pdfPath=resolve(out,'statistics-current.pdf');
 await pdf.saveAs(pdfPath);
 assert.equal(readFileSync(pdfPath).subarray(0,5).toString(),'%PDF-');
 assert.equal(await page.getByRole('textbox',{name:'搜索人员或组织'}).inputValue(),'林晓');
 await page.setViewportSize({width:1440,height:1080});
 await context.grantPermissions(['clipboard-read','clipboard-write']);await page.getByRole('button',{name:'复制链接',exact:true}).click();await page.getByRole('button',{name:'已复制',exact:true}).waitFor();const copied=await page.evaluate(()=>navigator.clipboard.readText());assert.equal(new URL(copied).searchParams.get('interval'),'day');await page.goto(copied);await page.getByRole('button',{name:'林晓',exact:true}).waitFor();
 // The shared Agent landing page stays usable with the real connection endpoint.
 // Real archive navigation and identity-bound member links, then share both object types.
 const linkedId=demo.people.find(p=>p.person_role==='member').id,linkedName=f.actor.name;
 await page.goto(base+'/statistics');await page.locator('.statistics-self a').waitFor();await page.locator('.statistics-self a').click();await page.locator('.entity-heading h1').filter({hasText:linkedName}).waitFor();assert.equal(new URL(page.url()).searchParams.get('archive'),linkedId);assert.equal(new URL(page.url()).pathname,'/members');
 await page.goto(base+'/statistics');await page.getByRole('button',{name:'林晓',exact:true}).click();await page.locator('.entity-heading h1').filter({hasText:'林晓'}).waitFor();assert.equal(new URL(page.url()).searchParams.get('archive'),demo.people[0].id);
 const shareTask=f.sqlite.prepare('SELECT id FROM work_tasks LIMIT 1').get();assert.ok(shareTask);
 const shareObservation=f.sqlite.prepare('SELECT id,archive_id FROM observations WHERE deleted=0 LIMIT 1').get();assert.ok(shareObservation);
 const sharePaths=[['archive','/members?archive='+linkedId],['task','/tasks?task='+shareTask.id],['observation','/?archive='+shareObservation.archive_id+'&observation='+shareObservation.id]];
 const shareButton=(target,kind)=>(kind==='observation'?target.locator('#focused-content'):target).getByRole('button',{name:kind==='archive'?'分享档案':kind==='task'?'分享任务':'分享观察',exact:true});
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:1080});
  for(const [kind,path] of sharePaths){
   await page.goto(base+path);await shareButton(page,kind).waitFor();
   if(kind==='observation'){await page.waitForFunction(()=>document.activeElement?.id==='focused-content');assert.equal(await page.locator('#focused-content').evaluate(el=>{const a=el.getBoundingClientRect(),b=el.closest('.detail-scroll').getBoundingClientRect();return a.top>=b.top&&a.top<b.bottom;}),true);}
   await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.__sharedUrl=value;}}}));
   await shareButton(page,kind).click();await shareButton(page,kind).filter({hasText:'链接已复制'}).waitFor();assert.equal(await page.evaluate(()=>window.__sharedUrl),base+path);
   await page.goto(await page.evaluate(()=>window.__sharedUrl));await shareButton(page,kind).waitFor();await page.reload();await shareButton(page,kind).waitFor();
   if(kind==='observation')await page.waitForFunction(()=>document.activeElement?.id==='focused-content');
   await page.screenshot({path:out+'/share-'+kind+'-'+width+'.png',fullPage:true,animations:'disabled'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('blocked');}}}));
   await shareButton(page,kind).click();await page.getByRole('dialog',{name:'分享链接',exact:true}).waitFor();assert.equal(await page.getByLabel('复制此链接',{exact:true}).inputValue(),base+path);await page.screenshot({path:out+'/share-fallback-'+kind+'-'+width+'.png',fullPage:true,animations:'disabled'});await page.keyboard.press('Escape');
   if(kind==='observation'){await page.getByRole('button',{name:'返回档案',exact:true}).click();await page.locator('#focused-content').waitFor({state:'detached'});await page.goBack();await shareButton(page,kind).waitFor();}
   if(kind==='archive'){await page.getByRole('button',{name:'关闭档案详情',exact:true}).click();await page.locator('.detail-panel').waitFor({state:'detached'});await page.goBack();await shareButton(page,kind).waitFor();}
   if(kind==='task'){await page.getByRole('button',{name:'返回任务簿',exact:true}).click();await page.locator('.task-scene').waitFor({state:'detached'});await page.goBack();await shareButton(page,kind).waitFor();}
  }
 }
 const fixturePassword='test-only-'+randomUUID();f.sqlite.prepare('UPDATE members SET password_hash=? WHERE id=?').run(await hashPassword(fixturePassword),f.actor.id);
 for(const [kind,path] of sharePaths){
  const receiver=await browser.newContext({viewport:{width:390,height:844}}),target=await receiver.newPage();await target.goto(base+path);await target.locator('input[name=password]').waitFor();assert.equal(new URL(target.url()).search, new URL(base+path).search);assert.equal((await receiver.request.get(base+'/api/archives/'+linkedId)).status(),401);
  await target.locator('input[name=username]').fill('fixture');await target.locator('input[name=password]').fill(fixturePassword);await target.getByRole('button',{name:'登录',exact:true}).click();await shareButton(target,kind).waitFor();assert.equal(new URL(target.url()).search,new URL(base+path).search);if(kind==='observation')await target.waitForFunction(()=>document.activeElement?.id==='focused-content');await target.screenshot({path:out+'/share-login-'+kind+'.png',fullPage:true,animations:'disabled'});await receiver.close();
 }
 await page.goto(base+'/tasks?task='+randomUUID());await page.getByRole('alert').filter({hasText:'该任务不存在或当前不可见'}).waitFor();
 await page.goto(base+'/?archive='+shareObservation.archive_id+'&observation='+randomUUID());await page.locator('#focused-content [role=alert]').waitFor();await page.screenshot({path:out+'/share-unavailable.png',fullPage:true,animations:'disabled'});
 // A different member cannot read a deleted observation through a shared link.
 const limitedId=randomUUID(),limitedToken=randomUUID(),now=new Date().toISOString();f.sqlite.prepare("INSERT INTO members(id,username,name,role,password_hash,must_change_password,created_at) VALUES(?,?,?,'member','fixture',0,?)").run(limitedId,'share-reader','分享接收者',now);f.sqlite.prepare("INSERT INTO credentials(id,member_id,hash,kind,name,auth_epoch,created_at,expires_at) VALUES(?,?,?,'session','ui-fixture',1,?,'2099-01-01T00:00:00.000Z')").run(randomUUID(),limitedId,await digest(limitedToken),now);
 f.sqlite.prepare('UPDATE observations SET deleted=1 WHERE id=?').run(shareObservation.id);
 const limited=await browser.newContext({viewport:{width:390,height:844}});await limited.addCookies([{name:'cts_session',value:limitedToken,url:base}]);const restricted=await limited.newPage();await restricted.goto(base+sharePaths[2][1]);await restricted.locator('#focused-content [role=alert]').waitFor();assert.equal(await restricted.locator('#focused-content .observation-card').count(),0);await restricted.screenshot({path:out+'/share-deleted-observation.png',fullPage:true,animations:'disabled'});f.sqlite.prepare('UPDATE observations SET deleted=0 WHERE id=?').run(shareObservation.id);
 f.sqlite.prepare('UPDATE archives SET deleted=1 WHERE id=?').run(linkedId);await restricted.goto(base+sharePaths[0][1]);await restricted.locator('.detail-panel [role=alert]').waitFor();await restricted.screenshot({path:out+'/share-deleted-archive.png',fullPage:true,animations:'disabled'});f.sqlite.prepare('UPDATE archives SET deleted=0 WHERE id=?').run(linkedId);await verifyMemberBackfill(restricted,base); await limited.close();
 // The task action area keeps share/assignment stacked next to an equally sized claim button.
 const waitingTask=f.sqlite.prepare("SELECT id FROM work_tasks WHERE status='open' AND owner_id IS NULL LIMIT 1").get();assert.ok(waitingTask);
 for(const width of [1440,390])for(const view of ['book','hall']){
  await page.setViewportSize({width,height:1080});await page.goto(base+'/tasks?task='+waitingTask.id);await page.getByRole('button',{name:'领取任务',exact:true}).waitFor();
  if(view==='hall'){await page.getByRole('button',{name:'看板大厅',exact:true}).click();await page.locator('.task-board-column[aria-label="待接取"] .task-board-card-main').first().click();}
  const scene=page.locator('.task-scene'),actions=scene.locator('.task-scene-actions'),claim=actions.getByRole('button',{name:'领取任务',exact:true});await claim.scrollIntoViewIfNeeded();
  assert.equal(await scene.locator('.task-scene-top .share-link').count(),0);
  const geometry=await actions.evaluate(el=>{const stack=el.querySelector('.task-action-stack').getBoundingClientRect(),claim=el.querySelector(':scope > .primary').getBoundingClientRect(),buttons=el.querySelectorAll('.task-action-stack > button');return {stack:{x:stack.x,y:stack.y,width:stack.width,height:stack.height},claim:{x:claim.x,y:claim.y,width:claim.width,height:claim.height},ordered:buttons[0].getBoundingClientRect().bottom<=buttons[1].getBoundingClientRect().top};});
  assert.ok(geometry.ordered);assert.ok(Math.abs(geometry.stack.width-geometry.claim.width)<1);assert.ok(Math.abs(geometry.stack.height-geometry.claim.height)<1);assert.ok(Math.abs(geometry.stack.y-geometry.claim.y)<1);assert.ok(geometry.stack.x<geometry.claim.x);
  await actions.screenshot({path:out+'/task-actions-'+view+'-'+width+'.png',animations:'disabled'});await page.screenshot({path:out+'/task-actions-page-'+view+'-'+width+'.png',fullPage:true,animations:'disabled'});
  await actions.getByRole('button',{name:'指派负责人',exact:true}).click();await page.getByRole('dialog',{name:'指派负责人',exact:true}).waitFor();await page.keyboard.press('Escape');
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.__sharedUrl=value;}}}));await actions.getByRole('button',{name:'分享任务',exact:true}).click();assert.equal(new URL(await page.evaluate(()=>window.__sharedUrl)).searchParams.get('task'),new URL(page.url()).searchParams.get('task'));
 }
 await page.goto(base+'/tasks?task='+waitingTask.id);await page.getByRole('button',{name:'领取任务',exact:true}).click();await page.getByRole('button',{name:'提交交付',exact:true}).waitFor();assert.equal(f.sqlite.prepare('SELECT owner_id FROM work_tasks WHERE id=?').get(waitingTask.id).owner_id,f.actor.id);
 for(const width of [1440,390]){
  await page.setViewportSize({width,height:1080});await page.goto(base+'/tasks?task='+waitingTask.id);const actions=page.locator('.task-scene-actions');await actions.getByRole('button',{name:'提交交付',exact:true}).waitFor();await actions.scrollIntoViewIfNeeded();assert.equal(await actions.locator('.task-action-stack').count(),0);
  const rects=await actions.locator(':scope > button').evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return {text:el.textContent,x:r.x,y:r.y,width:r.width,height:r.height};}));assert.equal(rects.length,5);assert.ok(rects.every(r=>Math.abs(r.height-48)<1));if(width===1440)assert.ok(rects.every(r=>Math.abs(r.y-rects[0].y)<1));else{const main=rects.find(r=>r.text.includes('提交交付'));assert.ok(rects.filter(r=>r!==main).every(r=>r.y>main.y));}
  await actions.screenshot({path:out+'/task-active-actions-'+width+'.png',animations:'disabled'});await page.screenshot({path:out+'/task-active-page-'+width+'.png',fullPage:true,animations:'disabled'});await actions.getByRole('button',{name:'提交交付',exact:true}).click();await page.getByRole('dialog',{name:'提交交付',exact:true}).waitFor();await page.keyboard.press('Escape');
 }
 await page.setViewportSize({width:1440,height:1080});
 await page.goto(base+'/agent');await page.getByRole('heading',{name:/如果你被难住了/}).waitFor();
 const agentHeadings=await page.locator('.agent-copy h1,.agent-copy h2').allTextContents();assert.ok(!agentHeadings.includes('Agent 接入流程'));assert.ok(!agentHeadings.includes('把大象装进冰箱需要几步？'));assert.equal(await page.locator('.agent-connect-steps li').count(),3);
 assert.equal(await page.locator('.topbar-tools .agent-nav').evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)');
 const credentialCount=f.sqlite.prepare('SELECT count(*) n FROM credentials').get().n;
 await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{window.__agentCopied=true;}}}));
 await page.getByRole('button',{name:'复制提示词给 Agent',exact:true}).click();await page.getByRole('status').filter({hasText:'接入信息已复制'}).waitFor();assert.equal(f.sqlite.prepare('SELECT count(*) n FROM credentials').get().n,credentialCount+1);await page.getByRole('button',{name:'复制提示词给 Agent',exact:true}).click();assert.equal(f.sqlite.prepare('SELECT count(*) n FROM credentials').get().n,credentialCount+1);
 const agentLayout=await page.locator('.agent-invitation h1,.agent-art').evaluateAll(els=>els.map(el=>({x:el.getBoundingClientRect().x,width:el.getBoundingClientRect().width})));await page.screenshot({path:out+'/agent-entry-desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:out+'/agent-entry-mobile.png',fullPage:true});await page.locator('.agent-onboarding summary').click();await page.locator('.agent-onboarding').scrollIntoViewIfNeeded();await page.screenshot({path:out+'/agent-guide-mobile.png',fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.getByRole('button',{name:'打开工具导航',exact:true}).click();await page.locator('.mobile-menu .agent-nav').waitFor();await page.screenshot({path:out+'/agent-menu-mobile.png'});
 await page.setViewportSize({width:1440,height:1080});await page.goto('http://127.0.0.1:5196/');await page.locator('.topbar-tools .agent-nav').click();await page.getByRole('heading',{name:/如果你被难住了/}).waitFor();assert.equal(await page.getByRole('heading',{name:'Agent 接入',exact:true}).count(),0);assert.equal(await page.locator('.agent-page').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(246, 246, 246)');assert.deepEqual(await page.locator('.agent-invitation h1,.agent-art').evaluateAll(els=>els.map(el=>({x:el.getBoundingClientRect().x,width:el.getBoundingClientRect().width}))),agentLayout);await page.screenshot({path:out+'/agent-entry-shared-preview.png',fullPage:true});
 await page.goto('http://127.0.0.1:5196/?work-overview');await page.getByRole('heading',{name:/人事工作总览/}).waitFor();await page.getByRole('button',{name:'林晓',exact:true}).waitFor();await page.setViewportSize({width:1440,height:1080});await page.screenshot({path:out+'/shared-preview.png',fullPage:true});
 await page.getByRole('link',{name:'资源工具',exact:true}).click();await page.getByRole('heading',{name:'资源工具',exact:true}).waitFor();await page.screenshot({path:out+'/resource-tool-shared-preview.png',fullPage:true});await page.getByRole('button',{name:'＋ 新建资源',exact:true}).click();await page.getByLabel('资源名称',{exact:true}).fill('原型通用资源');await page.getByLabel('用途',{exact:true}).fill('音乐制作');await page.getByRole('button',{name:'保存',exact:true}).click();await page.getByRole('dialog').waitFor({state:'detached'});await page.getByRole('button',{name:/原型通用资源/}).waitFor();
 await verifyObservationContainers({page,f,base,archiveId:demo.people[0].id});
 await verifyDisplayModes({browser,page,context,base,taskId:waitingTask.id,archiveId:linkedId,password:fixturePassword,sqlite:f.sqlite});
 await verifyScrollHints({page,f,base});
 await verifyTaskCreation({page,base,f,name:linkedName,archiveId:linkedId});
 await verifyTaskCards({page,base,f,out});
 // The invitation test freezes the page clock at QR expiry. Task deadlines need the real server date.
 await verifyFeishuInvitation({page,f,base});
 assert.deepEqual(errors,[]);writeFileSync(out+'/result.json',JSON.stringify({passed:true,desktop:'1440x1080',mobile:'390x844',realHttp:true,sharedPrototype:true,checks:['bright shared Agent entry and ordered guide, desktop/mobile, real copy reuses credential','single four-chart dashboard without filter toolbar; member comparisons directly below trend','weekly PDF and versioned JSON export on desktop/mobile with escaped data and complete charts','copied link opens the same dashboard; weekly export includes all members','forecast axis integrates slider, tick selection, keyboard and list endpoint on desktop/mobile','focused inspector without repeated stage strip or default forms','inline placement editor without modal, desktop/mobile search/save/cancel','drawer observation save with lost response recovery','observation-based recommendations, no duplicate need editor','adoption with owner/evidence survives lost response, mobile full form','review white resource register and resolve','current-round follow-up attempt stays open with next contact','independent specific work creation','independent resource tool: free purposes, create/edit/reload/delete with history preserved','responsive longest-row fit including 1600-day history','pre-membership rows only','manual gaps','phase placement edit/readback','task create archive association and owner assignment','person/org isolation','mobile save','shared prototype'],errors},null,2));console.log('work-overview: desktop/mobile, real HTTP saves and shared prototype passed');
}catch(error){await page.screenshot({path:out+'/failure.png',fullPage:true});console.error((await page.locator('body').innerText()).slice(-2200));throw error;}finally{await browser.close();await preview.close();await new Promise(r=>server.close(r));await Promise.all(pending);k.close();f.close();}
