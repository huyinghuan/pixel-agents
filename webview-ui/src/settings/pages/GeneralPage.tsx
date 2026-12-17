import { type Locale, LOCALE_OPTIONS, setLocale, uiText, useLocale } from '../../i18n.js';
import { setMoodsEnabled, useMoodSettings } from '../../office/moodSettings.js';
import { isBrowserRuntime } from '../../runtime.js';
import { ChoiceRow, SwitchRow } from '../rows.js';
import type { SettingsPageProps } from '../settingsEnv.js';
import {
  changeGhostHeadlessAgents,
  changeShowAreas,
  changeShowHostDirectories,
  changeWatchAllSessions,
  useSettings,
} from '../useSettings.js';

/** General's part of the office: which of its rows this office has. */
export interface GeneralEnv {
  /** Whether the office has Areas (else the Show Areas row is left out). */
  areasAvailable: boolean;
  /** Whether the office runs terminals: where it runs none every agent is
   *  adopted, so none is headless and the Ghosts row is left out. */
  runsTerminals: boolean;
}

/** General: which sessions and Directories the office shows, and its look. */
export function GeneralPage({ env }: SettingsPageProps) {
  const { areasAvailable, runsTerminals } = env.general;
  const { showAreas, watchAllSessions, ghostHeadlessAgents, showHostDirectories } = useSettings();
  const moods = useMoodSettings();
  const locale = useLocale();
  const t = uiText(locale).settings.general;
  return (
    <>
      <SwitchRow
        name={t.watchAll}
        description={t.watchAllDesc}
        checked={watchAllSessions}
        onChange={() => changeWatchAllSessions(!watchAllSessions)}
      />
      {runsTerminals && (
        <SwitchRow
          name={t.ghosts}
          description={t.ghostsDesc}
          checked={ghostHeadlessAgents}
          onChange={() => changeGhostHeadlessAgents(!ghostHeadlessAgents)}
        />
      )}
      {/* The host's own Directories in the launch drawer, named for what each
          host contributes: VS Code its workspace folders, standalone the
          directory the server was started from. */}
      <SwitchRow
        name={isBrowserRuntime ? t.showStartDir : t.showWorkspaceFolders}
        description={isBrowserRuntime ? t.showStartDirDesc : t.showWorkspaceFoldersDesc}
        checked={showHostDirectories}
        onChange={() => changeShowHostDirectories(!showHostDirectories)}
      />
      {areasAvailable && (
        <SwitchRow
          name={t.showAreas}
          description={t.showAreasDesc}
          checked={showAreas}
          onChange={() => changeShowAreas(!showAreas)}
        />
      )}
      <SwitchRow
        name={t.characterMoods}
        description={t.characterMoodsDesc}
        checked={moods.enabled}
        onChange={setMoodsEnabled}
      />
      <ChoiceRow<Locale>
        name={t.language}
        description={t.languageDesc}
        value={locale}
        options={LOCALE_OPTIONS}
        onChange={setLocale}
      />
    </>
  );
}
