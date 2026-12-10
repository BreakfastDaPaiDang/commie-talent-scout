import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {createServer} from 'vite';
import {pdfAssets} from './lib/pdf-assets.mjs';
import {chromium} from 'playwright-core';
import {initialEntities,initialMembers,isClosed} from '../prototypes/frontend/src/model.js';

// A separate, headless test process. No user browser/profile, login or live writes.
// Compare against the immutable approved source, not against today's shared code.
const revision='531ab51',baseline=resolve('tmp/design-baseline'),out=resolve('tmp/verification/design-parity');
mkdirSync(out,{recursive:true});
const files=execFileSync('git',['ls-tree','-r','--name-only',revision,'prototypes/frontend/src','prototypes/frontend/index.html'],{encoding:'utf8'}).trim().split('\n');
for(const file of files){const target=resolve(baseline,file.replace('prototypes/frontend/',''));mkdirSync(dirname(target),{recursive:true});writeFileSync(target,execFileSync('git',['show',`${revision}:${file}`]));}
// Issue #16 authorizes shared font, composer, modal-footer and maintenance-entry changes.
// The following card redesign authorizes list title, excerpt, member and footer changes.
// Keep the immutable source for unchanged geometry comparisons; full expanded-state
// acceptance is in verify-ui-simplicity.mjs. Do not equate this projection with UX parity.
const server=await createServer({configFile:false,root:baseline,publicDir:resolve('public'),resolve:{dedupe:['react','react-dom']},server:{host:'127.0.0.1',port:5192,strictPort:true}});
const sharedServer=await createServer({configFile:false,plugins:[pdfAssets()],root:resolve('prototypes/frontend'),publicDir:resolve('public'),resolve:{dedupe:['react','react-dom']},server:{host:'127.0.0.1',port:5193,strictPort:true,fs:{allow:[resolve('.')]}}});
const uuid=value=>{const h=createHash('sha256').update(value).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;},date=value=>`2026-${value.replace(' ','T')}:00+08:00`;
const members=initialMembers.map(m=>({...m,id:uuid(m.id),version:1,qq:null,avatar_id:null,must_change_password:false}));
const archives=initialEntities.map(e=>({id:uuid(e.id),type:e.type,name:e.name,status:e.state,closed:isClosed(e.state),version:1,contacts:e.contacts.map(c=>({...c,note:''})),links:[],members:(e.owners[e.state]??[]).map(id=>members.find(m=>m.id===uuid(id))),bindings:Object.fromEntries(Object.entries(e.owners).map(([state,ids])=>[state,ids.map(id=>members.find(m=>m.id===uuid(id)))])),tags:[],avatar_id:null,observation_count:e.records.filter(r=>!r.deleted).length,latest_observation:e.records.find(r=>!r.deleted)?.body,updated_at:date(e.updated)}));
const observations=initialEntities.flatMap(e=>e.records.map(r=>({id:uuid(r.id),archive_id:uuid(e.id),author_id:uuid(r.author),author_name:initialMembers.find(m=>m.id===r.author)?.name,author_avatar_url:'/avatars/fixture',body:r.body,created_at:date(r.time),updated_at:date(r.time),version:1,content_version:1,occurred_at:null,deleted:r.deleted,deleted_at:null,deleted_by:null,deleted_by_name:null,editable:!r.deleted,deletable:!r.deleted,restorable:r.deleted,attachments:[]})));
const readingEvents=observations.filter(o=>!o.deleted&&o.author_id!==members[0].id).slice(0,3).map((o,i)=>({id:uuid('unread'+o.id),seq:100-i,archive_id:o.archive_id,archive_name:archives.find(a=>a.id===o.archive_id).name,type:archives.find(a=>a.id===o.archive_id).type,closed:false,actor_id:o.author_id,actor_name:o.author_name,kind:'observation.created',created_at:o.created_at,observation_id:o.id}));
const apiRequests=[],errors=[],drafts=new Map(),confirmed=new Set();
async function fixture(route){const request=route.request(),url=new URL(request.url()),p=url.pathname.slice(4);apiRequests.push({path:p,method:request.method()});let body;
 if(p.startsWith('/material-capacity/'))body={count:0};
 else if(p==='/auth/me')body={member:members[0]};
 else if(p==='/members')body={members,next_cursor:null};
 else if(p==='/reading')body={total:readingEvents.filter(e=>!confirmed.has(e.id)).length};
 else if(p==='/notifications/summary')body={total:readingEvents.filter(e=>!confirmed.has(e.id)).length,messages:0,reading:readingEvents.filter(e=>!confirmed.has(e.id)).length};
 else if(p==='/messages')body={messages:[]};
 else if(p==='/notifications')body={notifications:url.searchParams.get('source')==='task'?[]:readingEvents.filter(e=>!confirmed.has(e.id)&&e.archive_id!==url.searchParams.get('exclude_archive_id')).slice(0,Number(url.searchParams.get('limit')??100)).map(data=>({id:'archive:'+data.id,source:'archive',created_at:data.created_at,read:false,data})),snapshot:'fixture',next_cursor:null};
 else if(p==='/reading/events')body={events:readingEvents.filter(e=>!confirmed.has(e.id)&&e.archive_id!==url.searchParams.get('exclude_archive_id')).slice(0,Number(url.searchParams.get('limit')??100)),snapshot:100,next_cursor:null};
 else if(p.startsWith('/events/')){const event=readingEvents.find(e=>e.id===p.split('/')[2]),reading={event_id:event.id,ticket:event.id};body={event:{...event,reading,observation:{...observations.find(o=>o.id===event.observation_id),reading}}};}
 else if((p==='/reading/archive'||p==='/notifications/confirm'&&request.postDataJSON().mode==='archive')){const archive=archives.find(a=>uuid('archive-open'+a.id)===request.postDataJSON().ticket);readingEvents.filter(e=>e.archive_id===archive.id).forEach(e=>confirmed.add(e.id));body={member_id:members[0].id,archive_id:archive.id,through_seq:100,confirmed:true,unread_event_ids:[]};}
 else if((p==='/reading/confirm'||p==='/notifications/confirm'&&request.postDataJSON().mode==='event')){const tickets=request.postDataJSON().tickets;tickets.forEach(ticket=>confirmed.add(ticket));body={confirmed:tickets.map(ticket=>({ticket,event_id:ticket})),unconfirmed:[]};}
 else if(p==='/drafts')body={drafts:[]};
 else if(p==='/drafts/save'){const data=request.postDataJSON();drafts.set(data.archive_id,{...data,version:(drafts.get(data.archive_id)?.version??0)+1,publish_request_id:uuid('publish')});body={version:drafts.get(data.archive_id).version,publish_request_id:uuid('publish')};}
 else if(p.startsWith('/drafts/'))body={draft:drafts.get(p.split('/')[2])??null,published:null};
 else if(p.startsWith('/personnel-recognition/'))body={count:0,eligible:false,can_recognize:false,quota:{remaining:0},round:null,round_number:1,mine:null,votes:[],task_id:null};
 else if(p==='/work-tasks')body={tasks:[],next_offset:null};
 else if(p==='/archives'){const type=url.searchParams.get('type'),query=url.searchParams.get('query');body={archives:archives.filter(a=>a.type===type&&(!query||a.name.includes(query))),next_cursor:null};}
 else if(/^\/archives\/[^/]+\/timeline$/.test(p)){const id=p.split('/')[2];body={events:observations.filter(r=>r.archive_id===id&&!r.deleted).map((r,i)=>({id:uuid('event'+r.id),archive_id:id,actor_id:r.author_id,actor_name:r.author_name,kind:'observation.created',created_at:r.created_at,seq:100-i,source:'web',observation_id:r.id,observation:r})),next_cursor:null};}
 else if(/^\/archives\/[^/]+$/.test(p)){const archive=archives.find(a=>a.id===p.split('/')[2]);body={archive,archive_reading:{archive_id:archive.id,through_seq:100,ticket:uuid('archive-open'+archive.id)}};}
 else if(p==='/observations')body={observations:observations.filter(r=>r.archive_id===url.searchParams.get('archive_id')&&r.deleted===(url.searchParams.get('deleted')==='true')),next_cursor:null};
 else if(/^\/observations\/[^/]+\/versions$/.test(p)){const record=observations.find(r=>r.id===p.split('/')[2]);body={versions:[{...record,editor_name:record.author_name}],next_cursor:null};}
 else if(p==='/tags')body={tags:[],next_cursor:null};
 else {errors.push('Unhandled fixture '+p);return route.fulfill({status:500,json:{error:{message:'Unhandled fixture'}}});}
 return route.fulfill({json:body});
}
// The live desktop shell intentionally expands the detail canvas beyond the
// immutable 1040px historical reference. The reading column remains bounded
// by .record-body, so the old shell geometry is not a valid parity assertion.
const properties={'.topbar':['height','paddingLeft','paddingRight'],'.archive-head':['display','gridTemplateColumns','paddingTop','paddingBottom'],'.archive-head h1':['fontSize','fontWeight'],'.search-field':['height'],'.scope-filter-row':['display'],'.detail-top':['height','paddingLeft','paddingRight'],'.detail-scroll':['overflowY'],'.entity-heading h1':['fontSize','fontWeight','lineHeight'],'.entity-heading .state-badge':['fontSize','paddingTop','paddingRight'],'.assignment-row':['paddingTop','gap'],'.assigned-members .member-chip':['paddingTop','paddingLeft','backgroundColor'],'.contact-pill':['fontSize','minHeight'],'.timeline-tabs':['gap','minHeight','marginBottom'],'.composer textarea':['fontSize','minHeight','backgroundImage'],'.timeline':['paddingLeft','marginLeft','borderLeftStyle'],'.record-byline>.avatar':['position','left','top','width'],'.record-body':['fontSize','lineHeight','fontWeight'],'.record-body p':['lineHeight','marginTop','marginBottom'],'.primary-nav>button':['fontSize']};
async function snapshot(page){return page.evaluate(properties=>{const result={};for(const [selector,keys]of Object.entries(properties)){const e=document.querySelector(selector);if(!e){result[selector]=null;continue;}const s=getComputedStyle(e);result[selector]=Object.fromEntries(keys.map(key=>[key,s[key].replaceAll(location.origin,'ORIGIN')]));}return result;},properties);}
let browser;
try{await server.listen();await sharedServer.listen();browser=await chromium.launch({channel:process.env.CTS_TEST_BROWSER??'msedge',headless:true});const context=await browser.newContext({viewport:{width:1920,height:1080},timezoneId:'Asia/Shanghai'}),reference=await context.newPage(),live=await context.newPage(),shared=await context.newPage();shared.on('pageerror',e=>errors.push('shared prototype '+e.message));await live.route('**/api/**',fixture);await live.route('**/avatars/**',r=>r.fulfill({status:404,body:''}));reference.on('pageerror',e=>errors.push('baseline '+e.message));live.on('pageerror',e=>errors.push('live '+e.message));
 await reference.goto('http://127.0.0.1:5192');await shared.goto('http://127.0.0.1:5193');await shared.locator('.record-body').first().waitFor();await shared.evaluate(()=>document.fonts.ready);await live.goto((process.env.CTS_UI_BASE??'http://127.0.0.1:8790')+'/?archive='+uuid('p1'));await reference.locator('.record-body').first().waitFor();await live.locator('.record-body').first().waitFor();await reference.evaluate(()=>document.fonts.ready);await live.evaluate(()=>document.fonts.ready);
 const reports=[];
 for(const width of [1920,1440,1024,390]){await reference.setViewportSize({width,height:width<600?844:1080});await live.setViewportSize({width,height:width<600?844:1080});await shared.setViewportSize({width,height:width<600?844:1080});const currentPrototype=await snapshot(shared),expected=await snapshot(reference),actual=await snapshot(live),differences=[];/* #139: shared rounded composer replaces the white SVG frame in both modes. */assert.equal(actual['.composer textarea'].backgroundImage,'none');assert.equal(currentPrototype['.composer textarea'].backgroundImage,'none');expected['.composer textarea'].backgroundImage='none';/* #141: user-approved larger detail body, same in both themes and shared preview. */assert.equal(actual['.record-body'].fontSize,width<600?'20px':'23px');assert.equal(currentPrototype['.record-body'].fontSize,actual['.record-body'].fontSize);expected['.record-body'].fontSize=actual['.record-body'].fontSize;expected['.record-body'].lineHeight=actual['.record-body'].lineHeight;expected['.record-body p'].lineHeight=actual['.record-body p'].lineHeight;if(width<600){/* #30: fourth, right-aligned materials tab uses reviewed 12px mobile spacing. */assert.equal(actual['.timeline-tabs'].gap,'12px');assert.equal(currentPrototype['.timeline-tabs'].gap,'12px');expected['.timeline-tabs'].gap='12px';}for(const selector of Object.keys(properties)){for(const key of properties[selector])if(expected[selector]?.[key]!==actual[selector]?.[key])differences.push({selector,property:key,expected:expected[selector]?.[key],actual:actual[selector]?.[key]});}const overflow=await live.evaluate(()=>document.documentElement.scrollWidth>innerWidth);await reference.screenshot({path:resolve(out,`approved-${width}.png`)});await live.screenshot({path:resolve(out,`live-${width}.png`)});const prototypeDifferences=[];for(const selector of Object.keys(properties))for(const key of properties[selector])if(expected[selector]?.[key]!==currentPrototype[selector]?.[key])prototypeDifferences.push({selector,property:key,expected:expected[selector]?.[key],actual:currentPrototype[selector]?.[key]});reports.push({width,differences,prototypeDifferences,overflow});}
 await shared.setViewportSize({width:320,height:844});
 await shared.goto('http://127.0.0.1:5193/?personnel-recognition');
 const related=shared.getByRole('region',{name:'关联任务',exact:true});
 await related.getByText('关联任务 0',{exact:true}).waitFor();
 await related.getByRole('button',{name:'新建任务',exact:true}).click();
 await shared.getByText('示例发布：正式站打开关联档案的任务表单',{exact:true}).waitFor();
 assert.equal(await related.getByRole('button',{name:'查看已关闭任务'}).count(),0);
 const recognition=shared.locator('.personnel-recognition');
 await recognition.getByText('1/3 人',{exact:true}).waitFor();
 await recognition.getByRole('list',{name:'认可成员',exact:true}).getByText('沈舟',{exact:true}).waitFor();
 await recognition.getByRole('button',{name:'查看认可依据',exact:true}).click();
 await shared.getByRole('tab',{name:'已删除',exact:true}).click();
 await recognition.getByRole('link',{name:'查看依据 · 版本 1',exact:true}).click();
 await shared.locator('.entry-target').waitFor();
 assert.equal(await shared.getByRole('tab',{name:'全部动态',exact:true}).getAttribute('aria-selected'),'true');
 await shared.getByRole('button',{name:'开始撰写观察',exact:true}).click();
 const option=shared.getByRole('checkbox',{name:'同时认可此人',exact:true});
 assert.equal(await option.isChecked(),false);
 await shared.getByRole('textbox',{name:'新的观察记录',exact:true}).fill('虚构原型观察');
 await option.check();
 await shared.getByRole('button',{name:'收起',exact:true}).click();
 await shared.getByRole('button',{name:'开始撰写观察',exact:true}).click();
 assert.equal(await shared.getByRole('textbox',{name:'新的观察记录',exact:true}).inputValue(),'虚构原型观察');
 assert.equal(await option.isChecked(),false);
 await option.check();
 await shared.screenshot({path:resolve(out,'personnel-recognition-prototype-320.png'),fullPage:true});
 assert.ok(await shared.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await shared.getByRole('button',{name:'发布记录',exact:false}).click();
 await recognition.getByText('2/3 人',{exact:true}).waitFor();
 await shared.goto('http://127.0.0.1:5193/?personnel-recognition=empty');
 await recognition.getByText('0/3 人',{exact:true}).waitFor();
 await recognition.getByRole('button',{name:'进行认可',exact:true}).click();
 const firstVote = shared.getByRole('dialog',{name:'认可此人',exact:true});
 await firstVote.getByLabel('观察依据').selectOption({index:1});
 await firstVote.getByRole('button',{name:'确认认可',exact:true}).click();
 await recognition.getByText('1/3 人',{exact:true}).waitFor();
 await shared.goto('http://127.0.0.1:5193/?member-removal-review=1');
 const removal = shared.getByRole('region',{name:'清退提案',exact:true});
 await removal.getByText('0/3 人',{exact:true}).waitFor();
 await removal.getByRole('button',{name:'提议清退',exact:true}).click();
 const proposal = shared.getByRole('dialog',{name:'提议清退复核'});
 await proposal.getByLabel('观察依据').selectOption({index:1});
 await proposal.getByLabel('提议理由').fill('虚构原型提议');
 await proposal.getByRole('button',{name:'提交提议'}).click();
 await removal.getByText('1/3 人',{exact:true}).waitFor();
 assert.ok(await shared.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 writeFileSync(resolve(out,'report.json'),JSON.stringify({revision,reports,errors,apiRequests},null,2));console.log(JSON.stringify({reports,errors},null,2));assert.deepEqual(errors,[]);assert.ok(reports.every(r=>!r.overflow&&r.differences.length===0&&r.prototypeDifferences.length===0),'live workspace matches approved geometry/type at every breakpoint');
 await live.setViewportSize({width:1440,height:1080});await live.getByRole('button',{name:'展开阅读视图',exact:true}).click();assert.equal(await live.locator('.main-panel').isVisible(),false);await live.getByRole('button',{name:'收起阅读视图',exact:true}).click();assert.equal(await live.locator('.main-panel').isVisible(),true);
 await live.getByRole('tab',{name:'全部动态',exact:true}).focus();await live.keyboard.press('ArrowRight');assert.equal(await live.getByRole('tab',{name:'观察记录',exact:true}).getAttribute('aria-selected'),'true');await live.keyboard.press('Home');
 await live.keyboard.press('/');assert.equal(await live.getByRole('textbox',{name:'搜索档案',exact:true}).evaluate(e=>e===document.activeElement),true);
 await live.getByRole('button',{name:'新建',exact:true}).click();await live.getByRole('dialog').waitFor();assert.equal(await live.getByRole('dialog').getByRole('textbox',{name:'昵称',exact:true}).evaluate(e=>e===document.activeElement),true);await live.keyboard.press('Escape');assert.equal(await live.getByRole('button',{name:'新建',exact:true}).evaluate(e=>e===document.activeElement),true);
 await shared.setViewportSize({width:1440,height:1080});await shared.getByRole('button',{name:'编辑资料',exact:true}).click();await shared.getByRole('dialog').getByRole('textbox',{name:'昵称',exact:true}).fill('共用资料字段验收');await shared.getByRole('dialog').getByRole('button',{name:'＋ 添加资料链接',exact:true}).click();await shared.getByRole('textbox',{name:'资料链接1网址',exact:true}).fill('https://example.invalid/shared');await shared.getByRole('button',{name:'保存修改',exact:true}).click();await shared.getByRole('dialog').waitFor({state:'detached'});assert.equal(await shared.locator('.entity-heading h1').textContent(),'共用资料字段验收');await shared.getByRole('button',{name:'编辑资料',exact:true}).click();assert.equal(await shared.getByRole('textbox',{name:'资料链接1网址',exact:true}).inputValue(),'https://example.invalid/shared');await shared.keyboard.press('Escape');await shared.locator('button.state-badge').click();await shared.getByRole('radio',{name:'个人接触',exact:true}).check();await shared.getByRole('button',{name:'保存状态',exact:true}).click();await shared.getByRole('dialog').waitFor({state:'detached'});assert.ok((await shared.locator('.entity-heading .state-badge').textContent()).includes('个人接触'));
 confirmed.clear();await live.getByRole('button',{name:/^未读更新/}).click();await live.getByRole('heading',{name:'消息',exact:true}).waitFor();
 for(let step=0;step<readingEvents.length&&confirmed.size<readingEvents.length;step++){
  await live.locator('.inbox-list .update-row:not(.read)').first().click();
  await live.waitForFunction(()=>document.querySelector('.update-row.selected.read'));
 }
 assert.equal(confirmed.size,readingEvents.length);assert.equal(await live.locator('.inbox-list .update-row:not(.read)').count(),0);assert.deepEqual(errors,[]);
 console.log('PASS: 4 viewport comparisons; expanded reading, tabs, search shortcut, modal focus and unread queue confirmation');
}finally{if(browser)await browser.close();await server.close();await sharedServer.close();}
