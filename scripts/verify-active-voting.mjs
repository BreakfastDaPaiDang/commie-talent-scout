import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,existsSync,mkdirSync} from 'node:fs';
import {resolve,sep,extname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright-core';
import {connectedFixture} from '../knowledge/tests/connected-fixture.mjs';
import worker from '../app/server/index.ts';
import {digest} from '../app/server/types.ts';
import {formalActor} from '../tests/personnel-fixture.mjs';

const f=await connectedFixture(), root=resolve('dist'), output='tmp/verification/active-voting';
mkdirSync(output,{recursive:true});
const admin=formalActor(f.p,{role:'admin',name:'核账管理员',qualified:false}), session=randomUUID();
const current=new Date().toISOString();
f.p.sqlite.prepare("INSERT INTO credentials(id,member_id,hash,kind,name,auth_epoch,created_at,expires_at) VALUES(?,?,?,'session','验收',1,?,'2099-01-01T00:00:00Z')").run(randomUUID(),admin.id,await digest(session),current);
// Put the manager's three independent, completed tasks in the previous Beijing month.
const previous=new Date(Date.parse(current)+8*3600000);
previous.setUTCDate(0);
const prior=previous.toISOString().slice(0,10)+'T00:00:00.000Z';
f.p.sqlite.prepare("UPDATE work_tasks SET owner_id=?,created_by=?,created_at=?,updated_at=?,completed_at=? WHERE owner_id=?").run(admin.id,admin.id,prior,prior,prior,f.p.actor.id);
const mime={'.js':'text/javascript','.html':'text/html','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
f.p.env.ASSETS={fetch(req){
  const path=resolve(root,'.'+decodeURIComponent(new URL(req.url).pathname));
  if(path!==root&&!path.startsWith(root+sep))return new Response(null,{status:403});
  const file=existsSync(path)&&extname(path)?path:resolve(root,'index.html');
  return new Response(readFileSync(file),{headers:{'Content-Type':mime[extname(file)]??'application/octet-stream'}});
}};
const server=createServer(async(req,res)=>{
  try{const chunks=[];for await(const c of req)chunks.push(c);
    const r=await worker.fetch(new Request(base+req.url,{method:req.method,headers:req.headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})}),f.p.env,f.ctx);
    res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
  }catch{res.writeHead(500);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({channel:process.env.CTS_TEST_BROWSER??'msedge',headless:true});
async function open(cookie,width){
  const context=await browser.newContext({viewport:{width,height:900}});
  await context.addCookies([{name:'cts_session',value:cookie,url:base}]);
  return context.newPage();
}
try{
  const member=await open(f.session,1440);
  // The production CSP also applies while the client builds its PDF.
  const headers=readFileSync('public/_headers','utf8');
  const policy=headers.match(/Content-Security-Policy: (.+)/)[1].trim();
  await member.route('**/statistics', async route=>{
    const response=await route.fetch();
    await route.fulfill({response,headers:{...response.headers(),'content-security-policy':policy}});
  });
  await member.goto(base+'/tasks');
  await member.getByRole('link',{name:'贡献得分与投票权'}).click();
  await member.getByText('再得 3 分即可取得三项投票权。',{exact:false}).waitFor();
  const create=(path,body)=>member.request.post(base+'/api/'+path,{headers:{Origin:base},data:{...body,request_id:randomUUID()}});
  assert.equal((await member.request.get(base+'/api/admin/voting')).status(),403);
  for(const name of ['甲','乙','丙']){
    const a=await create('archives/create',{type:'person',name});assert.equal(a.status(),200);
    const o=await create('observations/create',{archive_id:(await a.json()).id,body:'已核对工作成果并补充来源。'});assert.equal(o.status(),200);
  }
  await member.getByRole('button',{name:'刷新统计'}).click();
  await member.getByText('已持权',{exact:true}).waitFor();
  await member.locator('.statistics-chart').waitFor();
  await member.locator('.vote-balance img').evaluate(img=>img.decode());
  await member.locator('.statistics-page').evaluate(el=>el.scrollTo(0,0));
  for(const width of [1440,1024,390,320]){
    await member.setViewportSize({width,height:width===1440?1080:844});
    await member.waitForFunction(()=>{
      const chart=document.querySelector('.statistics-chart');
      return chart && Math.abs(chart.viewBox.baseVal.width-Math.max(280,chart.clientWidth))<=1;
    });
    assert.ok(await member.locator('.statistics-page').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.ok(await member.locator('.vote-balance').evaluate(el=>{
      const image=el.querySelector('img').getBoundingClientRect();
      return image.width>60 && image.left>=el.querySelector('.vote-score').getBoundingClientRect().right;
    }));
    await member.screenshot({path:output+'/overview-'+(width===1440?'desktop':width)+'.png'});
  }
  await member.evaluate(()=>document.documentElement.dataset.theme='night');
  await member.screenshot({path:output+'/overview-night.png'});
  await member.evaluate(()=>document.documentElement.dataset.theme='light');
  await member.setViewportSize({width:1440,height:900});
  const evidence=member.locator('.voting-evidence');
  await evidence.locator('summary').click();assert.equal(await evidence.getByRole('link').count(),3);
  const href=await evidence.getByRole('link').first().getAttribute('href');
  assert.ok(href.includes('&observation='));
  await member.screenshot({path:output+'/member.png'});
  await member.locator('.wo-main').waitFor();
  const download=member.waitForEvent('download');
  await member.getByRole('button',{name:'导出当前页 PDF'}).click();
  await (await download).saveAs(output+'/overview.pdf');
  await evidence.getByRole('link').first().click();await member.waitForURL(u=>u.searchParams.has('observation'));
  const manager=await open(session,390);
  await manager.goto(base+'/admin/members');
  await manager.getByText('已绑定 · 宽限期 · 持权',{exact:true}).waitFor();
  await manager.getByRole('button',{name:'管理 核账管理员',exact:true}).click();
  const dialog=manager.getByRole('dialog');
  await dialog.getByText('宽限期 · 持权',{exact:true}).waitFor();
  await dialog.getByText('核对贡献依据').click();
  await dialog.locator('.voting-evidence select').selectOption(prior.slice(0,7));
  assert.equal(await dialog.locator('.voting-evidence a').count(),3);
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await manager.screenshot({path:output+'/manager-mobile.png'});
  console.log('Member: task entry, 0 → 3 points, immediate rights, source navigation, admin access denied. Manager: account binding, grace, prior-month evidence on mobile.');
}finally{await browser.close();await new Promise(r=>server.close(r));await f.close();}
