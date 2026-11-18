#!/usr/bin/env node
// Offline browser evidence for all new Cálculo 1 theory and answer feedback.
// HTML comes from the actual Dart safeMarkdown/readerHtml and bundled MathJax.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const {pathToFileURL} = require('node:url');
const {execFileSync} = require('node:child_process');
const repo = path.resolve(__dirname, '../..');
const {chromium} = require(path.join(repo, 'frontend/node_modules/@playwright/test'));
const packet = path.resolve(process.argv[2] || path.join(repo, 'supabase/study-content/calculo1-curso-20261019'));
const output = path.join(packet, 'evidence/render');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const relative = file => path.relative(repo, file);
const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

async function main() {
  const blueprint = read(path.join(packet, 'course-blueprint.json'));
  const topics = blueprint.units.flatMap(unit => unit.topics);
  if (topics.length !== 28) throw new Error('Expected all 28 expansion topics');
  for (const topic of topics) {
    const raw = read(path.join(packet, 'topics', topic.key + '.json'));
    if (raw.topic_key !== topic.key || raw.questions.length !== 30) throw new Error('Incomplete authored topic: ' + topic.key);
  }
  fs.mkdirSync(output, {recursive: true});
  const htmlDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nofluxo-calculo-course-reader-'));
  // Run first so existing HTML can never silently stand in for changed content.
  const inputs = ['scripts/studies/check_calculo1_course_render.cjs', 'nofluxo_estudos/test/calculo_course_content_render_test.dart',
    'nofluxo_estudos/lib/ui/reader.dart', 'nofluxo_estudos/assets/mathjax/tex-svg-full.js',
    relative(path.join(packet, 'course-blueprint.json')),
    ...topics.map(topic => relative(path.join(packet, 'topics', topic.key + '.json')))];
  const inputSha256 = Object.fromEntries(inputs.map(file => [file, sha(path.join(repo, file))]));
  const flutter = process.env.FLUTTER_BIN || 'flutter';
  execFileSync(flutter, ['test', 'test/calculo_course_content_render_test.dart', '--reporter', 'expanded'], {
    cwd: path.join(repo, 'nofluxo_estudos'),
    env: {...process.env, CALCULO_COURSE_PACKET: packet, CALCULO_COURSE_PREVIEW_DIR: htmlDir},
    stdio: 'inherit',
  });
  const report = {schema_version: 1, status: 'running', engine: 'Production Dart safeMarkdown/readerHtml, bundled MathJax SVG, Chromium',
    viewport_widths: [320, 390], all_student_feedback_included: true, input_sha256: inputSha256,
    expected_topics: 28, expected_questions: 840, expected_worked_explanations: 840,
    expected_distractor_explanations: 3360, topics: [],
    nativeAppJourney: false, productionWrites: false, networkCalls: false,
    limitation: 'Browser verification of production reader HTML. Internal formula scrolling is allowed; native Flutter WebView/navigation/answer submission are separate checks.'};
  report.rendered_html_sha256 = Object.fromEntries(topics.map(topic => [topic.key, sha(path.join(htmlDir, topic.key + '.html'))]));
  const browser = await chromium.launch({headless: true});
  try {
    for (const topic of topics) {
      const raw = read(path.join(packet, 'topics', topic.key + '.json'));
      const entry = {topic_key: topic.key, questions: 30, worked_explanations: 30, distractor_explanations: 120, viewports: []};
      const question = [...raw.questions].sort((a,b) => JSON.stringify(b.payload).length - JSON.stringify(a.payload).length)[0];
      for (const width of report.viewport_widths) {
        const page = await browser.newPage({viewport: {width, height: 844}, deviceScaleFactor: 1});
        const pageErrors = [], requestFailures = [];
        page.on('pageerror', e => pageErrors.push(e.message));
        page.on('request', request => { if (/^https?:/i.test(request.url())) requestFailures.push({url: request.url(), failure: 'Unexpected network request'}); });
        page.on('requestfailed', request => requestFailures.push({url: request.url(), failure: request.failure()?.errorText}));
        await page.goto(pathToFileURL(path.join(htmlDir, topic.key + '.html')).href);
        await page.waitForFunction(() => window.MathJax?.startup?.promise, undefined, {timeout: 30000});
        await page.evaluate(() => MathJax.startup.promise);
        await page.evaluate(() => document.fonts.ready);
        const metrics = await page.evaluate(() => {
          const math = [...document.querySelectorAll('mjx-container')];
          const errorNodes = [...document.querySelectorAll('[data-mjx-error],mjx-merror,[data-mml-node="merror"],[data-mml-node="mtext"][fill="red"],[data-mml-node="mtext"][stroke="red"]')];
          return {width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
            contentHeight: Math.ceil(document.getElementById('study-content').getBoundingClientRect().height),
            formulas: math.length, svg: document.querySelectorAll('mjx-container svg').length,
            // Stretchy glyphs and nested layouts may contain more than one SVG.
            formulasWithSvg: math.filter(node => node.querySelector('svg')).length,
            internalFormulaScrolls: math.filter(node => node.scrollWidth > node.clientWidth + 1).length,
            errors: errorNodes.map(node => node.getAttribute('data-mjx-error') || node.textContent),
            unexpandedPlaceholders: document.body.textContent.includes('NFMATHPLACEHOLDER'),
            workedExplanationLabels: [...document.querySelectorAll('strong')].filter(node => node.textContent === 'Resolução:').length,
            distractorLabels: [...document.querySelectorAll('strong')].filter(node => /^Alternativa [ABCDE]:$/.test(node.textContent)).length,
            questionHeadings: [...document.querySelectorAll('h2')].map(node => node.textContent)};
        });
        const expectedKeys = raw.questions.map(q => q.key);
        const viewport = {width, ...metrics, pageErrors, requestFailures,
          question_heading_coverage: expectedKeys.every(key => metrics.questionHeadings.includes(key)),
          captures: []};
        delete viewport.questionHeadings;
        const topFile = path.join(output, `${topic.key}.${width}.theory.png`);
        await page.screenshot({path: topFile});
        viewport.captures.push(relative(topFile));
        const feedbackHeading = page.getByRole('heading', {name: question.key, exact: true});
        await feedbackHeading.evaluate(heading => {
          let node = heading.nextElementSibling;
          while (node && node.tagName !== 'H2') {
            if ([...node.querySelectorAll('strong')].some(strong => strong.textContent === 'Resolução:')) {
              node.scrollIntoView({block: 'start', inline: 'nearest'}); return;
            }
            node = node.nextElementSibling;
          }
          throw new Error('Missing worked explanation node');
        });
        const questionFile = path.join(output, `${topic.key}.${width}.feedback.png`);
        await page.screenshot({path: questionFile});
        viewport.captures.push(relative(questionFile));
        viewport.feedback_capture_question = question.key;
        viewport.passed = metrics.formulas > 30 && metrics.formulas === metrics.formulasWithSvg && !metrics.errors.length
          && !pageErrors.length && !requestFailures.length && !metrics.unexpandedPlaceholders
          && metrics.scrollWidth <= width + 1 && viewport.question_heading_coverage
          && metrics.workedExplanationLabels === 30 && metrics.distractorLabels === 120;
        entry.viewports.push(viewport);
        await page.close();
      }
      entry.passed = entry.viewports.every(viewport => viewport.passed);
      report.topics.push(entry);
      console.log(JSON.stringify({topic_key: topic.key, passed: entry.passed,
        formulas: entry.viewports.map(viewport => viewport.formulas), errors: entry.viewports.flatMap(viewport => viewport.errors)}));
    }
    report.contact_sheets = [];
    for (const width of report.viewport_widths) for (const kind of ['theory', 'feedback']) {
      const contact = await browser.newPage({viewport: {width: 1120, height: 1920}, deviceScaleFactor: 1});
      const tiles = topics.map(topic => `<figure><figcaption>${escape(topic.title)}</figcaption><img src="${pathToFileURL(path.join(output, `${topic.key}.${width}.${kind}.png`)).href}"></figure>`).join('');
      const html = '<!doctype html><meta charset="utf-8"><style>body{margin:16px;background:#e9edf2;font:12px sans-serif}h1{font-size:18px}main{display:grid;grid-template-columns:repeat(7,1fr);gap:12px}figure{margin:0;background:white;padding:6px}figcaption{height:38px;font-size:11px}img{width:100%;height:300px;object-fit:contain;object-position:top}</style>'
        + `<h1>Cálculo 1 — ${width}px — ${kind} — 28 tópicos</h1><main>${tiles}</main>`;
      const contactHtml = path.join(output, `contact-${width}-${kind}.html`);
      fs.writeFileSync(contactHtml, html);
      await contact.goto(pathToFileURL(contactHtml).href);
      await contact.locator('img').evaluateAll(images => Promise.all(images.map(image => image.decode())));
      const imageFile = path.join(output, `contact-${width}-${kind}.png`);
      await contact.screenshot({path: imageFile, fullPage: true});
      report.contact_sheets.push(relative(imageFile));
      await contact.close();
    }
    report.stale_inputs = inputs.filter(file => sha(path.join(repo, file)) !== inputSha256[file]);
    report.status = report.topics.every(topic => topic.passed) && !report.stale_inputs.length ? 'passed' : 'failed';
    report.checked_topics = report.topics.length;
    report.checked_questions = report.topics.length * 30;
    report.checked_worked_explanations = report.checked_questions;
    report.checked_distractor_explanations = report.checked_questions * 4;
    report.artifact_sha256 = {};
    for (const entry of report.topics) for (const viewport of entry.viewports) for (const file of viewport.captures) report.artifact_sha256[file] = sha(path.join(repo, file));
    for (const file of report.contact_sheets) report.artifact_sha256[file] = sha(path.join(repo, file));
    fs.writeFileSync(path.join(output, 'verification.json'), JSON.stringify(report, null, 2) + '\n');
    fs.writeFileSync(path.join(output, 'verification.sha256'), sha(path.join(output, 'verification.json')) + '  verification.json\n');
    if (report.status !== 'passed') process.exitCode = 1;
  } finally { await browser.close(); fs.rmSync(htmlDir, {recursive: true, force: true}); }
}
main().catch(error => {console.error(error); process.exitCode = 1;});
