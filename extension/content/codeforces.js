/**
 * CodeV Arena Importer - Codeforces Content Script
 * Extracts full problem statements, KaTeX/MathJax formulas, and sample testcases directly from Codeforces DOM.
 */

(function () {
  'use strict';

  function extractCodeforcesProblem() {
    const statementEl = document.querySelector('.problem-statement');
    if (!statementEl) return null;

    // 1. Extract Title
    const titleEl = statementEl.querySelector('.header .title');
    const rawTitle = titleEl ? titleEl.innerText.trim() : document.title;
    const title = rawTitle.replace(/\s+/g, ' ');

    // 2. Extract Limits
    const timeLimitEl = statementEl.querySelector('.header .time-limit');
    const timeLimit = timeLimitEl
      ? timeLimitEl.innerText.replace(/^time limit per test\s*/i, '').trim()
      : '2.0 seconds';

    const memoryLimitEl = statementEl.querySelector('.header .memory-limit');
    const memoryLimit = memoryLimitEl
      ? memoryLimitEl.innerText.replace(/^memory limit per test\s*/i, '').trim()
      : '256 megabytes';

    // 3. Extract Full HTML Statement Body
    const bodyClone = statementEl.cloneNode(true);
    const toolbarInClone = bodyClone.querySelector('.codev-cf-toolbar');
    if (toolbarInClone) toolbarInClone.remove();

    const headerInClone = bodyClone.querySelector('.header');
    if (headerInClone) headerInClone.remove();

    const sampleTestsInClone = bodyClone.querySelector('.sample-tests');
    if (sampleTestsInClone) sampleTestsInClone.remove();

    // Strip MathJax hidden preview and assistive elements to prevent duplicate variables (e.g. nn, 11)
    const assistiveElements = bodyClone.querySelectorAll(
      '.MathJax_Preview, .MathJax_Assistive_MathML, .MJX_Assistive_MathML, script[type="math/tex"]'
    );
    assistiveElements.forEach((el) => el.remove());

    // Fix relative image links so they point to absolute codeforces.com URLs
    const imgs = bodyClone.querySelectorAll('img');
    imgs.forEach((img) => {
      const src = img.getAttribute('src');
      if (src && src.startsWith('/')) {
        img.setAttribute('src', `https://codeforces.com${src}`);
      }
    });

    const descriptionHtml = bodyClone.innerHTML;

    // 4. Extract Sample Test Cases
    const sampleCases = [];
    const sampleTestEl = statementEl.querySelector('.sample-test');
    if (sampleTestEl) {
      const inputs = sampleTestEl.querySelectorAll('.input pre');
      const outputs = sampleTestEl.querySelectorAll('.output pre');

      for (let i = 0; i < inputs.length; i++) {
        let rawIn = '';
        const testLines = inputs[i].querySelectorAll('.test-example-line');
        if (testLines && testLines.length > 0) {
          const linesArr = [];
          for (let j = 0; j < testLines.length; j++) {
            linesArr.push(testLines[j].innerText);
          }
          rawIn = linesArr.join('\n');
        } else {
          rawIn = inputs[i].innerText;
        }

        const rawOut = outputs[i] ? outputs[i].innerText : '';

        const cleanIn = rawIn.replace(/^Copy\s*/i, '').replace(/^\s*input\s*/i, '').trim();
        const cleanOut = rawOut.replace(/^Copy\s*/i, '').replace(/^\s*output\s*/i, '').trim();

        sampleCases.push({
          id: String(i + 1),
          name: `Case ${i + 1}`,
          input: cleanIn,
          output: cleanOut,
        });
      }
    }

    // 5. Extract Tags & Difficulty if present in sidebar
    const tags = [];
    let difficulty;
    const tagBoxes = document.querySelectorAll('.tag-box');
    tagBoxes.forEach((tb) => {
      const text = tb.innerText.trim();
      if (/^\*\d+$/.test(text)) {
        difficulty = text.replace('*', '');
      } else if (text) {
        tags.push(text);
      }
    });

    // 6. Match Contest ID and Index from URL
    const url = window.location.href;
    const match = url.match(/(?:contest|problemset\/problem|gym)\/(\d+)\/problem\/([A-Za-z0-9]+)/i);
    const contestId = match ? parseInt(match[1], 10) : undefined;
    const index = match ? match[2] : undefined;

    return {
      title,
      platform: 'CODEFORCES',
      url,
      contestId,
      index,
      timeLimit,
      memoryLimit,
      difficulty,
      tags: tags.length > 0 ? tags : undefined,
      description: descriptionHtml,
      sampleCases,
      sampleInput: sampleCases[0]?.input || '',
      sampleOutput: sampleCases[0]?.output || '',
    };
  }

  function injectButton() {
    if (document.getElementById('codev-cf-export-btn')) return;

    const statementEl = document.querySelector('.problem-statement');
    if (!statementEl) return;

    const header = statementEl.querySelector('.header');
    if (!header) return;

    const toolbar = document.createElement('div');
    toolbar.className = 'codev-cf-toolbar';

    if (window.CodevSplitButton?.create) {
      const widget = window.CodevSplitButton.create({
        idPrefix: 'codev-cf',
        extractProblem: () => extractCodeforcesProblem(),
      });
      toolbar.appendChild(widget.element);
    }

    statementEl.insertBefore(toolbar, header);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', injectButton);
  } else {
    injectButton();
  }

  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request.action === 'GET_PROBLEM_DATA') {
      const data = extractCodeforcesProblem();
      sendResponse({ problem: data });
    }
    return true;
  });
})();
