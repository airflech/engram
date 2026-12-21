import { describe, expect, it } from "vitest";
import { detectOs, downloads, megabytes, version, type Release } from "./release";

const asset = (name: string, size = 5_000_000) => ({
  name,
  size,
  browser_download_url: `https://example.test/${name}`,
});

const release: Release = {
  tag_name: "v1.0.0",
  html_url: "https://example.test/release",
  assets: [
    asset("engram_1.0.0_universal.dmg"),
    asset("engram_universal.app.tar.gz"),
    asset("engram_universal.app.tar.gz.sig"),
    asset("engram_1.0.0_x64-setup.exe"),
    asset("engram_1.0.0_x64-setup.exe.sig"),
    asset("engram_1.0.0_amd64.deb"),
    asset("engram-1.0.0-1.x86_64.rpm"),
    asset("engram_1.0.0_amd64.AppImage"),
    asset("engram_1.0.0_amd64.AppImage.sig"),
    asset("latest.json"),
    asset("engram-sbom.cdx.json"),
  ],
};

describe("release", () => {
  it("offers installers only, one row per kind", () => {
    expect(downloads([release]).map((d) => `${d.os}:${d.kind}`)).toEqual([
      "mac:dmg",
      "windows:setup.exe",
      "linux:deb",
      "linux:rpm",
      "linux:AppImage",
    ]);
    expect(downloads([release])[1]?.url).toBe("https://example.test/engram_1.0.0_x64-setup.exe");
  });

  it("skips kinds the release lacks", () => {
    expect(downloads([{ ...release, assets: [asset("engram_1.0.0_amd64.deb")] }])).toHaveLength(1);
  });

  it("offers the previous version while a system is still building", () => {
    const next = { ...release, tag_name: "v1.1.0", assets: [asset("Engram_1.1.0_x64-setup.exe")] };
    const found = downloads([next, release]);
    expect(found.find((d) => d.os === "windows")?.version).toBe("1.1.0");
    expect(found.find((d) => d.os === "mac")?.version).toBe("1.0.0");
  });

  it("leaves drafts and pre-releases out", () => {
    expect(
      downloads([
        { ...release, draft: true },
        { ...release, prerelease: true },
      ]),
    ).toEqual([]);
  });

  it("reads the version from the tag", () => {
    expect(version(release)).toBe("1.0.0");
  });

  it("detects desktop systems and leaves phones out", () => {
    expect(detectOs("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5)", "MacIntel")).toBe("mac");
    expect(detectOs("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Win32")).toBe("windows");
    expect(detectOs("Mozilla/5.0 (X11; Linux x86_64)", "Linux x86_64")).toBe("linux");
    expect(detectOs("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBeNull();
    expect(detectOs("Mozilla/5.0 (Linux; Android 14)")).toBeNull();
  });

  it("formats sizes for the page language", () => {
    expect(megabytes(4_920_000, "en")).toBe("4.9 MB");
    expect(megabytes(4_920_000, "ru")).toMatch(/^4,9\sМБ$/);
  });
});
