// 成理校内论坛 · 零 innerHTML 安全 DOM Markdown 渲染器
// 支持：标题、引用块、无序/有序列表、围栏代码块、**加粗**、`行内代码`、安全 https:// 链接

import { imageTile } from './media.js';

function appendInline(parent, text) {
  const tokenRe = /(\*\*([^*\n]+)\*\*|`([^`\n]+)`|!\[([^\]\n]*)\]\(([^\s)]+)\)|\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)|(https:\/\/[^\s<>()]+))/g;
  let lastIdx = 0;
  let m;
  while ((m = tokenRe.exec(text)) !== null) {
    if (m.index > lastIdx) {
      parent.appendChild(document.createTextNode(text.slice(lastIdx, m.index)));
    }
    if (m[2] !== undefined) {
      const strong = document.createElement('strong');
      strong.textContent = m[2];
      parent.appendChild(strong);
    } else if (m[3] !== undefined) {
      const code = document.createElement('code');
      code.textContent = m[3];
      parent.appendChild(code);
    } else if (m[4] !== undefined) {
      parent.appendChild(imageTile(m[5], m[4]));
    } else if (m[6] !== undefined && m[7] !== undefined) {
      const a = document.createElement('a');
      a.href = m[7];
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = m[6];
      parent.appendChild(a);
    } else if (m[8] !== undefined) {
      const a = document.createElement('a');
      a.href = m[8];
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = m[8];
      parent.appendChild(a);
    }
    lastIdx = tokenRe.lastIndex;
  }
  if (lastIdx < text.length) {
    parent.appendChild(document.createTextNode(text.slice(lastIdx)));
  }
}

export function renderMarkdown(rawText) {
  const wrap = document.createElement('div');
  wrap.className = 'md-body';
  const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // 围栏代码块
    if (trimmed.startsWith('```')) {
      const codeLines = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.textContent = codeLines.join('\n');
      pre.appendChild(code);
      wrap.appendChild(pre);
      continue;
    }

    // 标题
    const hMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      const tag = hMatch[1].length === 1 ? 'h3' : (hMatch[1].length === 2 ? 'h4' : 'h5');
      const el = document.createElement(tag);
      appendInline(el, hMatch[2]);
      wrap.appendChild(el);
      i++;
      continue;
    }

    // 引用块
    if (trimmed.startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const bq = document.createElement('blockquote');
      quoteLines.forEach((ql, idx) => {
        if (idx > 0) bq.appendChild(document.createElement('br'));
        appendInline(bq, ql);
      });
      wrap.appendChild(bq);
      continue;
    }

    // 无序列表
    if (/^[-*•]\s+/.test(trimmed)) {
      const ul = document.createElement('ul');
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        const li = document.createElement('li');
        appendInline(li, lines[i].trim().replace(/^[-*•]\s+/, ''));
        ul.appendChild(li);
        i++;
      }
      wrap.appendChild(ul);
      continue;
    }

    // 有序列表
    if (/^\d+[.)、]\s+/.test(trimmed)) {
      const ol = document.createElement('ol');
      while (i < lines.length && /^\d+[.)、]\s+/.test(lines[i].trim())) {
        const li = document.createElement('li');
        appendInline(li, lines[i].trim().replace(/^\d+[.)、]\s+/, ''));
        ol.appendChild(li);
        i++;
      }
      wrap.appendChild(ol);
      continue;
    }

    // 普通段落（连续非空非块级行合并）
    const p = document.createElement('p');
    let first = true;
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (!cur || cur.startsWith('```') || cur.startsWith('>') || /^(#{1,3})\s+/.test(cur) || /^[-*•]\s+/.test(cur) || /^\d+[.)、]\s+/.test(cur)) {
        break;
      }
      if (!first) p.appendChild(document.createElement('br'));
      appendInline(p, lines[i]);
      first = false;
      i++;
    }
    wrap.appendChild(p);
  }

  return wrap;
}
