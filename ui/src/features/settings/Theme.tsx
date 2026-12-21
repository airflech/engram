import { useState } from "react";
import { Choice } from "../../design-system/components";
import { t } from "../../i18n";
import { chooseTheme, savedTheme } from "../../lib/theme";
import s from "./Settings.module.css";

export function Theme() {
  const [theme, setTheme] = useState(savedTheme);
  return (
    <section className={s.section}>
      <div className={s.action}>
        <Choice
          label={t().settings.theme}
          options={(["system", "light", "dark"] as const).map((value) => ({
            value,
            label: t().settings.themes[value],
          }))}
          value={theme}
          onChange={(next) => {
            chooseTheme(next);
            setTheme(next);
          }}
        />
      </div>
    </section>
  );
}
