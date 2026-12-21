/** Picking the right installers from the GitHub releases. */

export type Os = "mac" | "windows" | "linux";

export interface Asset {
  name: string;
  size: number;
  browser_download_url: string;
}

export interface Release {
  tag_name: string;
  html_url: string;
  draft?: boolean;
  prerelease?: boolean;
  assets: Asset[];
}

export interface Download {
  os: Os;
  /** File kind shown to people: dmg, setup.exe, deb… */
  kind: string;
  url: string;
  size: number;
  version: string;
}

/** Installers people download, in the order shown; update archives are left out. */
const KINDS: { os: Os; kind: string; test: RegExp }[] = [
  { os: "mac", kind: "dmg", test: /\.dmg$/i },
  { os: "windows", kind: "setup.exe", test: /-setup\.exe$/i },
  { os: "linux", kind: "deb", test: /\.deb$/i },
  { os: "linux", kind: "rpm", test: /\.rpm$/i },
  { os: "linux", kind: "AppImage", test: /\.AppImage$/ },
];

/**
 * For each kind, the newest release that has it: systems build at their own
 * pace, so a fresh release may lack a file the one before it offers.
 */
export function downloads(releases: Release[]): Download[] {
  const published = releases.filter((r) => !r.draft && !r.prerelease);
  return KINDS.flatMap(({ os, kind, test }) => {
    for (const release of published) {
      const asset = release.assets.find((a) => test.test(a.name));
      if (asset) {
        const { browser_download_url: url, size } = asset;
        return [{ os, kind, url, size, version: version(release) }];
      }
    }
    return [];
  });
}

/** "v1.0.0" → "1.0.0" */
export const version = (release: Release) => release.tag_name.replace(/^v/, "");

/** The visitor's system, from what the browser tells; null on phones and unknowns. */
export function detectOs(userAgent: string, platform = ""): Os | null {
  const s = `${platform} ${userAgent}`;
  if (/iPhone|iPad|Android/i.test(s)) return null;
  if (/Mac/i.test(s)) return "mac";
  if (/Win/i.test(s)) return "windows";
  if (/Linux|X11|CrOS/i.test(s)) return "linux";
  return null;
}

/** "4,9 МБ" or "4.9 MB" */
export function megabytes(bytes: number, locale: string): string {
  const mb = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "megabyte",
    maximumFractionDigits: 1,
  });
  return mb.format(bytes / 1_000_000);
}
