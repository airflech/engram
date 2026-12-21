import { isTauri } from "@tauri-apps/api/core";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./design-system/tokens.css";
import { sampleLibrary } from "./fixtures/library";
import { api } from "./lib/api";
import { createMemoryBackend } from "./lib/memoryBackend";
import { savedTheme, showTheme } from "./lib/theme";
import { defaultUpdater } from "./lib/updates";
import { defaultZoomer } from "./lib/zoom";
import { sampleLibraryEn } from "./fixtures/library.en";
import { LOCALES, preferredLocale } from "./i18n";

showTheme(savedTheme());

const root = document.getElementById("root");
if (!root) throw new Error("#root element is missing from index.html");

// In the desktop app the core answers; in a plain browser (UI development) demo data does.
const desktop = isTauri();
// The website opens the demo with ?lang=en or ?lang=ru to match its page.
const asked = new URLSearchParams(location.search).get("lang");
const pageLocale = LOCALES.find((l) => l.value === asked)?.value;
const locale = desktop ? undefined : pageLocale;
const backend = desktop
  ? api
  : createMemoryBackend((locale ?? preferredLocale()) === "en" ? sampleLibraryEn : sampleLibrary);

const updater = defaultUpdater();
const zoomer = defaultZoomer();

createRoot(root).render(
  <StrictMode>
    <App
      backend={backend}
      demo={!desktop}
      updater={updater}
      zoomer={zoomer}
      {...(locale && { locale })}
    />
  </StrictMode>,
);
