import React from "react";

// Minimal, dependency-free markdown renderer with lightweight syntax highlighting.
// Supports: headings, fenced code, lists, blockquotes, tables (| pipes), bold/italic/inline code,
// links, <details> blocks, hr. Good enough for the shipped content; escapes all HTML by default.
function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function inline(s: string) {
  let h = esc(s);
  h = h.replace(/`([^`]+)`/g, "<code>$1</code>");
  h = h.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  h = h.replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
  h = h.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  return h;
}
function highlight(code: string, lang: string) {
  const KWS = /\b(def|class|return|import|from|if|elif|else|for|while|in|not|and|or|try|except|finally|with|as|lambda|None|True|False|raise|assert|yield|pass|break|continue|global|async|await|const|let|function|export|new)\b/g;
  let h = esc(code);
  h = h.replace(/(#.*$)/gm, '<span class="tok-com">$1</span>');
  h = h.replace(/(&quot;|&#39;|"|')(?:(?!\1).)*\1/g, (m) => `<span class="tok-str">${m}</span>`);
  h = h.replace(KWS, '<span class="tok-kw">$1</span>');
  h = h.replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="tok-num">$1</span>');
  return h;
}
export function Markdown({ source }: { source: string }) {
  const lines = source.split("\n");
  const out: React.ReactNode[] = [];
  let i = 0, key = 0;
  const push = (html: string, tag = "div", props: Record<string, unknown> = {}) =>
    out.push(React.createElement(tag, { key: key++, dangerouslySetInnerHTML: { __html: html }, ...props }));
  while (i < lines.length) {
    const ln = lines[i];
    if (ln.startsWith("```")) {
      const lang = ln.slice(3).trim(); const buf: string[] = []; i++;
      while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
      i++;
      push(`<pre><code>${highlight(buf.join("\n"), lang)}</code></pre>`);
      continue;
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(ln);
    if (h) { const lv = h[1].length; push(inline(h[2]), `h${lv}`); i++; continue; }
    if (/^\s*([-*_])\1{2,}\s*$/.test(ln)) { push("<hr/>", "div"); i++; continue; }
    if (ln.startsWith("> ")) { const buf: string[] = []; while (i < lines.length && lines[i].startsWith("> ")) buf.push(lines[i++].slice(2)); push(inline(buf.join(" ")), "blockquote"); continue; }
    if (ln.includes("<details")) { const buf: string[] = []; while (i < lines.length && !/^\s*$/.test(lines[i])) buf.push(lines[i++]); push(buf.join("\n").replace(/&/g, "&amp;"), "div"); continue; }
    if (/^\s*[-*]\s+/.test(ln)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) items.push(inline(lines[i++].replace(/^\s*[-*]\s+/, "")));
      push(items.map((t) => `<li>${t}</li>`).join(""), "ul"); continue;
    }
    if (/^\s*\d+[.)]\s+/.test(ln)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(inline(lines[i++].replace(/^\s*\d+[.)]\s+/, "")));
      push(items.map((t) => `<li>${t}</li>`).join(""), "ol"); continue;
    }
    if (ln.trim().startsWith("|") && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        if (!/^[\s:|-]+$/.test(lines[i])) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      push(`<table class="border-collapse"><thead><tr>${head.map((c) => `<th class="border-b-2 border-teal px-3 py-2 text-left font-semibold">${inline(c)}</th>`).join("")}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td class="border-b border-slate-200 px-3 py-2 align-top">${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
      continue;
    }
    if (/^\s*$/.test(ln)) { i++; continue; }
    const buf: string[] = [];
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !lines[i].startsWith("#") && !lines[i].startsWith("```") && !lines[i].startsWith("> ") && !/^\s*[-*]\s+/.test(lines[i]) && !/^\s*\d+[.)]\s+/.test(lines[i])) buf.push(lines[i++]);
    push(`<p>${inline(buf.join(" "))}</p>`);
  }
  return <div className="md">{out}</div>;
}
