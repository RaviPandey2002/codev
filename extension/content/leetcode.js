/**
 * CodeV Arena Importer - LeetCode Content Script
 * Extracts rich problem descriptions, examples (both <pre> and .example-block), and GraphQL metadata from LeetCode.
 */

(function () {
  'use strict';

  function findTitleElement() {
    const candidates = [
      document.querySelector('div[data-cy="question-title"]'),
      document.querySelector('.text-title-large'),
      document.querySelector('div[class*="text-title-large"]'),
      document.querySelector('h1'),
      document.querySelector('h4[class*="text-"]'),
    ];
    for (const el of candidates) {
      if (el && el.innerText && el.innerText.trim().length > 0) {
        return el;
      }
    }
    return null;
  }

  function getTitleSlug() {
    const slugMatch = window.location.pathname.match(/\/problems\/([^/?#]+)/);
    return slugMatch ? slugMatch[1] : '';
  }

  async function fetchLeetCodeGraphQL(titleSlug) {
    if (!titleSlug) return null;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);

      const endpoint = `${window.location.origin}/graphql`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          query: `query getQuestionMetadata($titleSlug: String!) {
            question(titleSlug: $titleSlug) {
              questionFrontendId
              title
              difficulty
              exampleTestcaseList
              topicTags {
                name
              }
              codeSnippets {
                lang
                langSlug
                code
              }
            }
          }`,
          variables: { titleSlug },
        }),
      });
      clearTimeout(timeoutId);

      if (!res.ok) return null;
      const json = await res.json();
      return json?.data?.question || null;
    } catch (err) {
      console.warn('[CodeV] Failed to fetch LeetCode metadata via GraphQL:', err);
      return null;
    }
  }

  function parseExamplesFromDom(contentEl) {
    const sampleCases = [];

    // 1. Parse modern LeetCode .example-block containers
    const exampleBlocks = contentEl.querySelectorAll('.example-block');
    if (exampleBlocks.length > 0) {
      exampleBlocks.forEach((block, idx) => {
        const text = block.innerText || '';
        const inputMatch = text.match(/Input:\s*([\s\S]*?)(?=Output:|$)/i);
        const outputMatch = text.match(/Output:\s*([\s\S]*?)(?=Explanation:|$)/i);
        if (inputMatch || outputMatch) {
          sampleCases.push({
            id: String(idx + 1),
            name: `Case ${idx + 1}`,
            input: (inputMatch?.[1] || '').trim(),
            output: (outputMatch?.[1] || '').trim(),
          });
        }
      });
    }

    // 2. Fallback to classic <pre> blocks
    if (sampleCases.length === 0) {
      const preBlocks = contentEl.querySelectorAll('pre');
      let caseIdx = 1;
      preBlocks.forEach((pre) => {
        const text = pre.innerText || '';
        const inputMatch = text.match(/Input:\s*([\s\S]*?)(?=Output:|$)/i);
        const outputMatch = text.match(/Output:\s*([\s\S]*?)(?=Explanation:|$)/i);
        if (inputMatch && outputMatch) {
          sampleCases.push({
            id: String(caseIdx),
            name: `Case ${caseIdx}`,
            input: inputMatch[1].trim(),
            output: outputMatch[1].trim(),
          });
          caseIdx++;
        }
      });
    }

    return sampleCases;
  }

  let cachedProblem = null;
  let cachedPath = '';

  async function extractLeetCodeProblemAsync() {
    const baseProblem = extractLeetCodeProblem();
    if (!baseProblem) return null;

    const currentPath = window.location.pathname;
    if (cachedProblem && cachedPath === currentPath && cachedProblem.codeSnippets?.length) {
      return cachedProblem;
    }

    const slug = getTitleSlug();
    if (slug) {
      const graphData = await fetchLeetCodeGraphQL(slug);
      if (graphData) {
        if (graphData.codeSnippets && graphData.codeSnippets.length > 0) {
          baseProblem.codeSnippets = graphData.codeSnippets;
        }
        if (graphData.questionFrontendId && graphData.title) {
          baseProblem.title = `${graphData.questionFrontendId}. ${graphData.title}`;
        }
        if (!baseProblem.difficulty && graphData.difficulty) {
          baseProblem.difficulty = graphData.difficulty;
        }
        if ((!baseProblem.tags || baseProblem.tags.length === 0) && Array.isArray(graphData.topicTags)) {
          const gqlTags = graphData.topicTags.map((t) => t.name).filter(Boolean);
          if (gqlTags.length > 0) baseProblem.tags = gqlTags;
        }

        // Pair GraphQL exampleTestcaseList (exact multi-line inputs) with DOM outputs
        if (Array.isArray(graphData.exampleTestcaseList) && graphData.exampleTestcaseList.length > 0) {
          const domCases = baseProblem.sampleCases || [];
          const merged = graphData.exampleTestcaseList.map((rawInput, i) => ({
            id: String(i + 1),
            name: `Case ${i + 1}`,
            input: String(rawInput).trim(),
            output: domCases[i]?.output || '',
          }));
          baseProblem.sampleCases = merged;
          baseProblem.sampleInput = merged[0]?.input || '';
          baseProblem.sampleOutput = merged[0]?.output || '';
        }
      }
    }

    cachedProblem = baseProblem;
    cachedPath = currentPath;
    return baseProblem;
  }

  function extractLeetCodeProblem() {
    const contentEl =
      document.querySelector('div[data-track-load="description_content"]') ||
      document.querySelector('.elfjS') ||
      document.querySelector('.question-content__JfgR');

    if (!contentEl) return null;

    let title = '';
    const titleEl = findTitleElement();
    if (titleEl) {
      title = titleEl.innerText.trim();
    }

    if (!title && document.title) {
      const cleanTitle = document.title
        .replace(/\s*-\s*LeetCode.*$/i, '')
        .replace(/\s*\|\s*LeetCode.*$/i, '')
        .trim();
      if (cleanTitle && !/^(problems|leetcode|problem list)$/i.test(cleanTitle)) {
        title = cleanTitle;
      }
    }

    if (!title) {
      const slugMatch = window.location.pathname.match(/\/problems\/([^/]+)/);
      if (slugMatch && slugMatch[1]) {
        title = slugMatch[1]
          .replace(/-/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase());
      }
    }

    if (!title) {
      title = 'LeetCode Problem';
    }

    // Extract Difficulty
    let difficulty;
    const diffEl = document.querySelector(
      'div[class*="text-difficulty-easy"], div[class*="text-difficulty-medium"], div[class*="text-difficulty-hard"]'
    );
    if (diffEl) {
      difficulty = diffEl.innerText.trim();
    } else {
      const allText = document.body.innerText;
      if (/\bEasy\b/i.test(allText)) difficulty = 'Easy';
      else if (/\bMedium\b/i.test(allText)) difficulty = 'Medium';
      else if (/\bHard\b/i.test(allText)) difficulty = 'Hard';
    }

    // Extract Description HTML (Cleaning UI buttons like "Original C++")
    const clone = contentEl.cloneNode(true);
    clone.querySelectorAll('button, [role="button"], [class*="example-toggle"]').forEach((el) => el.remove());

    const imgs = clone.querySelectorAll('img');
    imgs.forEach((img) => {
      const src = img.getAttribute('src');
      if (src && src.startsWith('/')) {
        img.setAttribute('src', `https://leetcode.com${src}`);
      }
    });
    const descriptionHtml = clone.innerHTML;

    const sampleCases = parseExamplesFromDom(contentEl);

    // Extract Tags
    const tags = [];
    const tagLinks = document.querySelectorAll('a[href*="/tag/"]');
    tagLinks.forEach((a) => {
      const t = a.innerText.trim();
      if (t && !tags.includes(t)) tags.push(t);
    });

    return {
      title,
      platform: 'LEETCODE',
      url: window.location.href,
      difficulty,
      tags: tags.length > 0 ? tags : undefined,
      description: descriptionHtml,
      sampleCases,
      sampleInput: sampleCases[0]?.input || '',
      sampleOutput: sampleCases[0]?.output || '',
    };
  }

  let activeWidget = null;

  function removeInjectedButton() {
    if (activeWidget) {
      activeWidget.destroy();
      activeWidget = null;
    }
    const oldBtn = document.getElementById('codev-lc-export-btn');
    const container = oldBtn?.closest('.codev-btn-container');
    if (container?.parentNode) {
      container.parentNode.removeChild(container);
    }
  }

  function injectButton() {
    if (document.getElementById('codev-lc-export-btn')) return;

    const contentAnchor =
      document.querySelector('div[data-track-load="description_content"]') ||
      document.querySelector('.elfjS');
    if (!contentAnchor) return;

    if (activeWidget) {
      activeWidget.destroy();
      activeWidget = null;
    }

    const container = document.createElement('div');
    container.className = 'codev-btn-container';

    if (window.CodevSplitButton?.create) {
      activeWidget = window.CodevSplitButton.create({
        idPrefix: 'codev-lc',
        extractProblem: () => extractLeetCodeProblemAsync(),
      });
      container.appendChild(activeWidget.element);
    }

    // Place inline on the right side of the question title header row
    const titleEl = findTitleElement();
    const titleRow = titleEl?.closest('.flex') || titleEl?.parentElement;

    if (titleRow) {
      const computedStyle = window.getComputedStyle(titleRow);
      if (computedStyle.display !== 'flex') {
        titleRow.style.display = 'flex';
        titleRow.style.alignItems = 'flex-start';
        titleRow.style.justifyContent = 'space-between';
        titleRow.style.flexWrap = 'wrap';
        titleRow.style.columnGap = '12px';
        titleRow.style.rowGap = '8px';
      } else {
        if (!titleRow.style.columnGap) titleRow.style.columnGap = '12px';
        if (!titleRow.style.rowGap) titleRow.style.rowGap = '8px';
        titleRow.style.alignItems = 'flex-start';
      }
      titleRow.appendChild(container);
      return;
    }

    container.style.marginLeft = '0';
    container.style.marginBottom = '10px';
    contentAnchor.parentNode.insertBefore(container, contentAnchor);
  }

  // Handle LeetCode SPA dynamic loads and route switches persistently
  let lastPath = window.location.pathname;

  function syncButtonWithRoute() {
    if (window.location.pathname !== lastPath) {
      lastPath = window.location.pathname;
      cachedProblem = null;
      cachedPath = '';
      removeInjectedButton();
    }
    if (!document.getElementById('codev-lc-export-btn')) {
      injectButton();
    }
  }

  // Initial hydration retries (first 15s) + persistent MutationObserver & history listeners
  const checkInterval = setInterval(syncButtonWithRoute, 800);
  setTimeout(() => clearInterval(checkInterval), 15000);

  const observer = new MutationObserver(syncButtonWithRoute);
  observer.observe(document.body, { childList: true, subtree: true });

  window.addEventListener('popstate', syncButtonWithRoute);
  window.addEventListener('hashchange', syncButtonWithRoute);

  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request.action === 'GET_PROBLEM_DATA') {
      extractLeetCodeProblemAsync()
        .then((data) => {
          sendResponse({ problem: data || extractLeetCodeProblem() });
        })
        .catch(() => {
          sendResponse({ problem: extractLeetCodeProblem() });
        });
      return true;
    }
  });
})();
