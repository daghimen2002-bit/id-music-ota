type Listener = (timeSec: number) => void;

let currentSec = 0;
const listeners = new Set<Listener>();

export function getPlaybackTime(): number {
  return currentSec;
}

export function emitPlaybackTime(timeSec: number) {
  currentSec = timeSec;
  listeners.forEach((fn) => fn(timeSec));
}

export function subscribePlaybackTime(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
