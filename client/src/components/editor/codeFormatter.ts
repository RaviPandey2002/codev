export interface FormatOptions {
  tabSize?: number;
  insertSpaces?: boolean;
}

const registeredMonacoInstances = new WeakSet<object>();

function makeIndentUnit({ tabSize = 4, insertSpaces = true }: FormatOptions): string {
  return insertSpaces ? ' '.repeat(Math.max(1, tabSize)) : '\t';
}

/**
 * Counts net brace changes ({ vs }) outside string/char literals and comments.
 * Also counts leading closing braces at the start of the line for outdenting.
 */
function scanCppLineBraces(
  trimmedLine: string,
  inBlockComment: boolean
): {
  leadingCloses: number;
  netDelta: number;
  endsInBlockComment: boolean;
  startsInsideBlockComment: boolean;
} {
  let block = inBlockComment;
  const startsInsideBlockComment = inBlockComment;
  let inString = false;
  let stringChar = '';
  let seenNonWhitespaceCode = false;
  let leadingCloses = 0;
  let netDelta = 0;

  for (let i = 0; i < trimmedLine.length; i++) {
    const ch = trimmedLine[i];
    const next = trimmedLine[i + 1];

    if (block) {
      if (ch === '*' && next === '/') {
        block = false;
        i++;
      }
      continue;
    }

    if (inString) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === stringChar) {
        inString = false;
        stringChar = '';
      }
      continue;
    }

    if (ch === '/' && next === '/') {
      break;
    }
    if (ch === '/' && next === '*') {
      block = true;
      i++;
      continue;
    }

    if (ch === '"' || ch === "'") {
      seenNonWhitespaceCode = true;
      inString = true;
      stringChar = ch;
      continue;
    }

    if (ch === '{') {
      seenNonWhitespaceCode = true;
      netDelta++;
    } else if (ch === '}') {
      if (!seenNonWhitespaceCode) {
        leadingCloses++;
      }
      netDelta--;
    } else if (!/\s/.test(ch)) {
      seenNonWhitespaceCode = true;
    }
  }

  return {
    leadingCloses,
    netDelta,
    endsInBlockComment: block,
    startsInsideBlockComment,
  };
}

/**
 * Formats C and C++ code cleanly by re-indenting blocks, normalizing whitespace,
 * keeping preprocessor directives flush-left, and outdenting access/switch labels.
 */
export function formatCppLikeCode(source: string, options: FormatOptions = {}): string {
  const normalized = source.replace(/\r\n/g, '\n');
  if (!normalized.trim()) return '';

  const indentUnit = makeIndentUnit(options);
  const rawLines = normalized.split('\n');

  // Trim leading & trailing completely blank lines
  let start = 0;
  while (start < rawLines.length && rawLines[start].trim() === '') start++;
  let end = rawLines.length - 1;
  while (end >= start && rawLines[end].trim() === '') end--;

  const out: string[] = [];
  let indentLevel = 0;
  let inBlockComment = false;
  let blankStreak = 0;

  for (let idx = start; idx <= end; idx++) {
    const rightTrimmed = rawLines[idx].replace(/[ \t]+$/g, '');
    const trimmed = rightTrimmed.trim();

    if (trimmed === '') {
      blankStreak++;
      if (blankStreak === 1) {
        out.push('');
      }
      continue;
    }
    blankStreak = 0;

    // Preserve multi-line block comment continuation lines cleanly
    if (inBlockComment) {
      const scan = scanCppLineBraces(trimmed, true);
      const prefix = indentUnit.repeat(indentLevel) + (trimmed.startsWith('*') ? ' ' : '');
      out.push(`${prefix}${trimmed}`);
      inBlockComment = scan.endsInBlockComment;
      continue;
    }

    // Keep preprocessor directives (#include, #define, etc.) flush left
    if (trimmed.startsWith('#')) {
      out.push(trimmed);
      continue;
    }

    const scan = scanCppLineBraces(trimmed, false);
    inBlockComment = scan.endsInBlockComment;

    let lineIndent = Math.max(0, indentLevel - scan.leadingCloses);
    if (
      lineIndent > 0 &&
      (/^(public|private|protected)\s*:/.test(trimmed) ||
        /^(case\b.*:|default\s*:)/.test(trimmed))
    ) {
      lineIndent = Math.max(0, lineIndent - 1);
    }

    out.push(`${indentUnit.repeat(lineIndent)}${trimmed}`);
    indentLevel = Math.max(0, indentLevel + scan.netDelta);
  }

  return `${out.join('\n')}\n`;
}

/**
 * Safely cleans Python formatting without altering semantic block indentation:
 * converts leading tabs to spaces, strips trailing whitespace, and limits blank runs.
 */
export function formatPythonCode(source: string, options: FormatOptions = {}): string {
  const normalized = source.replace(/\r\n/g, '\n');
  if (!normalized.trim()) return '';

  const tabSpaces = ' '.repeat(Math.max(1, options.tabSize ?? 4));
  const rawLines = normalized.split('\n');

  let start = 0;
  while (start < rawLines.length && rawLines[start].trim() === '') start++;
  let end = rawLines.length - 1;
  while (end >= start && rawLines[end].trim() === '') end--;

  const out: string[] = [];
  let blankStreak = 0;

  for (let idx = start; idx <= end; idx++) {
    const line = rawLines[idx]
      .replace(/[ \t]+$/g, '')
      .replace(/^\t+/, (tabs) => tabSpaces.repeat(tabs.length));

    if (line === '') {
      blankStreak++;
      if (blankStreak <= 2) {
        out.push('');
      }
      continue;
    }
    blankStreak = 0;
    out.push(line);
  }

  return `${out.join('\n')}\n`;
}

export function formatCodeForLanguage(
  language: string,
  source: string,
  options: FormatOptions = {}
): string | null {
  if (language === 'cpp' || language === 'c') {
    return formatCppLikeCode(source, options);
  }
  if (language === 'python') {
    return formatPythonCode(source, options);
  }
  return null;
}

/**
 * Registers client-side document formatting providers for languages where Monaco
 * does not ship a built-in formatter (C++, C, Python).
 */
export function registerCodevFormatters(monaco: any): void {
  if (!monaco || registeredMonacoInstances.has(monaco)) return;
  registeredMonacoInstances.add(monaco);

  const languages = ['cpp', 'c', 'python'] as const;
  for (const lang of languages) {
    monaco.languages.registerDocumentFormattingEditProvider(lang, {
      provideDocumentFormattingEdits(model: any, options: FormatOptions) {
        const current = model.getValue();
        const formatted = formatCodeForLanguage(lang, current, options);
        if (formatted === null || formatted === current) {
          return [];
        }
        return [
          {
            range: model.getFullModelRange(),
            text: formatted,
          },
        ];
      },
    });
  }
}
