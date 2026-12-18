import katex from "katex";
import MarkdownIt, { type StateBlock, type StateInline } from "markdown-it";

/**
 * Markdown for study material, with formulas: `$x^2$` inline and `$$…$$`
 * as a block.
 *
 * Material may come from imported packs written by an AI, so nothing in it
 * may run or navigate: raw HTML is escaped, links and images are not
 * rendered (they would take the app window away), and KaTeX runs untrusted.
 */
const md = new MarkdownIt("default", {
  html: false,
  linkify: false,
  typographer: true,
  breaks: true,
  quotes: "«»„“",
});
md.disable(["link", "image", "autolink", "html_inline", "html_block", "reference"], true);

function tex(source: string, displayMode: boolean): string {
  return katex.renderToString(source, {
    displayMode,
    throwOnError: false,
    trust: false,
    strict: "ignore",
    output: "htmlAndMathml",
    maxExpand: 500,
  });
}

const DOLLAR = 0x24;

/** `$…$`: no space just inside the dollars, and no digit right after the closing one, so "$5 and $10" stays text. */
function inlineMath(state: StateInline, silent: boolean): boolean {
  const { src, pos, posMax } = state;
  if (src.charCodeAt(pos) !== DOLLAR || src.charCodeAt(pos + 1) === DOLLAR) return false;
  const first = src[pos + 1];
  if (first === undefined || /\s/.test(first)) return false;
  let end = pos + 1;
  while ((end = src.indexOf("$", end)) !== -1 && end < posMax) {
    if (src[end - 1] === "\\") {
      end += 1;
      continue;
    }
    if (/\s/.test(src[end - 1] ?? "") || /\d/.test(src[end + 1] ?? "")) return false;
    if (!silent) {
      const token = state.push("math_inline", "math", 0);
      token.content = src.slice(pos + 1, end);
    }
    state.pos = end + 1;
    return true;
  }
  return false;
}

/** `$$` on its own line (or `$$…$$` on one line) as a display formula. */
function blockMath(
  state: StateBlock,
  startLine: number,
  endLine: number,
  silent: boolean,
): boolean {
  const lineText = (line: number) =>
    state.src.slice((state.bMarks[line] ?? 0) + (state.tShift[line] ?? 0), state.eMarks[line]);
  const first = lineText(startLine);
  if (!first.startsWith("$$")) return false;
  if (silent) return true;
  let content: string;
  let last = startLine;
  const rest = first.slice(2);
  if (rest.trimEnd().endsWith("$$") && rest.trim().length > 2) {
    content = rest.trimEnd().slice(0, -2);
  } else {
    const lines = [rest];
    let closed = false;
    while (++last < endLine) {
      const text = lineText(last);
      if (text.trimEnd().endsWith("$$")) {
        lines.push(text.trimEnd().slice(0, -2));
        closed = true;
        break;
      }
      lines.push(text);
    }
    if (!closed) return false;
    content = lines.join("\n");
  }
  state.line = last + 1;
  const token = state.push("math_block", "math", 0);
  token.block = true;
  token.content = content.trim();
  token.map = [startLine, state.line];
  return true;
}

md.inline.ruler.after("escape", "math_inline", inlineMath);
md.block.ruler.before("fence", "math_block", blockMath, {
  alt: ["paragraph", "blockquote", "list"],
});
md.renderer.rules.math_inline = (tokens, i) => tex(tokens[i]?.content ?? "", false);
md.renderer.rules.math_block = (tokens, i) =>
  `<div class="math">${tex(tokens[i]?.content ?? "", true)}</div>\n`;

/** Render material to HTML that is safe to insert. */
export function renderMarkdown(source: string): string {
  return md.render(source);
}

/** Render one line (a prompt, an option) without wrapping paragraphs. */
export function renderMarkdownInline(source: string): string {
  return md.renderInline(source);
}
