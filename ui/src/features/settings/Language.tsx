import { Choice } from "../../design-system/components";
import { LOCALES, t } from "../../i18n";
import { useLocale } from "../../i18n/LocaleProvider";
import s from "./Settings.module.css";

export function Language() {
  const { locale, change } = useLocale();
  return (
    <section className={s.section}>
      <div className={s.action}>
        <Choice label={t().settings.language} options={LOCALES} value={locale} onChange={change} />
      </div>
      <p className={s.note}>{t().settings.languageNote}</p>
    </section>
  );
}
