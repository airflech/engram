import { Backups } from "./Backups";
import s from "./Settings.module.css";

export function SettingsScreen() {
  return (
    <div className={s.settings}>
      <h1 className={s.headline}>Настройки</h1>
      <Backups />
    </div>
  );
}
