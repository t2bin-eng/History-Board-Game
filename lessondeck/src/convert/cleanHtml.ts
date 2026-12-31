// 마크다운에서 나온 HTML에서 글과 모양만 남긴다 (v0.82): 스크립트·바깥 주소·속성은 버린다

const KEEP = new Set(
  "P H1 H2 H3 H4 H5 H6 UL OL LI BLOCKQUOTE PRE CODE TABLE THEAD TBODY TR TD TH EM STRONG B I U S DEL INS SUB SUP BR HR A SPAN DIV MARK KBD SMALL DL DT DD DETAILS SUMMARY FIGURE FIGCAPTION RUBY RT RP".split(" "),
);
/** 안의 글까지 버리는 것 */
const DROP = new Set("SCRIPT STYLE IFRAME OBJECT EMBED TEMPLATE NOSCRIPT SVG MATH LINK META TITLE FORM SELECT TEXTAREA BUTTON AUDIO VIDEO CANVAS".split(" "));

export function cleanHtml(html: string, into: Document): DocumentFragment {
  // 이렇게 읽은 문서에서는 스크립트도 그림 불러오기도 일어나지 않는다
  const source = new DOMParser().parseFromString(html, "text/html").body;
  const out = into.createDocumentFragment();
  copy(source, out, into);
  return out;
}

function copy(from: Node, to: Node, doc: Document): void {
  for (const n of from.childNodes) {
    if (n.nodeType === 3) to.appendChild(doc.createTextNode(n.nodeValue ?? ""));
    if (n.nodeType !== 1) continue;
    const e = n as Element;
    const tag = e.tagName.toUpperCase();
    if (DROP.has(tag)) continue;
    if (tag === "INPUT") {
      if (e.getAttribute("type") === "checkbox") to.appendChild(doc.createTextNode(e.hasAttribute("checked") ? "☑ " : "☐ "));
      continue;
    }
    if (tag === "IMG") {
      const src = e.getAttribute("src") ?? "";
      if (/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(src)) {
        const img = doc.createElement("img");
        img.src = src;
        to.appendChild(img);
      } else if (e.getAttribute("alt")) to.appendChild(doc.createTextNode(`[그림: ${e.getAttribute("alt")}]`));
      continue;
    }
    if (!KEEP.has(tag)) {
      copy(e, to, doc);
      continue;
    }
    const c = doc.createElement(tag === "DETAILS" || tag === "SUMMARY" ? "div" : tag.toLowerCase());
    for (const a of ["align", "colspan", "rowspan", "start"]) {
      const v = e.getAttribute(a);
      if (v && /^[\w-]{1,10}$/.test(v)) c.setAttribute(a, v);
    }
    copy(e, c, doc);
    to.appendChild(c);
  }
}
