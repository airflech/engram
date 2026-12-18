import type { InputHTMLAttributes, ReactNode } from "react";
import s from "./Checkbox.module.css";

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  children: ReactNode;
}

export function Checkbox({ children, className, ...rest }: CheckboxProps) {
  return (
    <label className={[s.root, className].filter(Boolean).join(" ")}>
      <input type="checkbox" className={s.input} {...rest} />
      <span>{children}</span>
    </label>
  );
}
