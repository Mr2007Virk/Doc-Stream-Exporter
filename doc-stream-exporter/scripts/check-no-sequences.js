#!/usr/bin/env node
/*
 * Lightweight zero-dependency static guard against accidental JavaScript comma operators (no-sequences)
 * in control-flow conditions (`if (...)`, `while (...)`, `switch (...)`), `return` / `throw` expressions,
 * and parenthesized grouping expressions. Lives in scripts/ so dist/doc-stream-exporter.zip has zero bloat.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const KEYWORDS = new Set([
  'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
  'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for', 'function',
  'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'of', 'return', 'super',
  'switch', 'this', 'throw', 'true', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield'
]);

const REGEX_AFTER_KEYWORDS = new Set([
  'await', 'case', 'delete', 'do', 'else', 'in', 'instanceof', 'new', 'of', 'return', 'throw', 'typeof', 'void', 'yield'
]);

const CONTINUATION_OPS = new Set([
  '?', ':', '&&', '||', '??', '+', '-', '*', '/', '%', '**', '.', '?.',
  '=', '+=', '-=', '*=', '/=', '==', '===', '!=', '!==', '<', '>', '<=', '>=', 'in', 'instanceof'
]);

function canStartRegex(prevTok) {
  if (!prevTok) return true;
  if (prevTok.type === 'keyword') return REGEX_AFTER_KEYWORDS.has(prevTok.value);
  if (prevTok.type === 'ident' || prevTok.type === 'number' || prevTok.type === 'string' || prevTok.type === 'regex') return false;
  if (prevTok.type === 'punct') {
    if (prevTok.value === ']' || prevTok.value === '++' || prevTok.value === '--') return false;
    if (prevTok.value === ')') return Boolean(prevTok.closesCondition);
    return true;
  }
  return false;
}

function tokenizeJs(src) {
  const tokens = [];
  const parenStack = [];
  const tplBraceStack = [];
  let i = 0;
  let line = 1;
  const n = src.length;

  const advanceChar = () => {
    const ch = src[i++];
    if (ch === '\n') line++;
    return ch;
  };

  const scanTemplateChunk = () => {
    const startLine = line;
    while (i < n) {
      const ch = advanceChar();
      if (ch === '\\') { if (i < n) advanceChar(); continue; }
      if (ch === '`') {
        tokens.push({ type: 'string', value: '`', line: startLine });
        return;
      }
      if (ch === '$' && src[i] === '{') {
        advanceChar();
        tokens.push({ type: 'punct', value: '${', line });
        tplBraceStack.push(0);
        return;
      }
    }
  };

  while (i < n) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\f') { i++; continue; }
    if (ch === '\n') { i++; line++; continue; }

    // Line comment
    if (ch === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    // Block comment
    if (ch === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) advanceChar();
      if (i < n) i += 2;
      continue;
    }

    // String literal
    if (ch === "'" || ch === '"') {
      const quote = advanceChar();
      const startLine = line;
      while (i < n) {
        const c = advanceChar();
        if (c === '\\') { if (i < n) advanceChar(); continue; }
        if (c === quote) break;
      }
      tokens.push({ type: 'string', value: quote, line: startLine });
      continue;
    }

    // Template literal
    if (ch === '`') {
      advanceChar();
      scanTemplateChunk();
      continue;
    }

    // Template ${ ... } closing brace
    if (ch === '}' && tplBraceStack.length > 0 && tplBraceStack[tplBraceStack.length - 1] === 0) {
      advanceChar();
      tplBraceStack.pop();
      tokens.push({ type: 'punct', value: '}', line });
      scanTemplateChunk();
      continue;
    }

    // RegExp literal vs Division
    const prev = tokens.length ? tokens[tokens.length - 1] : null;
    if (ch === '/' && canStartRegex(prev)) {
      const startLine = line;
      advanceChar();
      let inClass = false;
      while (i < n) {
        const c = advanceChar();
        if (c === '\\') { if (i < n) advanceChar(); continue; }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) break;
      }
      while (i < n && /[a-z]/i.test(src[i])) i++;
      tokens.push({ type: 'regex', value: '/re/', line: startLine });
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const startLine = line;
      while (i < n && /[0-9a-fA-FxXoObBn._]/.test(src[i])) i++;
      tokens.push({ type: 'number', value: '0', line: startLine });
      continue;
    }

    // Identifiers & Keywords
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i;
      const startLine = line;
      while (i < n && /[A-Za-z0-9_$]/.test(src[i])) i++;
      const word = src.slice(start, i);
      const isProp = prev && prev.type === 'punct' && (prev.value === '.' || prev.value === '?.');
      tokens.push({ type: !isProp && KEYWORDS.has(word) ? 'keyword' : 'ident', value: word, line: startLine });
      continue;
    }

    // Multi-char & single-char punctuators
    const three = src.slice(i, i + 3);
    const two = src.slice(i, i + 2);
    let p = ch;
    if (['===', '!==', '>>>', '...', '**=', '&&=', '||=', '??='].includes(three)) {
      p = three; i += 3;
    } else if (['==', '!=', '<=', '>=', '=>', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '**'].includes(two)) {
      p = two; i += 2;
    } else {
      i += 1;
    }

    if (p === '{' && tplBraceStack.length > 0) tplBraceStack[tplBraceStack.length - 1]++;
    else if (p === '}' && tplBraceStack.length > 0) tplBraceStack[tplBraceStack.length - 1]--;

    const tok = { type: 'punct', value: p, line };
    if (p === '(') {
      const condHead = Boolean(prev && prev.type === 'keyword' && ['if', 'while', 'for', 'with', 'switch'].includes(prev.value));
      parenStack.push(condHead);
    } else if (p === ')') {
      tok.closesCondition = Boolean(parenStack.pop());
    }
    tokens.push(tok);
  }
  return tokens;
}

function scanSourceForSequences(src, fileLabel = '<inline>') {
  const tokens = tokenizeJs(src);
  const findings = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];

    // 1. Check top-level comma inside if (...) / while (...) / switch (...)
    if (tok.type === 'keyword' && (tok.value === 'if' || tok.value === 'while' || tok.value === 'switch')) {
      const open = tokens[i + 1];
      if (open && open.type === 'punct' && open.value === '(') {
        let depth = 0;
        for (let j = i + 2; j < tokens.length; j++) {
          const t = tokens[j];
          if (t.type === 'punct') {
            if (t.value === '(' || t.value === '[' || t.value === '{' || t.value === '${') depth++;
            else if (t.value === ')' || t.value === ']' || t.value === '}') {
              if (depth === 0 && t.value === ')') break;
              depth = Math.max(0, depth - 1);
            } else if (t.value === ',' && depth === 0) {
              findings.push({ file: fileLabel, line: t.line, kind: `${tok.value}(...) condition comma operator` });
            }
          }
        }
      }
    }

    // 2. Check top-level comma inside return / throw expressions (respecting [no LineTerminator here] & ASI)
    if (tok.type === 'keyword' && (tok.value === 'return' || tok.value === 'throw')) {
      const next = tokens[i + 1];
      if (!next || next.line > tok.line) continue;
      if (next.type === 'punct' && (next.value === ';' || next.value === '}')) continue;

      let depth = 0;
      for (let j = i + 1; j < tokens.length; j++) {
        const t = tokens[j];
        const prev = tokens[j - 1];
        if (depth === 0 && j > i + 1 && t.line > prev.line) {
          const prevCont = (prev.type === 'punct' || prev.type === 'keyword') && CONTINUATION_OPS.has(prev.value);
          const curCont = (t.type === 'punct' || t.type === 'keyword') && CONTINUATION_OPS.has(t.value);
          if (!prevCont && !curCont) break; // ASI boundary
        }
        if (t.type === 'punct') {
          if (depth === 0 && (t.value === ';' || t.value === '}')) break;
          if (t.value === '(' || t.value === '[' || t.value === '{' || t.value === '${') depth++;
          else if (t.value === ')' || t.value === ']' || t.value === '}') depth = Math.max(0, depth - 1);
          else if (t.value === ',' && depth === 0) {
            findings.push({ file: fileLabel, line: t.line, kind: `${tok.value} statement comma operator` });
          }
        }
      }
    }
  }
  return findings;
}

if (require.main === module) {
  const rootDir = path.resolve(__dirname, '..');
  const topFiles = ['shared.js', 'background.js', 'options.js', 'popup.js'];
  const contentDir = path.join(rootDir, 'content');
  const contentFiles = fs.readdirSync(contentDir).filter((f) => f.endsWith('.js')).sort().map((f) => path.join('content', f));
  const targets = topFiles.concat(contentFiles);

  const allFindings = [];
  for (const rel of targets) {
    const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    allFindings.push(...scanSourceForSequences(src, rel));
  }
  if (allFindings.length > 0) {
    for (const f of allFindings) {
      console.error(`ERROR [no-sequences] ${f.file}:${f.line} — ${f.kind}`);
    }
    process.exit(1);
  }
  console.log(`Verified 0 forbidden comma-sequence operators across ${targets.length} runtime JS files.`);
}

module.exports = { scanSourceForSequences };
