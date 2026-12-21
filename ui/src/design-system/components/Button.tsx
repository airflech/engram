import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Kbd } from "./Kbd";
import s from "./Button.module.css";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** `ink` for the one main action on a screen, `graphite` for the next most important, `quiet` for the rest, `danger` to confirm a deletion. */
  variant?: "ink" | "graphite" | "quiet" | "danger";
  /** Keyboard shortcut shown inside the button, e.g. "Enter". */
  shortcut?: string;
  children: ReactNode;
}

export function Button({
  variant = "ink",
  shortcut,
  children,
  className,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={[s.button, s[variant], className].filter(Boolean).join(" ")}
      aria-keyshortcuts={shortcut}
      {...rest}
    >
      {children}
      {shortcut && <Kbd onInk={variant !== "quiet"}>{shortcut}</Kbd>}
    </button>
  );
}
