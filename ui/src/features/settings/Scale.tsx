import { Choice } from "../../design-system/components";
import { t } from "../../i18n";
import { LEVELS, useZoom } from "../../lib/zoom";
import s from "./Settings.module.css";

export function Scale() {
  const zoom = useZoom();
  if (!zoom) return null;
  const options = [
    { value: "auto", label: t().settings.scaleAuto },
    ...LEVELS.map((l) => ({ value: String(l), label: `${Math.round(l * 100)}%` })),
  ];
  return (
    <section className={s.section}>
      <div className={s.action}>
        <Choice
          label={t().settings.scale}
          options={options}
          value={String(zoom.choice)}
          onChange={(v) => zoom.change(LEVELS.find((l) => String(l) === v) ?? "auto")}
        />
      </div>
      <p className={s.note}>{t().settings.scaleNote}</p>
    </section>
  );
}
