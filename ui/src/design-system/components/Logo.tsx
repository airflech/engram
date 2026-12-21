import s from "./Logo.module.css";

/**
 * The app's name. Its E is made of three memory traces: solid, broken and
 * almost gone; the app icon carries the same mark (src-tauri/icons/icon.svg).
 */
export function Logo() {
  return (
    <span className={s.logo} role="img" aria-label="Engram">
      <svg className={s.mark} viewBox="0 0 50 70" aria-hidden="true">
        <path d="M6.5 6.5H43.5M6.5 35H18M35.5 35H36M6.5 63.5H7M25 63.5H25.5M43 63.5H43.5" />
      </svg>
      <span aria-hidden="true">ngram</span>
    </span>
  );
}
