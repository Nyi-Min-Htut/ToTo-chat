import { onMounted, onUnmounted, type Ref } from "vue";

export function useMessageSound(enabled: Readonly<Ref<boolean>>) {
  let context: AudioContext | undefined;
  let lastPlayed = -Infinity;

  async function unlock() {
    if (!enabled.value || typeof AudioContext === "undefined") return;
    context ??= new AudioContext();
    if (context.state !== "running") await context.resume();
  }

  function unlockOnInteraction() {
    void unlock().catch(() => {});
  }

  function play() {
    if (!enabled.value || document.hidden || context?.state !== "running") return;
    const now = context.currentTime;
    if (now - lastPlayed < 0.65) return;
    lastPlayed = now;
    for (const [frequency, offset] of [[660, 0], [880, 0.09]] as const) {
      const start = now + offset;
      const note = context.createOscillator();
      const gain = context.createGain();
      note.type = "sine";
      note.frequency.value = frequency;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
      note.connect(gain).connect(context.destination);
      note.start(start);
      note.stop(start + 0.18);
    }
  }

  onMounted(() => {
    window.addEventListener("click", unlockOnInteraction);
    window.addEventListener("keydown", unlockOnInteraction);
  });
  onUnmounted(() => {
    window.removeEventListener("click", unlockOnInteraction);
    window.removeEventListener("keydown", unlockOnInteraction);
    void context?.close().catch(() => {});
  });

  return { play, async preview() {
    await unlock();
    if (context?.state !== "running") throw Error("Audio is unavailable");
    play();
  } };
}
