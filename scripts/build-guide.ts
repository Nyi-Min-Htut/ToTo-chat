import { marked, Renderer } from "marked";
const markdown = await Bun.file(new URL("../flow.md", import.meta.url)).text();
const escape = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const anchor = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^\w\- ]/g, "")
    .replaceAll(" ", "-");
const headings = [...markdown.matchAll(/^## (\d+)\. (.+)$/gm)].map((match) => ({
  number: match[1]!,
  name: match[2]!,
  id: anchor(`${match[1]}. ${match[2]}`),
}));
const renderer = new Renderer();
renderer.heading = function ({ tokens, depth, text }) {
  return `<h${depth} id="${anchor(text)}">${this.parser.parseInline(tokens)}</h${depth}>`;
};
const body = await marked.parse(
  markdown
    .replace(/^# .+\n/, "")
    .replace(/## Contents\n[\s\S]*?(?=## 1\.)/, ""),
  { renderer },
);
const sections = body
  .replaceAll(
    'href="README.md"',
    'href="#2-start-the-application" title="See repository README.md for more setup details"',
  )
  .split(/(?=<h2 id="\d+-)/)
  .map((section, index) =>
    index
      ? `<section class="guide-section">${section}</section>`
      : `<div class="guide-intro">${section}</div>`,
  )
  .join("\n");
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#f9f8f4"><meta name="description" content="Everything you need to know about Gather: a complete, practical guide to conversations, features, and testing."><title>The Gather guide — Every little detail.</title><link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='10' fill='%23355c43'/%3E%3Cpath d='M9 10h14v10H14l-5 4z' stroke='%23f8faef' stroke-width='1.5' fill='none'/%3E%3C/svg%3E"><link rel="stylesheet" href="/fonts/google-sans-flex.css"><script defer src="/guide.js"></script>
<style>
:root{font-family:"Google Sans Flex",ui-sans-serif,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;--paper:#f9f8f4;--surface:#fffefa;--soft:#f0f1e9;--text:#293b31;--muted:#6c796b;--line:#e2e5db;--accent:#355c43;--bubble:#e5ecdf;color:var(--text);background:var(--paper);font-size:14px}.dark{--paper:#18221c;--surface:#1e2b23;--soft:#26342a;--text:#e8ecdf;--muted:#a2ad9d;--line:#354438;--accent:#bfd4a9;--bubble:#354b35}*{box-sizing:border-box}body{margin:0}html{scroll-behavior:smooth;scroll-padding-top:95px}a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline;text-underline-offset:4px}button,input{font:inherit}button{cursor:pointer}a,button,input,summary{outline-offset:4px}a:focus-visible,button:focus-visible,input:focus-visible,summary:focus-visible{outline:2px solid var(--accent)}.topbar{height:76px;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;padding-inline:40px;background:var(--paper);position:sticky;top:0;z-index:5}.brand{font-size:26px;font-weight:650;letter-spacing:-1.4px;color:var(--text);display:flex;align-items:center;gap:12px}.brand:hover{text-decoration:none}.brand span{font-size:8px;letter-spacing:1.7px;font-weight:500;color:var(--muted);border-left:1px solid var(--line);padding-left:15px}.top-actions{display:flex;gap:24px;align-items:center}.top-actions a{font-size:11px}.open-app{padding:11px 16px;background:var(--accent);color:var(--paper);border-radius:7px}.theme{border:1px solid var(--line);color:var(--muted);background:transparent;border-radius:7px;padding:8px 10px;font-size:11px}.layout{max-width:1450px;margin:auto;display:grid;grid-template-columns:265px minmax(0,1fr)}.sidebar{position:sticky;top:76px;height:calc(100dvh - 76px);overflow:auto;padding:35px 22px 30px 32px;border-right:1px solid var(--line);scrollbar-width:thin}.sidebar-label{font-size:8px;letter-spacing:1.7px;color:var(--muted);font-weight:600;display:block;margin-bottom:18px}.search-label{font-size:10px;display:block;color:var(--muted);margin-bottom:7px}.sidebar input{width:100%;padding:11px 12px;border:1px solid var(--line);background:var(--surface);color:var(--text);border-radius:7px;font-size:11px;margin-bottom:24px}.sidebar nav{display:flex;flex-direction:column;gap:4px}.toc-link{display:flex;gap:11px;color:var(--muted);padding:9px 10px;border-radius:6px;font-size:10px;line-height:1.55}.toc-link span{font-size:8px;opacity:.7;min-width:13px;line-height:2}.toc-link:hover{background:var(--soft);color:var(--text);text-decoration:none}.toc-link.active{color:var(--accent);background:var(--bubble)}.sidebar-foot{margin:25px 10px 0;font-size:9px;line-height:1.8;color:var(--muted);padding-top:20px;border-top:1px solid var(--line)}main{padding:62px clamp(25px,5vw,85px) 55px;min-width:0}.eyebrow{font-size:8px;letter-spacing:1.8px;color:var(--muted);font-weight:600}.guide-hero h1{font-family:inherit;font-weight:400;font-size:clamp(38px,4vw,59px);line-height:1.08;letter-spacing:-2px;margin:20px 0}.guide-hero h1 em{color:var(--muted)}.guide-hero>p{font-size:13px;line-height:1.9;color:var(--muted);max-width:540px}.quick-links{display:flex;gap:9px;flex-wrap:wrap;margin:26px 0 35px}.quick-links a{font-size:10px;border:1px solid var(--line);padding:10px 13px;border-radius:6px;background:var(--surface);color:var(--text)}.quick-links a:hover{background:var(--bubble);text-decoration:none}.guide-summary{display:grid;grid-template-columns:repeat(3,1fr);border-block:1px solid var(--line);margin-block:35px 24px}.guide-summary div{padding:19px 14px;border-left:1px solid var(--line)}.guide-summary div:first-child{padding-left:0;border:0}.guide-summary strong{display:block;font-weight:500;font-size:12px;margin-bottom:6px}.guide-summary span{font-size:9px;color:var(--muted)}.guide-intro{font-size:11px;line-height:1.8;color:var(--muted)}.guide-intro>blockquote{margin:14px 0}.guide-section{border-top:1px solid var(--line);margin-top:50px;padding-top:17px;scroll-margin-top:94px}.guide-section h2{font-family:inherit;font-size:29px;letter-spacing:-.8px;line-height:1.25;font-weight:400;margin:17px 0 25px}.guide-section h3{font-size:15px;font-weight:550;letter-spacing:-.3px;line-height:1.5;margin:32px 0 15px}.guide-section h4{font-size:13px;margin:25px 0 13px}.guide-section p,.guide-section li{font-size:12px;line-height:1.95}.guide-section p{margin:14px 0}.guide-section ul,.guide-section ol{padding-left:23px;margin-block:17px}.guide-section li{padding-left:4px;margin:7px 0}.guide-section li::marker{color:var(--muted)}.guide-section strong{font-weight:600}.guide-section>blockquote{border-left:2px solid var(--accent);padding:8px 18px;margin:20px 0;background:var(--soft);border-radius:0 7px 7px 0}.guide-section p code,.guide-section li code,.guide-section td code,.guide-intro code{background:var(--soft);border:1px solid var(--line);border-radius:4px;padding:2px 4px;font-size:.9em;overflow-wrap:anywhere}pre{position:relative;background:var(--soft);border:1px solid var(--line);border-radius:9px;padding:24px 18px 18px;overflow:auto;font-size:10px;line-height:1.9;margin:20px 0;color:var(--text);tab-size:2}pre code{font-family:'SFMono-Regular',Consolas,monospace}.copy{position:absolute;top:5px;right:6px;padding:4px 8px;border:1px solid var(--line);border-radius:4px;font-size:8px;color:var(--muted);background:var(--surface)}.copy:hover{color:var(--accent)}.table-wrap{max-width:100%;overflow:auto;margin:22px 0;border:1px solid var(--line);border-radius:8px;scrollbar-width:thin}table{border-collapse:collapse;width:100%;min-width:510px;font-size:10px;line-height:1.75;text-align:left}th{background:var(--soft);font-weight:600;font-size:9px;letter-spacing:.15px}th,td{padding:12px 13px;border-bottom:1px solid var(--line);vertical-align:top}td{color:var(--muted)}tr:last-child td{border-bottom:0}td:first-child{color:var(--text)}tbody tr:hover{background:var(--surface)}.guide-footer{border-top:1px solid var(--line);margin-top:60px;padding-top:25px;display:flex;align-items:center;justify-content:space-between;gap:20px;color:var(--muted);font-size:10px}.no-results{display:none;background:var(--soft);border:1px solid var(--line);border-radius:9px;padding:25px;margin-top:25px}.no-results h2{font-family:inherit;font-weight:400;font-size:25px;margin:0 0 10px}.no-results p{font-size:12px;color:var(--muted)}[hidden]{display:none!important}.mobile-nav{display:none}::selection{background:var(--bubble)}
@media(max-width:1000px){.layout{grid-template-columns:225px minmax(0,1fr)}.sidebar{padding-inline:18px}.topbar{padding-inline:25px}main{padding-inline:30px}.toc-link{font-size:9px}.guide-summary strong{font-size:10px}.guide-summary span{font-size:8px}}
@media(max-width:700px){html{scroll-padding-top:80px}.topbar{height:67px;padding-inline:20px}.brand{font-size:24px;gap:10px}.brand span{font-size:7px;padding-left:10px;letter-spacing:1px}.top-actions{gap:9px}.top-actions>a:first-of-type{display:none}.open-app{padding:9px 12px;font-size:10px!important}.theme{font-size:9px;padding:8px}.layout{display:block}.sidebar{display:none}.mobile-nav{display:block;margin:24px 0;background:var(--surface);border:1px solid var(--line);padding:13px;border-radius:7px;font-size:11px}.mobile-nav summary{cursor:pointer;list-style:none;display:flex;justify-content:space-between}.mobile-nav summary::after{content:'+'}.mobile-nav[open] summary::after{content:'−'}.mobile-nav nav{display:flex;flex-direction:column;padding-top:12px}.mobile-nav a{padding:9px 3px;font-size:10px;color:var(--muted)}main{padding:40px 20px}.guide-hero h1{font-size:43px;letter-spacing:-1.5px}.guide-hero>p{font-size:12px}.quick-links{gap:6px;margin-top:23px}.quick-links a{font-size:9px;padding:9px 10px}.guide-summary{margin-block:27px 20px}.guide-summary div{padding:16px 9px}.guide-summary strong{font-size:10px;line-height:1.5}.guide-summary span{font-size:8px;line-height:1.7;display:block}.guide-intro{font-size:10px}.guide-section{margin-top:37px}.guide-section h2{font-size:26px;line-height:1.25;overflow-wrap:anywhere}.guide-section h3{font-size:14px;margin-top:27px}.guide-section p,.guide-section li{font-size:12px}.guide-footer{font-size:9px;align-items:flex-start;line-height:1.9}.guide-footer>a{white-space:nowrap}pre{font-size:9px;padding:25px 13px 15px}.table-wrap{margin-inline:0}table{font-size:9px}.guide-section{scroll-margin-top:80px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
:root{font-size:100%}
.guide-hero>p,.guide-intro,.guide-section p,.guide-section li{font-size:1rem;line-height:1.6}
.toc-link,.search-label,.top-actions a,.theme,.quick-links a,.guide-section table{font-size:.875rem}
.sidebar input{font-size:1rem;min-height:48px}
.theme,.quick-links a{min-height:44px;display:inline-flex;align-items:center}
.guide-summary strong{font-size:1rem}
.guide-summary span,.sidebar-foot,.guide-footer,pre{font-size:.8125rem}
@media(max-width:700px){.guide-summary{grid-template-columns:1fr}.guide-summary div{border:0;padding:8px 0}}
</style></head><body>
<header class="topbar"><a class="brand" href="/">gather.<span>THE FIELD GUIDE</span></a><div class="top-actions"><button class="theme" id="theme" aria-label="Toggle color theme">Light / dark</button><a href="/">Back to the beginning ↗</a><a class="open-app" href="/app">Open Gather ↗</a></div></header>
<div class="layout"><aside class="sidebar"><span class="sidebar-label">A LITTLE GUIDANCE</span><label class="search-label" for="search">Find a topic</label><input id="search" type="search" placeholder="Try “message” or “blocking”…" autocomplete="off"><nav aria-label="Guide chapters">${headings.map((h) => `<a class="toc-link" href="#${h.id}"><span>${h.number.padStart(2, "0")}</span>${escape(h.name)}</a>`).join("")}</nav><div class="sidebar-foot">The whole picture.<br>What you can do, how it works,<br>and what comes next.</div></aside>
<main id="main"><header class="guide-hero"><span class="eyebrow">EVERY LITTLE DETAIL, IN ONE PLACE</span><h1>A little guidance.<br><em>A clearer picture.</em></h1><p>From your first hello to the details behind it. A practical guide to what Gather does today, with exact steps and examples you can try.</p><div class="quick-links"><a href="#2-start-the-application">Get set up ↗</a><a href="#3-register-and-sign-in">Your first conversation ↗</a><a href="#1-feature-map">Explore every feature ↗</a></div><div class="guide-summary"><div><strong>Start with the app.</strong><span>Click-by-click browser workflows</span></div><div><strong>Go a little deeper.</strong><span>Runnable API & WebSocket examples</span></div><div><strong>Know where things stand.</strong><span>Current features and clear limits</span></div></div></header>
<details class="mobile-nav"><summary>Explore the 16 chapters</summary><nav>${headings.map((h) => `<a href="#${h.id}">${h.number}. ${escape(h.name)}</a>`).join("")}</nav></details><div class="no-results" role="status"><h2>No chapters found.</h2><p>Try a broader word, or clear your search.</p></div><article>${sections}</article><footer class="guide-footer"><span>Gather · A quieter place to keep in touch.<br>Generated from flow.md — the source of this guide.</span><a href="#main">Back to the top ↑</a></footer></main></div>
</body></html>`;
await Bun.write(
  new URL("../apps/web/public/guide.html", import.meta.url),
  html,
);
console.log(
  `Generated guide.html with ${headings.length} chapters from flow.md`,
);
