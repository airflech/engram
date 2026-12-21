import { AiModel } from "../ai/AiModel";
import { ConnectProgram } from "../assistant/ConnectProgram";
import { Backups } from "./Backups";
import { Updates } from "./Updates";
import s from "./Settings.module.css";
import { t } from "../../i18n";
import { Language } from "./Language";
import { NewPerDay } from "./NewPerDay";
import { Scale } from "./Scale";
import { Theme } from "./Theme";

export function SettingsScreen() {
  return (
    <div className={s.settings}>
      <h1 className={s.headline}>{t().settings.title}</h1>
      <Language />
      <Theme />
      <Scale />
      <NewPerDay />
      <AiModel />
      <ConnectProgram />
      <Backups />
      <Updates />
    </div>
  );
}
