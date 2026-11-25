<script setup lang="ts">
import { onUnmounted, ref } from "vue";
import { ChevronDown } from "lucide-vue-next";

const moods = ["Angry", "Sad", "Calm", "Happy"] as const;
type Mood = typeof moods[number];
const particleCounts: Record<Mood, number> = { Angry: 0, Sad: 72, Calm: 26, Happy: 64 };

function makeParticles(mood: Mood) {
  return Array.from({ length: particleCounts[mood] }, (_, i) => {
    const variation = ((i * 59) % 101) / 100;
    const depth = ((i * 23) % 97) / 96;
    const direction = i % 2 === 0 ? 1 : -1;
    const kind = mood === "Sad" && i >= 60 ? "splash"
      : mood === "Happy" && i % 4 === 0 ? "glint"
      : undefined;
    return {
      kind,
      side: direction === 1 ? "left" : "right",
      style: {
        "--x": `${((i * 37) % 107) - 3}%`,
        "--y": `${(i * 29) % 100}%`,
        "--size": 0.55 + depth * 0.7,
        "--alpha": 0.28 + depth * 0.65,
        "--phase": `-${variation * 2.5}s`,
        "--burst-delay": `${variation * 0.3 + (i >= 42 ? 0.7 : 0)}s`,
        "--rain-time": `${0.36 + variation * 0.35}s`,
        "--wind-time": `${1.5 + variation * 1.45}s`,
        "--launch-x": `${direction * (13 + variation * 48)}vw`,
        "--launch-y": `-${13 + depth * 51}vh`,
        "--fall-y": `${12 + depth * 20}vh`,
        "--spin": `${direction * (110 + depth * 650)}deg`,
        "--hue": (i * 47 + 20) % 360,
        "--leaf-hue": 48 + ((i * 47) % 68),
      },
    };
  });
}
const effect = ref<{ mood: Mood; id: number; particles: ReturnType<typeof makeParticles> }>();
let nextId = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function choose(event: Event) {
  const select = event.target as HTMLSelectElement;
  const mood = moods.find(option => option === select.value);
  select.value = "";
  if (!mood) return;
  clearTimeout(timer);
  effect.value = { mood, id: ++nextId, particles: makeParticles(mood) };
  timer = setTimeout(() => { effect.value = undefined; }, 3000);
}

onUnmounted(() => clearTimeout(timer));
</script>

<template>
  <label class="mood-picker" title="Play a mood effect">
    <select aria-label="Play a mood effect" @change="choose">
      <option value="" disabled selected>Mood</option>
      <option v-for="mood in moods" :key="mood">{{ mood }}</option>
    </select>
    <ChevronDown :size="15" aria-hidden="true" />
  </label>
  <Teleport to="body">
    <div v-if="effect" :key="effect.id" class="mood-effect" :data-mood="effect.mood" aria-hidden="true">
      <i
        v-for="(particle, index) in effect.particles"
        :key="index"
        :class="particle.kind"
        :data-side="particle.side"
        :style="particle.style"
      />
      <span v-if="effect.mood === 'Angry'" class="anger-flame">
        <span class="anger-flame-shell"></span>
        <span class="anger-flame-core"></span>
      </span>
    </div>
  </Teleport>
</template>

<style scoped>
.mood-picker {
  position: relative;
  flex: 0 0 auto;
  margin-inline-start: auto;
}
.mood-picker select {
  appearance: none;
  display: block;
  min-height: 44px;
  padding: 0 29px 0 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--soft);
  color: var(--text);
  font-size: 16px;
  font-weight: 650;
  cursor: pointer;
}
.mood-picker select:focus-visible { outline: 2px solid var(--accent); }
.mood-picker svg {
  position: absolute;
  inset-inline-end: 9px;
  top: 50%;
  transform: translateY(-50%);
  pointer-events: none;
}
.mood-effect {
  position: fixed;
  inset: 0;
  z-index: 90;
  overflow: hidden;
  pointer-events: none;
  animation: mood-fade 3s both;
}
.mood-effect i { position: absolute; left: var(--x); top: var(--y); }
.mood-effect[data-mood="Angry"] {
  background:
    radial-gradient(ellipse at 50% 76%, #ff721b9c, transparent 61%),
    linear-gradient(#4a0a16ca, #a4151ca1 54%, #ed4a1599);
}
.anger-flame {
  position: absolute;
  top: 50%;
  left: 50%;
  width: min(66vw, 42vh, 320px);
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
}
.anger-flame-shell,
.anger-flame-core {
  position: absolute;
  inset: 0;
  display: block;
}
.anger-flame-shell {
  background: linear-gradient(155deg, #a90917 0%, #ef2219 39%, #ff6818 72%, #ff9b1c);
  clip-path: polygon(
    0% 76%, 9% 59%, 4% 45%, 17% 51%, 24% 31%, 35% 43%,
    38% 24%, 32% 10%, 47% 19%, 49% 31%, 57% 18%, 61% 0%,
    71% 12%, 74% 36%, 84% 25%, 82% 48%, 96% 42%, 91% 59%,
    100% 70%, 96% 81%, 98% 87%, 85% 96%, 65% 100%, 42% 97%,
    26% 99%, 10% 91%, 12% 83%
  );
}
.anger-flame-core {
  inset: 24% 11% 3%;
  background: linear-gradient(165deg, #ff9224 6%, #ffcb31 46%, #fff07b 88%);
  clip-path: polygon(
    0% 79%, 17% 61%, 18% 47%, 31% 54%, 35% 22%, 46% 36%,
    57% 22%, 61% 0%, 69% 15%, 71% 43%, 84% 34%, 80% 57%,
    93% 49%, 88% 65%, 100% 77%, 88% 92%, 67% 99%, 44% 94%, 19% 97%
  );
}
.mood-effect[data-mood="Sad"] {
  background:
    radial-gradient(ellipse at 48% 100%, #a1c1d540, transparent 52%),
    linear-gradient(176deg, #1724349c, #30435665 58%, #16202a85);
}
[data-mood="Sad"] i {
  width: calc(2px * var(--size));
  height: calc(clamp(36px, 13vh, 140px) * var(--size));
  border-radius: 100%;
  background: linear-gradient(transparent, #d9f0ffad 78%, #f2fbffd9);
  opacity: var(--alpha);
  animation: rain var(--rain-time) var(--phase) infinite linear;
}
[data-mood="Sad"] i.splash {
  top: auto;
  bottom: calc(var(--y) * 0.19);
  width: 25px;
  height: 8px;
  border: 1px solid #d9f0ff80;
  border-radius: 50%;
  background: transparent;
  animation: splash var(--rain-time) var(--phase) infinite ease-out;
}
.mood-effect[data-mood="Calm"] {
  background:
    radial-gradient(ellipse at 5% 8%, #e0e7b25e, transparent 57%),
    linear-gradient(105deg, #cde9a939, transparent 52%, #b1d3bd4f);
}
[data-mood="Calm"] i {
  width: calc(24px * var(--size));
  height: calc(13px * var(--size));
  border-radius: 95% 5% 95% 12%;
  background: linear-gradient(150deg, hsl(var(--leaf-hue) 46% 64%), hsl(var(--leaf-hue) 57% 28%));
  box-shadow: 0 1px 2px #28523855;
  animation: breeze var(--wind-time) var(--phase) infinite linear;
}
[data-mood="Calm"] i::after {
  content: "";
  position: absolute;
  left: -12%;
  right: 12%;
  top: 52%;
  height: 1px;
  background: #f0f7cf88;
  transform: rotate(-22deg);
}
.mood-effect[data-mood="Happy"] {
  background:
    radial-gradient(ellipse at 0% 82%, #ffbe5359, transparent 30%),
    radial-gradient(ellipse at 100% 82%, #ab88ff61, transparent 30%);
}
[data-mood="Happy"] i {
  left: 0;
  top: 79%;
  width: calc(10px * var(--size));
  height: calc(15px * var(--size));
  border-radius: 2px;
  background: hsl(var(--hue) 91% 58%);
  box-shadow: inset 0 1px #fff6;
  animation: side-burst 2s var(--burst-delay) both;
}
[data-mood="Happy"] i[data-side="right"] {
  left: auto;
  right: 0;
}
[data-mood="Happy"] i.glint {
  width: calc(16px * var(--size));
  height: calc(16px * var(--size));
  clip-path: polygon(50% 0, 64% 36%, 100% 50%, 64% 64%, 50% 100%, 36% 64%, 0 50%, 36% 36%);
}
@keyframes mood-fade { 0%, 100% { opacity: 0; } 8%, 83% { opacity: 1; } }
@keyframes rain {
  from { transform: translate(70px, -76vh) skew(-10deg); }
  to { transform: translate(-95px, 86vh) skew(-10deg); }
}
@keyframes splash {
  from { transform: scale(0.25); opacity: 0.72; }
  to { transform: scale(1.65); opacity: 0; }
}
@keyframes breeze {
  0% { transform: translate(-64vw, -8vh) rotate(-80deg); opacity: 0; }
  25% { transform: translate(-25vw, 2vh) rotate(24deg) rotateY(45deg); opacity: var(--alpha); }
  58% { transform: translate(12vw, -5vh) rotate(105deg) rotateY(-48deg); opacity: var(--alpha); }
  84% { opacity: var(--alpha); }
  100% { transform: translate(62vw, 11vh) rotate(240deg) rotateY(160deg); opacity: 0; }
}
@keyframes side-burst {
  0% { transform: translate(0, 0) rotate(0) scale(0.35); opacity: 0; animation-timing-function: ease-out; }
  9% { opacity: 1; }
  36% {
    transform: translate(calc(var(--launch-x) * 0.72), var(--launch-y)) rotate(calc(var(--spin) * 0.38));
    animation-timing-function: ease-in;
  }
  79% { opacity: 1; }
  100% { transform: translate(var(--launch-x), var(--fall-y)) rotate(var(--spin)) rotateY(210deg); opacity: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .mood-effect, .mood-effect i { animation: none; }
}
</style>
