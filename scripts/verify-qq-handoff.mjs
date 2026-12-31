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
   assert.equal(await panel.getByRole('heading',{name:/写观察.*复制 QQ 聊天记录/}).count(),1);
   assert.match(await panel.locator('p').innerText(),/观察草稿/);
   assert.equal(await panel.locator('summary,input,a[download],textarea').count(),0);
   assert.equal(await panel.getByRole('button').count(),1);
   assert.equal(await panel.getByRole('link',{name:/封号风险/}).count(),1);
   const copy=panel.getByRole('button',{name:'复制 QQ 接入提示词'});
   await panel.scrollIntoViewIfNeeded();
   await page.screenshot({path:out+'/qq-'+width+'.png'});
   await copy.click();
   await panel.getByRole('status').waitFor();
   const prompt=await page.evaluate(()=>window.qqTestCopy);
   assert.doesNotMatch(prompt,/NapCat-Framework-QCE-v/);
   assert.match(prompt,/qq_manager\.py[\s\S]+release\.json[\s\S]+--launch[\s\S]+--allow-send/);
   assert.match(prompt,/接好后我能帮你做什么[\s\S]+不执行示例/);
   assert.match(prompt,/自行核对[\s\S]+直接调用 qq_send_text[\s\S]+仅要求预览或起草时不得发送/);
   assert.doesNotMatch(prompt,/弹窗|tkinter|Bearer |cts_|--no-group/);
   await page.evaluate(()=>window.qqTestFail=true);
   await copy.click();
   const manual=panel.getByRole('textbox');
   await manual.waitFor();
   assert.equal(await manual.inputValue(),prompt);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1||document.querySelector('.qq-handoff').scrollWidth>document.querySelector('.qq-handoff').clientWidth+1),false);
   await page.evaluate(()=>window.qqTestFail=false);
   await copy.click();
   await panel.getByRole('status').waitFor();
   assert.equal(await manual.count(),0);
  }
  assert.deepEqual(requests,[]);
 }finally{await page.close();}
}
