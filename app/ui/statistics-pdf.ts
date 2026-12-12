import html2canvas from 'html2canvas';
import {jsPDF} from 'jspdf';
import {shanghaiDate} from '../shared/statistics';

const paperWidth = 1000;

// Freeze the rendered charts, form values and filtered rows before preparing the paper layout.
export async function downloadStatisticsPdf(page: HTMLElement) {
  if(page.querySelector('[role="status"]')) throw new Error('统计仍在加载，请稍后导出');
  const snapshot = page.cloneNode(true) as HTMLElement;
  const selects=page.querySelectorAll('select');
  snapshot.querySelectorAll('select').forEach((select,index)=>{
    // Set option attributes as well: the canvas renderer clones this document again.
    Array.from(select.options).forEach((option,i)=>{ option.defaultSelected=i===selects[index].selectedIndex; });
  });
  // Canvas renderers can expose the contents of closed native disclosure elements.
  // Materialize the exact disclosure state before measuring the paper pages.
  for (const detail of Array.from(snapshot.querySelectorAll('details')).reverse()) {
    const section=document.createElement('section');
    section.className=detail.className;
    if(detail.open) { while(detail.firstChild) section.appendChild(detail.firstChild); }
    else if(detail.firstElementChild) section.appendChild(detail.firstElementChild);
    detail.replaceWith(section);
  }
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-12000px;top:0;width:${paperWidth}px;height:800px;border:0;pointer-events:none`;
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument!;
    doc.documentElement.lang = 'zh-CN';
    doc.documentElement.dataset.theme = 'light';
    const styles = Array.from(document.querySelectorAll('style,link[rel=stylesheet]'), sheet => {
      const copy = sheet.cloneNode(true) as HTMLStyleElement | HTMLLinkElement;
      const ready = copy.tagName === 'LINK' ? new Promise<void>((resolve,reject) => {
        copy.onload = () => resolve();
        copy.onerror = () => reject(new Error('未能读取统计页样式，请重试'));
      }) : Promise.resolve();
      doc.head.appendChild(copy);
      return ready;
    });
    snapshot.classList.add('statistics-paper');
    doc.body.appendChild(snapshot);
    await Promise.all(styles);
    snapshot.getBoundingClientRect();
    await doc.fonts.ready;
    await Promise.all(Array.from(snapshot.querySelectorAll('img'), img => img.decode().catch(()=>{})));
    const pdf = new jsPDF({unit:'mm',format:'a4',compress:true});
    const width = 194;
    const pageHeight = Math.floor(paperWidth * 279 / width);
    const top = snapshot.getBoundingClientRect().top;
    const height = Math.ceil(snapshot.getBoundingClientRect().height);
    const blocks = Array.from(snapshot.querySelectorAll('tr,.wo-row,.vote-balance,.group-row,h2,.statistics-chart,.wo-charts>.wo-panel,.wo-forecast-chart,.wo-ring,.vote-notes li'), el => {
      const rect = el.getBoundingClientRect();
      return {start:Math.floor(rect.top-top),end:Math.ceil(rect.bottom-top)};
    });
    for (let offset=0;offset<height;) {
      let end = height-offset <= pageHeight*1.05 ? height : offset+pageHeight;
      if(end < height) for(const block of blocks){
        if(block.start>offset && block.start<end && block.end>end) end=block.start;
      }
      const canvas = await html2canvas(snapshot,{windowWidth:paperWidth,windowHeight:800,
        width:paperWidth,height:end-offset,y:offset,scale:1.6,logging:false,backgroundColor:'#faf8f3'});
      if(offset) pdf.addPage();
      const imageWidth = Math.min(width,279*paperWidth/(end-offset));
      pdf.addImage(canvas.toDataURL('image/png'),'PNG',8,9,imageWidth,(end-offset)*imageWidth/paperWidth,undefined,'FAST');
      canvas.width=canvas.height=0;
      offset=end;
    }
    pdf.save(`人事工作总览-${shanghaiDate()}.pdf`);
  } finally {
    frame.remove();
  }
}
