const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const repo=path.resolve(__dirname,'../..');
const {chromium}=require(path.join(repo,'frontend/node_modules/@playwright/test'));
const root=process.argv[2];
if(!root) throw new Error('Usage: node scripts/studies/check_calculo1_render.cjs PREVIEW_DIR');
(async()=>{
 const browser=await chromium.launch({headless:true});const reports=[];
 for(let i=1;i<=6;i++){
  const n=String(i).padStart(2,'0');const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`file://${root}/topic-${n}.html`);await page.waitForFunction(()=>window.MathJax?.startup?.promise);await page.evaluate(()=>MathJax.startup.promise);
  const report=await page.evaluate(()=>({formulas:document.querySelectorAll('mjx-container').length,svg:document.querySelectorAll('mjx-container svg').length,errors:[...document.querySelectorAll('[data-mjx-error],mjx-merror')].map(e=>e.textContent),width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));
  report.topic=n;report.pageErrors=errors;
  await page.screenshot({path:`${root}/topic-${n}.png`});
  const prefix=['funcoes','classes','composicao','inversas','trigonometria','exponenciais'][i-1];await page.getByRole('heading',{name:`${prefix}-${[24,26,20,27,30,29][i-1]}`,exact:true}).evaluate(e=>e.scrollIntoView({block:'start',inline:'nearest'}));
  await page.screenshot({path:`${root}/question-${n}.png`});
  await page.setViewportSize({width:320,height:780});report.narrow=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));
  reports.push(report);console.log(JSON.stringify(report));await page.close();
 }
 const files=['nofluxo_estudos/lib/ui/reader.dart','nofluxo_estudos/test/calculo_content_render_test.dart','scripts/studies/check_calculo1_render.cjs',...Array.from({length:6},(_,i)=>`supabase/study-content/calculo1-unidade1-20261017/topic-0${i+1}.questions.json`)];
 const sha256=Object.fromEntries(files.map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(path.join(repo,file))).digest('hex')]));
 fs.writeFileSync(`${root}/verification.json`,JSON.stringify({sha256,engine:'production safeMarkdown/readerHtml + bundled MathJax in Chromium',topics:reports,total_formulas:reports.reduce((s,r)=>s+r.formulas,0),nativeAppJourney:false,productionWrites:false},null,2)+'\n');await browser.close();
 if(reports.some(r=>r.formulas<100||r.errors.length||r.pageErrors.length||r.scrollWidth>r.width||r.narrow.scrollWidth>r.narrow.width))process.exit(1);
})().catch(e=>{console.error(e);process.exit(1)});
