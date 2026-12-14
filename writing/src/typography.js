import { $markSchema, $remark } from "@milkdown/kit/utils";

export const ARTICLE_FONTS = {
  sans: "无衬线",
  serif: "衬线",
  display: "展示",
  mono: "等宽",
  heiti: "黑体",
  songti: "宋体",
  yahei: "微软雅黑",
  kaiti: "楷体",
  "english-sans": "英文无衬线 · Arial",
  "english-serif": "英文衬线 · Times New Roman",
};

const opening = /^<span data-article-font="(sans|serif|display|mono|heiti|songti|yahei|kaiti|english-sans|english-serif)">$/;
const closing = "</span>";

function transformChildren(children, stopAtClose = false) {
  const result = [];
  for (let index = 0; index < children.length; index++) {
    const node = children[index];
    if (node.type === "html" && node.value === closing) {
      if (stopAtClose)
        return { children: result, closed: true, consumed: index + 1 };
      result.push(node);
      continue;
    }
    const match = node.type === "html" && opening.exec(node.value);
    if (match) {
      const inner = transformChildren(children.slice(index + 1), true);
      if (inner.closed) {
        const end = children[index + inner.consumed];
        result.push({
          type: "articleFont",
          font: match[1],
          children: inner.children,
          position: { start: node.position?.start, end: end?.position?.end },
        });
        index += inner.consumed;
        continue;
      }
    }
    if (node.children) {
      const nested = transformChildren(node.children);
      result.push({ ...node, children: nested.children });
    } else result.push(node);
  }
  return { children: result, closed: false, consumed: children.length };
}

export const articleFontRemark = $remark(
  "blogArticleFontRemark",
  () => () => (tree) => {
    const result = transformChildren(tree.children || []);
    tree.children = result.children;
  },
);

export const articleFontSchema = $markSchema("article_font", () => ({
  attrs: { font: { default: "sans", validate: "string" } },
  inclusive: true,
  parseDOM: [
    {
      tag: "span[data-article-font]",
      getAttrs: (dom) =>
        ARTICLE_FONTS[dom.getAttribute("data-article-font")]
          ? { font: dom.getAttribute("data-article-font") }
          : false,
    },
  ],
  toDOM: (mark) => {
    const font = ARTICLE_FONTS[mark.attrs.font] ? mark.attrs.font : "sans";
    return [
      "span",
      {
        "data-article-font": font,
        class: "article-font article-font--" + font,
      },
      0,
    ];
  },
  parseMarkdown: {
    match: (node) =>
      node.type === "articleFont" && Boolean(ARTICLE_FONTS[node.font]),
    runner: (state, node, type) => {
      state.openMark(type, { font: node.font });
      state.next(node.children);
      state.closeMark(type);
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === "article_font",
    runner: (state, mark) => {
      state.withMark(mark, "articleFont", undefined, {
        font: ARTICLE_FONTS[mark.attrs.font] ? mark.attrs.font : "sans",
      });
    },
  },
}));
