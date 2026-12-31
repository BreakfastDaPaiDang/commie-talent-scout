import assert from 'node:assert/strict';

export async function verifyQQHandoff(context,base,out){
 const page=await context.newPage();
 const requests=[];
 page.on('request',r=>{if(r.url().includes('/api/connections')||/:(40653|41653|6099)\b/.test(r.url()))requests.push(r.url());});
 await page.addInitScript(()=>{
  window.qqTestCopy='';
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{
   if(window.qqTestFail)throw Error('clipboard unavailable');
   window.qqTestCopy=s;
  }}});
 });
 try{
  for(const [width,mode] of [[1440,'light'],[390,'night'],[320,'light']]){
   await page.setViewportSize({width,height:950});
   await page.goto(base+'/agent');
   await page.evaluate(mode=>localStorage.setItem('cts-display-mode',mode),mode);
   await page.reload();
   const panel=page.locator('.qq-handoff');
   await panel.waitFor();
   assert.equal(await panel.getAttribute('open'),null);
   await panel.locator('summary').click();
   const copy=panel.getByRole('button',{name:'复制 QQ 接入提示词'});
   await copy.click();
   await panel.getByRole('status').waitFor();
   const prompt=await page.evaluate(()=>window.qqTestCopy);
   assert.ok(prompt.includes('qq_history.py')&&!/--allow-send|qq_send.py|Bearer |cts_/.test(prompt));
   await panel.getByLabel('允许发送文字').check();
   assert.equal(await panel.getByRole('status').count(),0);
   await copy.click();
   await panel.getByRole('status').waitFor();
   assert.match(await page.evaluate(()=>window.qqTestCopy),/--allow-send/);
   await panel.getByLabel('包含指定群聊').uncheck();
   await page.evaluate(()=>window.qqTestFail=true);
   await copy.click();
   const manual=panel.getByRole('textbox');
   await manual.waitFor();
   assert.match(await manual.inputValue(),/--no-group/);
   await panel.getByLabel('包含指定群聊').check();
   assert.equal(await panel.getByRole('textbox').count(),0);
   await panel.scrollIntoViewIfNeeded();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1||document.querySelector('.qq-handoff').scrollWidth>document.querySelector('.qq-handoff').clientWidth+1),false);
   await page.screenshot({path:out+'/qq-'+width+'.png'});
  }
  assert.deepEqual(requests,[]);
 }finally{await page.close();}
}
