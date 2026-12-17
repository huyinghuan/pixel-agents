import type { CSSProperties } from 'react';
import { useCallback, useEffect, useId, useRef } from 'react';

import { SOUND_VOLUME_MAX, type SoundMoment } from '../../../../core/src/soundSetting.js';
import { PixelText } from '../../components/ui/PixelText.js';
import { SOUND_VOLUME_SETTLE_MS } from '../../constants.js';
import { uiText, useLocale } from '../../i18n.js';
import { officeRadio } from '../../music/musicEngine.js';
import { useOfficeRadio } from '../../music/useOfficeRadio.js';
import { previewChime } from '../../notificationSound.js';
import { setMoodSoundsEnabled, useMoodSettings } from '../../office/moodSettings.js';
import { SettingRow, SubRows, SwitchRow } from '../rows.js';
import { changeSound, changeSoundEnabled, showSound, useSettings } from '../useSettings.js';

/** The moments the chime plays at, each with its own switch under the master. */
const SOUND_MOMENTS: readonly SoundMoment[] = ['turnDone', 'waitingForInput', 'permissionRequest'];

/**
 * The chime's volume: a slider whose value follows the hand at once. A drag
 * saves and plays the chime once, at the volume it ends on, when the pointer
 * lets go: never while it is held, however long it rests. A move with no
 * pointer held (the keyboard) does the same once it rests
 * (`SOUND_VOLUME_SETTLE_MS`). A move not yet saved when the row leaves (the
 * window closing, or Sound Notifications switched off) is saved then, with
 * no chime.
 */
function VolumeRow({
  name,
  description,
  volume,
  onChange,
  onSave,
  onPreview,
}: {
  name: string;
  description: string;
  volume: number;
  onChange: (volume: number) => void;
  onSave: (volume: number) => void;
  onPreview: (volume: number) => void;
}) {
  const id = useId();
  // The move not saved yet; its timer only while no pointer holds the slider.
  const pending = useRef<{ timer: ReturnType<typeof setTimeout> | null; volume: number } | null>(
    null,
  );
  const held = useRef(false);
  const save = useRef(onSave);
  save.current = onSave;
  const preview = useRef(onPreview);
  preview.current = onPreview;
  /** Save the pending move, playing the chime at it unless the row is leaving. */
  const settle = useCallback((chime: boolean) => {
    const move = pending.current;
    if (!move) return;
    if (move.timer) clearTimeout(move.timer);
    pending.current = null;
    save.current(move.volume);
    if (chime) preview.current(move.volume);
  }, []);
  useEffect(() => {
    // The pointer lets go wherever it is by then, so the window hears it.
    const release = () => {
      if (!held.current) return;
      held.current = false;
      settle(true);
    };
    // ...and a release the window never hears of (outside a VS Code panel's
    // frame) ends with the window losing the pointer's attention.
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', release);
      settle(false);
    };
  }, [settle]);
  const fill = (volume / SOUND_VOLUME_MAX) * 100;
  return (
    <SettingRow
      name={name}
      description={description}
      controlId={`${id}-volume`}
      descriptionId={`${id}-description`}
      control={
        <div className="flex items-center gap-8 shrink-0">
          <input
            id={`${id}-volume`}
            type="range"
            min={0}
            max={SOUND_VOLUME_MAX}
            value={volume}
            aria-describedby={`${id}-description`}
            onPointerDown={() => {
              held.current = true;
            }}
            onKeyDown={() => {
              // A key moves it: no pointer holds it (whatever a lost release left).
              held.current = false;
            }}
            onChange={(e) => {
              const next = Number(e.target.value);
              onChange(next);
              if (pending.current?.timer) clearTimeout(pending.current.timer);
              pending.current = {
                volume: next,
                timer: held.current ? null : setTimeout(() => settle(true), SOUND_VOLUME_SETTLE_MS),
              };
            }}
            className="pixel-range w-120"
            style={{ '--range-fill': `${fill}%` } as CSSProperties}
          />
          <PixelText text={String(volume)} className="text-sm text-text w-28 justify-end" />
        </div>
      }
    />
  );
}

/**
 * Sound: the office radio's player, then the chime. Sound Notifications, and
 * set in under it Chime Volume and a switch per moment, shown only while it
 * is on (off, they leave the page; what they hold is kept).
 */
export function SoundPage() {
  const { soundEnabled, sound } = useSettings();
  // The office radio's player and mood sounds are per-browser settings.
  const radio = useOfficeRadio();
  const moods = useMoodSettings();
  const locale = useLocale();
  const t = uiText(locale).settings.sound;
  const momentCopy: Record<SoundMoment, { name: string; description: string }> = {
    turnDone: { name: t.turnDone, description: t.turnDoneDesc },
    waitingForInput: { name: t.waitingForInput, description: t.waitingForInputDesc },
    permissionRequest: { name: t.permissionRequest, description: t.permissionRequestDesc },
  };
  return (
    <>
      <SwitchRow
        name={t.musicPlayer}
        description={t.musicPlayerDesc}
        checked={!radio.hidden}
        onChange={(next) => officeRadio.setHidden(!next)}
      />
      <SwitchRow
        name={t.moodSounds}
        description={t.moodSoundsDesc}
        checked={moods.soundEnabled}
        onChange={setMoodSoundsEnabled}
      />
      <SwitchRow
        name={t.notifications}
        description={t.notificationsDesc}
        checked={soundEnabled}
        onChange={changeSoundEnabled}
      />
      {soundEnabled && (
        <SubRows>
          <VolumeRow
            name={t.chimeVolume}
            description={t.chimeVolumeDesc}
            volume={sound.volume}
            onChange={(volume) => showSound({ ...sound, volume })}
            onSave={(volume) => changeSound({ ...sound, volume })}
            onPreview={previewChime}
          />
          {SOUND_MOMENTS.map((moment) => (
            <SwitchRow
              key={moment}
              name={momentCopy[moment].name}
              description={momentCopy[moment].description}
              checked={sound[moment]}
              onChange={(next) => changeSound({ ...sound, [moment]: next })}
            />
          ))}
        </SubRows>
      )}
    </>
  );
}
