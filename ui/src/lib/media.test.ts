import { describe, expect, it } from "vitest";
import { GIF, PNG, pngFile } from "../test/pictures";
import { insertAtCaret, isMediaName, pictureFiles, pictureMarkdown, sniffMedia } from "./media";

const HASH = "0123456789abcdef".repeat(4);

describe("media", () => {
  it("reads the format from the bytes, like the core", () => {
    expect(sniffMedia(PNG)).toBe("png");
    expect(sniffMedia(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpeg");
    expect(sniffMedia(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8"))).toBe("webp");
    expect(sniffMedia(GIF)).toBe("gif");
    expect(sniffMedia(new TextEncoder().encode("GIF87a"))).toBe("gif");
    expect(sniffMedia(new TextEncoder().encode("GIF88a"))).toBeNull();
    expect(sniffMedia(new TextEncoder().encode("<svg onload=x>"))).toBeNull();
    expect(sniffMedia(new Uint8Array())).toBeNull();
  });

  it("knows a stored picture's name", () => {
    expect(isMediaName(`${HASH}.png`)).toBe(true);
    expect(isMediaName(`${HASH}.svg`)).toBe(false);
    expect(isMediaName("heart.png")).toBe(false);
    expect(isMediaName(`../${HASH}.png`)).toBe(false);
  });

  it("writes Markdown for a picture", () => {
    expect(pictureMarkdown("a.png")).toBe("![](media:a.png)");
    expect(pictureMarkdown("a.png", "Сердце [разрез]")).toBe("![Сердце разрез](media:a.png)");
  });

  it("keeps only picture files", () => {
    const text = new File(["x"], "notes.txt", { type: "text/plain" });
    const data = { files: [pngFile(), text] } as unknown as DataTransfer;
    expect(pictureFiles(data).map((f) => f.name)).toEqual(["heart.png"]);
    expect(pictureFiles(null)).toEqual([]);
  });

  it("types into a field at the caret, spacing it from the word before", () => {
    const area = document.createElement("textarea");
    const seen: string[] = [];
    area.addEventListener("input", () => seen.push(area.value));
    area.value = "Сердце и лёгкие";
    area.setSelectionRange(6, 6);
    insertAtCaret(area, "![](media:a.png)");
    expect(area.value).toBe("Сердце ![](media:a.png) и лёгкие");
    expect(seen).toEqual([area.value]);
    expect(area.selectionStart).toBe(23);

    const input = document.createElement("input");
    insertAtCaret(input, "X");
    expect(input.value).toBe("X");
  });
});
