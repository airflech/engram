import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(() => cleanup());

// jsdom has <dialog> but not its modal methods.
if (
  typeof HTMLDialogElement !== "undefined" &&
  !("showModal" in HTMLDialogElement.prototype && HTMLDialogElement.prototype.showModal)
) {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
}

// jsdom has no PointerEvent; a MouseEvent with a pointer id is enough for tests.
if (typeof window.PointerEvent === "undefined") {
  class PointerEventPolyfill extends MouseEvent {
    readonly pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
    }
  }
  window.PointerEvent = PointerEventPolyfill as unknown as typeof PointerEvent;
}

// Tests read the Russian interface, whatever the machine's language.
import { saveLocale, setLocale } from "../i18n";
import { beforeEach } from "vitest";
beforeEach(() => {
  saveLocale("ru");
  setLocale("ru");
});
