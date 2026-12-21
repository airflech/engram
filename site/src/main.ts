import "./site.css";
import { blend } from "../../ui/src/design-system/color";
import { palettes, type ThemeName } from "../../ui/src/design-system/palette";
import { detectOs, downloads, megabytes, type Os, type Release } from "./release";
import { learn, recallNow, review, type Memory } from "./trace";

const lang = document.documentElement.lang || "ru";
const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);

// Theme follows the system, like the app.
const scheme = matchMedia("(prefers-color-scheme: dark)");
const theme = (): ThemeName => (scheme.matches ? "dark" : "light");
const applyTheme = () => (document.documentElement.dataset.theme = theme());
applyTheme();
scheme.addEventListener("change", applyTheme);

// The fading headline.
const headline = $("[data-fade]");
const readout = $("[data-recall]");
const history = $("[data-history]");
let memory: Memory = learn(Date.now());

const seconds = (s: number) => {
  const minutes = s >= 90;
  return new Intl.NumberFormat(lang, {
    style: "unit",
    unit: minutes ? "minute" : "second",
    unitDisplay: "short",
    maximumFractionDigits: 0,
  }).format(minutes ? s / 60 : s);
};

function paint() {
  const r = recallNow(memory, Date.now());
  const p = palettes[theme()];
  if (headline) headline.style.color = blend(p.ink, p.inkFaded, r);
  if (readout) {
    readout.textContent = (readout.dataset.label ?? "{p}").replace(
      "{p}",
      `${Math.round(r * 100)}%`,
    );
  }
}

function drawHistory() {
  if (!history) return;
  const longest = Math.max(...memory.history);
  history.replaceChildren(
    ...memory.history.map((s) => {
      const li = document.createElement("li");
      li.style.setProperty("--hold", String(Math.log1p(s) / Math.log1p(longest)));
      li.textContent = seconds(s);
      return li;
    }),
  );
}

$("[data-review]")?.addEventListener("click", () => {
  memory = review(memory, Date.now());
  drawHistory();
  paint();
});

drawHistory();
paint();
let timer = window.setInterval(paint, 250);
document.addEventListener("visibilitychange", () => {
  window.clearInterval(timer);
  if (!document.hidden) timer = window.setInterval(paint, 250);
});

// Downloads from the newest releases; the page links to the releases list until it answers.
const table = $<HTMLTableElement>("[data-downloads]");
const primary = $<HTMLAnchorElement>("[data-primary]");
const os = detectOs(navigator.userAgent, navigator.platform);
const byVersion = new Intl.Collator("en", { numeric: true }).compare;
const osName = (o: Os) => table?.dataset[o] ?? o;

if (primary && os) primary.textContent = primary.dataset[os] ?? primary.textContent;

async function loadReleases() {
  const res = await fetch("https://api.github.com/repos/airflech/engram/releases?per_page=10", {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as Release[];
}

loadReleases()
  .then((releases) => {
    if (!releases.length) {
      $("[data-soon]")?.removeAttribute("hidden");
      return;
    }
    const rows = downloads(releases);
    if (!rows.length) throw new Error("no installers");
    const newest =
      rows
        .map((d) => d.version)
        .sort(byVersion)
        .at(-1) ?? "";
    const body = table?.tBodies[0];
    body?.replaceChildren(
      ...rows.map((d) => {
        const tr = document.createElement("tr");
        const name = document.createElement("td");
        name.textContent = osName(d.os);
        const file = document.createElement("td");
        const a = document.createElement("a");
        a.href = d.url;
        a.textContent = d.version === newest ? d.kind : `${d.kind} ${d.version}`;
        file.append(a);
        const size = document.createElement("td");
        size.textContent = megabytes(d.size, lang);
        tr.append(name, file, size);
        return tr;
      }),
    );
    const mine = rows.find((d) => d.os === os);
    if (primary && mine) primary.href = mine.url;
    const v = $("[data-version]");
    if (v) v.textContent = (v.dataset.label ?? "{v}").replace("{v}", mine?.version ?? newest);
  })
  .catch(() => {
    $("[data-no-release]")?.removeAttribute("hidden");
  });
