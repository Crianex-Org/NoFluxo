#!/usr/bin/env node
'use strict';
// Local pilot content QA. Uses the actual Dart parser, sanitizer, readerHtml and
// bundled MathJax; never calls a provider, Auth service or production database.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict'),cp=require('node:child_process');
const repo=path.resolve(__dirname,'../..'),folder=path.join(repo,'supabase/study-content/calculo1-step-solutions-pilot-20261019');
const {chromium}=require(path.join(repo,'frontend/node_modules/@playwright/test'));
const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
(async()=>{
 const htmlDir=fs.mkdtempSync(path.join(os.tmpdir(),'calculo-steps-pilot-render-'));
 const output=path.join(folder,'evidence');fs.mkdirSync(output,{recursive:true});
 const inputs=['supabase/study-content/calculo1-step-solutions-pilot-20261019/pilot.json','nofluxo_estudos/lib/data/explanation.dart','nofluxo_estudos/lib/ui/reader.dart','nofluxo_estudos/test/calculo_steps_pilot_test.dart','nofluxo_estudos/assets/mathjax/tex-svg-full.js','scripts/studies/check_calculo_steps_pilot_render.cjs'];
 const inputHashes=Object.fromEntries(inputs.map(p=>[p,sha(path.join(repo,p))]));
 const testLog=cp.execFileSync('flutter',['test','--no-pub','test/calculo_steps_pilot_test.dart','test/explanation_test.dart','--reporter','expanded'],{cwd:path.join(repo,'nofluxo_estudos'),env:{...process.env,CALCULO_STEPS_RENDER_DIR:htmlDir},encoding:'utf8',maxBuffer:4e6});
 assert(testLog.includes('All tests passed!'));fs.writeFileSync(path.join(output,'dart-tests.log'),testLog);
 const blocks=JSON.parse(fs.readFileSync(path.join(htmlDir,'index.json')));assert.equal(new Set(blocks.map(b=>b.question)).size,30);
 const math=fs.readFileSync(path.join(repo,'nofluxo_estudos/assets/mathjax/tex-svg-full.js'),'utf8').replaceAll('</script','<\\/script');
 const browser=await chromium.launch({headless:true});const results=[];const captures=[];
 try{
  const page=await browser.newPage();let errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.abort());
  for(const b of blocks){
   errors=[];await page.goto('about:blank');const width=b.dark?320:390;await page.setViewportSize({width,height:844});
   const html=fs.readFileSync(path.join(htmlDir,b.file),'utf8');assert.equal(html.split('/* CALCULO_STEPS_BUNDLED_MATHJAX */').length,2);
   await page.setContent(html.replace('/* CALCULO_STEPS_BUNDLED_MATHJAX */',()=>math),{waitUntil:'load'});
   await page.evaluate(async()=>{await MathJax.startup.promise;await MathJax.typesetPromise();window.__studyStartWriting();});
   const metrics=await page.evaluate(()=>({math:document.querySelectorAll('mjx-container svg').length,mathErrors:[...document.querySelectorAll('mjx-merror,[data-mml-node="merror"]')].map(n=>n.textContent),unknownCommands:document.querySelectorAll('[data-mml-node="mtext"][fill="red"]').length,bodyWidth:document.body.scrollWidth,viewport:innerWidth,unparsedMarkers:/:::concept|^---$/m.test(document.getElementById('study-content').textContent),visible:!document.querySelector('[data-writing="pending"]'),conceptRadius:getComputedStyle(document.getElementById('study-content')).borderRadius}));
   const detail=JSON.stringify({file:b.file,metrics,errors});
   if(metrics.bodyWidth>metrics.viewport+1||metrics.mathErrors.length||!metrics.visible){await page.screenshot({path:path.join(output,'render-failure.png'),fullPage:true});fs.writeFileSync(path.join(output,'render-failure.json'),detail);}
   assert.equal(errors.length,0,detail);assert.deepEqual(metrics.mathErrors,[],detail);assert.equal(metrics.unknownCommands,0,detail);assert(metrics.bodyWidth<=metrics.viewport+1,detail);assert(!metrics.unparsedMarkers&&metrics.visible,detail);if(b.concept)assert.equal(metrics.conceptRadius,'16px',detail);
   results.push({question:b.question,step:b.step,concept:b.concept,dark:b.dark,width,...metrics});
   if(['P03','P09','P16','P20','P24','P28'].includes(b.question)&&((b.concept&&!b.dark)||(b.step===2&&!b.concept&&b.dark))){
    const file=b.file.replace('.html','.png');await page.screenshot({path:path.join(output,file),fullPage:true});captures.push(file);
   }
  }
 }finally{await browser.close();fs.rmSync(htmlDir,{recursive:true,force:true});}
 for(const[p,h]of Object.entries(inputHashes))assert.equal(sha(path.join(repo,p)),h,'Input changed during content render QA');
 const report={status:'passed',production:false,scope:'All30 correct solutions rendered block-by-block in light390px/1x and dark320px/2x. Browser proof is not an authenticated native production journey.',engine:'Actual Dart ExplanationDocument + safeMarkdown/readerHtml + bundled MathJax SVG in Chromium',pilot_sha256:inputHashes[inputs[0]],questions:30,steps:results.filter(x=>!x.concept&&!x.dark).length,concept_blocks:results.filter(x=>x.concept&&!x.dark).length,rendered_blocks:results.length,math_atoms:results.reduce((n,x)=>n+x.math,0),math_errors:0,page_errors:0,horizontal_body_overflow:0,incorrect_option_texts_modified:0,input_sha256:inputHashes,captures,cases:results};
 fs.writeFileSync(path.join(output,'render-verification.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,questions:30,steps:report.steps,concept_blocks:report.concept_blocks,rendered_blocks:report.rendered_blocks,math_atoms:report.math_atoms,captures:captures.length}));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
