/**
 * Single shared Web Audio context for notification chimes and character mood
 * sound effects. Lazily created on demand and unlocked on user gestures.
 */

let audioCtx: AudioContext | null = null;

/** Obtain and lazily resume the shared AudioContext, or null if unavailable. */
export async function getSharedAudioContext(): Promise<AudioContext | null> {
  try {
    if (typeof AudioContext === 'undefined') return null;
    if (!audioCtx) {
      audioCtx = new AudioContext();
    }
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume();
    }
    return audioCtx;
  } catch {
    return null;
  }
}

/** Call from any user-gesture handler to ensure AudioContext is unlocked. */
export function unlockAudio(): void {
  try {
    if (typeof AudioContext === 'undefined') return;
    if (!audioCtx) {
      audioCtx = new AudioContext();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
  } catch {
    // ignore
  }
}
