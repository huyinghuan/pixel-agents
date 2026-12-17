/**
 * Lightweight per-browser preferences popover for a read-only (View only)
 * office. Server-backed settings stay unavailable in read-only mode, while
 * browser-local toggles (language, Music Player visibility, Character Moods,
 * Character Mood Sounds) remain reachable so hiding the music player is always
 * reversible.
 */

import { useCallback, useId, useRef, useState } from 'react';

import { useDismiss } from '../hooks/useDismiss.js';
import { LOCALE_OPTIONS, setLocale, uiText, useLocale } from '../i18n.js';
import { officeRadio } from '../music/musicEngine.js';
import { useOfficeRadio } from '../music/useOfficeRadio.js';
import { setMoodsEnabled, setMoodSoundsEnabled, useMoodSettings } from '../office/moodSettings.js';
import { Button } from './ui/Button.js';
import { PixelIcon } from './ui/PixelIcon.js';
import { Switch } from './ui/Switch.js';

function PrefRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-12">
      <label htmlFor={id} className="flex flex-col gap-2 cursor-pointer select-none min-w-0">
        <span className="text-sm text-text leading-tight">{label}</span>
        <span className="text-2xs text-text-muted leading-tight">{description}</span>
      </label>
      <Switch id={id} checked={checked} onChange={onChange} />
    </div>
  );
}

export function ReadOnlyPreferences({ mobile }: { mobile: boolean }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, rootRef, close, { claimEscape: true });

  const locale = useLocale();
  const text = uiText(locale).preferences;
  const radio = useOfficeRadio();
  const moods = useMoodSettings();

  const panel = open && (
    <div
      data-testid="readonly-preferences-panel"
      className="pixel-panel p-10 flex flex-col gap-10 w-260 max-w-[calc(100vw-20px)] pointer-events-auto"
    >
      <div className="flex flex-col gap-2 pb-6 border-b-2 border-border">
        <span className="text-base text-text leading-tight">{text.title}</span>
        <span className="text-2xs text-text-muted leading-tight">{text.subtitle}</span>
      </div>
      <div className="flex items-center justify-between gap-8">
        <div className="flex flex-col gap-2 min-w-0">
          <span className="text-sm text-text leading-tight">{text.language}</span>
          <span className="text-2xs text-text-muted leading-tight">{text.languageDesc}</span>
        </div>
        <div className="flex items-center gap-4 shrink-0">
          {LOCALE_OPTIONS.map((opt) => (
            <Button
              key={opt.value}
              size="sm"
              variant={locale === opt.value ? 'active' : 'default'}
              onClick={() => setLocale(opt.value)}
              aria-pressed={locale === opt.value}
            >
              {opt.label}
            </Button>
          ))}
        </div>
      </div>
      <PrefRow
        label={text.musicPlayer}
        description={text.musicPlayerDesc}
        checked={!radio.hidden}
        onChange={(next) => officeRadio.setHidden(!next)}
      />
      <PrefRow
        label={text.characterMoods}
        description={text.characterMoodsDesc}
        checked={moods.enabled}
        onChange={setMoodsEnabled}
      />
      <PrefRow
        label={text.characterMoodSounds}
        description={text.characterMoodSoundsDesc}
        checked={moods.soundEnabled}
        onChange={setMoodSoundsEnabled}
      />
    </div>
  );

  const trigger = mobile ? (
    <Button
      size="icon_lg"
      variant={open ? 'active' : 'default'}
      onClick={() => setOpen((v) => !v)}
      aria-label={text.button}
      aria-expanded={open}
      title={text.buttonTitle}
      className="border-border! shadow-pixel pointer-events-auto"
    >
      <PixelIcon name="settings" />
    </Button>
  ) : (
    <Button
      size="md"
      variant={open ? 'active' : 'default'}
      icon="settings"
      onClick={() => setOpen((v) => !v)}
      aria-expanded={open}
      title={text.buttonTitle}
      className="border-border! shadow-pixel pointer-events-auto"
    >
      {text.button}
    </Button>
  );

  return (
    <div
      ref={rootRef}
      className={
        mobile
          ? 'absolute mobile-safe-top left-8 z-20 flex flex-col items-start gap-6 pointer-events-none'
          : 'absolute left-10 bottom-10 z-20 flex flex-col items-start gap-6 pointer-events-none'
      }
    >
      {mobile ? (
        <>
          {trigger}
          {panel}
        </>
      ) : (
        <>
          {panel}
          {trigger}
        </>
      )}
    </div>
  );
}
