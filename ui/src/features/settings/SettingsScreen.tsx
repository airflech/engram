import { Backups } from "./Backups";
import { Updates } from "./Updates";
import s from "./Settings.module.css";
import { t } from "../../i18n";
import { Language } from "./Language";

export function SettingsScreen() {
  return (
    <div className={s.settings}>
      <h1 className={s.headline}>{t().settings.title}</h1>
      <Language />
      <Backups />
      <Updates />
    </div>
  );
}
