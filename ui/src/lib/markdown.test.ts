import { describe, expect, it } from "vitest";
import { renderMarkdown, renderMarkdownInline } from "./markdown";

describe("renderMarkdown", () => {
  it("renders emphasis, lists and Russian quotes", () => {
    const html = renderMarkdown('**АТФ** — "энергия"\n\n- раз\n- два');
    expect(html).toContain("<strong>АТФ</strong>");
    expect(html).toContain("«энергия»");
    expect(html).toContain("<li>раз</li>");
  });

  it("keeps letters in brackets as written", () => {
    expect(renderMarkdownInline("(a) кость, (b) мышца, (c) нерв")).toBe(
      "(a) кость, (b) мышца, (c) нерв",
    );
    expect(renderMarkdownInline("(R) и (tm)")).toBe("(R) и (tm)");
    expect(renderMarkdownInline("a -- b... +-5")).toBe("a – b… ±5");
  });

  it("renders inline and block formulas with KaTeX", () => {
    expect(renderMarkdownInline("Площадь $\\pi r^2$")).toContain('class="katex"');
    const block = renderMarkdown("$$\nE = mc^2\n$$");
    expect(block).toContain('<div class="math">');
    expect(block).toContain("katex-display");
    expect(renderMarkdown("$$a+b$$")).toContain("katex-display");
  });

  it("leaves prices and lone dollars as text", () => {
    expect(renderMarkdownInline("от $5 до $10")).toBe("от $5 до $10");
    expect(renderMarkdownInline("$ 5 $")).toBe("$ 5 $");
    expect(renderMarkdownInline("один $")).toBe("один $");
    expect(renderMarkdownInline("$$")).toBe("$$");
    expect(renderMarkdown("$$\nне закрыто")).not.toContain("katex");
  });

  it("supports escaped dollars inside a formula", () => {
    expect(renderMarkdownInline("$a\\$b$")).toContain("katex");
  });

  it("never lets material run code or navigate", () => {
    const html = renderMarkdown('<img src=x onerror="alert(1)"> <script>alert(1)</script>');
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;");

    const links = renderMarkdown("[нажми](javascript:alert(1)) <https://example.com> ![](a.png)");
    expect(links).not.toMatch(/<a[\s>]/);
    expect(links).not.toContain("<img");

    const tex = renderMarkdownInline("$\\href{javascript:alert(1)}{x}$");
    expect(tex).not.toMatch(/<a[\s>]/);
    expect(tex).not.toContain('href="javascript');
  });

  it("shows broken TeX instead of throwing", () => {
    expect(() => renderMarkdownInline("$\\frac{1}$")).not.toThrow();
  });

  it("shows pictures from the app's store only", () => {
    const name = `${"ab".repeat(32)}.png`;
    const url = (n: string) => `media://localhost/${n}`;
    const html = renderMarkdown(`Сердце: ![Разрез "<b>"](media:${name})`, url);
    expect(html).toContain(
      `<img class="picture" src="media://localhost/${name}" alt="Разрез &quot;&lt;b&gt;&quot;" loading="lazy" decoding="async">`,
    );
    expect(renderMarkdownInline(`![](media:${name})`, url)).toContain("<img");

    const outside = renderMarkdown("![трекер](https://evil.example/pixel.png)", url);
    expect(outside).not.toContain("<img");
    expect(outside).toContain('<span class="picture-missing">Картинка: трекер</span>');
    expect(renderMarkdown("![](media:../engram.db)", url)).toContain(">Картинка</span>");
    expect(renderMarkdown(`![](media:${name})`)).not.toContain("<img");
    expect(renderMarkdown(`![x](media:${name})`, () => "")).not.toContain("<img");
  });
});
