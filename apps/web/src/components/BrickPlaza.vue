<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, MessageCircle, Users, X } from "lucide-vue-next";
import { PLAZA_BOUNDS, PLAZA_VISITOR_COUNT, conversationResponseSchema, plazaVisitorsSchema, type PlazaVisitor } from "@chat/contracts";
import { legoAvatars } from "@chat/contracts/avatars";
import { useRouter } from "vue-router";
import { api, ApiError } from "../api";
import { usePreferences } from "../state";

const props = defineProps<{ avatar: (typeof legoAvatars)[number] }>();
const preferences = usePreferences();
const router = useRouter();
const residents = [
  { name: "Milo", role: "Explorer", project: "A trail map", avatar: legoAvatars[0], x: 0, z: 1.8, color: "#e59253", line: "Welcome to Brick Plaza! I meet new builders by the fountain.", reply: "Follow the path past the fountain to the clubhouse. Remy keeps the community board there." },
  { name: "Nova", role: "Space builder", project: "A moon base", avatar: legoAvatars[1], x: -3.6, z: 0, color: "#68a6e0", line: "If you had a ship, where would you take it?", reply: "I’d head for the moon. I’m using flat blue bricks for the launch pad so it looks like it lights up." },
  { name: "Fern", role: "Garden builder", project: "A brick tree", avatar: legoAvatars[2], x: 3.6, z: -.2, color: "#6cae77", line: "Come by the garden to swap build ideas.", reply: "My tree keeps falling over. I’m trying a wider base and shorter branches next." },
  { name: "Remy", role: "Community host", project: "The builders’ clubhouse", avatar: legoAvatars[3], x: 0, z: -3, color: "#a681cd", line: "This is our builders’ clubhouse! Open the community board to meet the crew.", reply: "Everyone has a project on the board. Mine is a clubhouse big enough for all of us to build together." },
] as const;
type Resident = (typeof residents)[number];
const directions = [
  { name: "forward", icon: ArrowUp, x: 0, z: -1 },
  { name: "left", icon: ArrowLeft, x: -1, z: 0 },
  { name: "back", icon: ArrowDown, x: 0, z: 1 },
  { name: "right", icon: ArrowRight, x: 1, z: 0 },
] as const;
type Direction = (typeof directions)[number];
const keys: Record<string, Direction["name"]> = {
  arrowup: "forward", w: "forward", arrowleft: "left", a: "left",
  arrowdown: "back", s: "back", arrowright: "right", d: "right",
};
const colors = ["#e4824f", "#72a8df", "#74a77a", "#a980ca"];
const canvas = ref<HTMLCanvasElement>();
const dialog = ref<HTMLDialogElement>();
const conversation = ref<Resident>();
const answered = ref(false);
const showCommunity = ref(false);
const player = ref({ x: 0, z: 4.15 });
const avatarIndex = () => Math.max(0, legoAvatars.findIndex(avatar => avatar.url === props.avatar.url));
type RoamingVisitor = PlazaVisitor & {
  x: number;
  z: number;
  avatar: number;
  stride: number;
  targetX: number;
  targetZ: number;
  speed: number;
  retargetAt: number;
};
const visitors = shallowRef<RoamingVisitor[]>([]);
const closestPeer = shallowRef<RoamingVisitor>();
const loadingVisitors = ref(false);
const needsSignIn = ref(false);
const guides = computed(() => needsSignIn.value ? residents : []);
const visitorError = ref("");
let visitorRequest: AbortController | undefined;
const talking = ref(false);
const talkError = ref("");
const nearby = computed(() => guides.value
  .map(resident => ({ resident, distance: Math.hypot(resident.x - player.value.x, resident.z - player.value.z) }))
  .filter(({ distance }) => distance < 1.25)
  .sort((a, b) => a.distance - b.distance)[0]?.resident);
const active = new Map<string, Direction>();
let canvasContext: CanvasRenderingContext2D | null = null;
let frame = 0;
let previous = 0;
let distanceRun = 0;
let jumpStarted: number | undefined;
let height = 0;
let observer: ResizeObserver | undefined;
let viewportObserver: IntersectionObserver | undefined;
let inView = false;
let requestedVisitors = false;
let returnFocus: HTMLElement | undefined;
let viewWidth = 0;
let viewHeight = 0;
let scale = 1;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const motionAllowed = () => preferences.motion && !reducedMotion.matches;

function project(x: number, z: number, y = 0) {
  const depth = 1 + z * .028;
  return [viewWidth / 2 + x * scale * depth, viewHeight * .57 + z * scale * .51 - y * scale * depth] as const;
}

function polygon(points: readonly (readonly [number, number])[], color: string) {
  const ctx = canvasContext!;
  ctx.beginPath();
  for (const [index, [x, y]] of points.entries()) {
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function rectangle(x: number, z: number, width: number, length: number, y: number, color: string) {
  polygon([project(x, z, y), project(x + width, z, y), project(x + width, z + length, y), project(x, z + length, y)], color);
}

function block(x: number, z: number, y: number, width: number, length: number, height: number, color: string, top: string, side: string) {
  const upper = y + height;
  const front = z + length;
  polygon([project(x, front, y), project(x + width, front, y), project(x + width, front, upper), project(x, front, upper)], color);
  const edge = x < 0 ? x + width : x;
  polygon([project(edge, z, y), project(edge, front, y), project(edge, front, upper), project(edge, z, upper)], side);
  rectangle(x, z, width, length, upper, top);
}

function figure(x: number, z: number, color: string, stride = 0, lift = 0, outfit?: number) {
  const step = motionAllowed() ? Math.sin(stride * 11) * .13 : 0;
  rectangle(x - .4, z - .35, .8, .7, 0, "#263a303f");
  block(x - .26, z - .15 + step, lift, .24, .28, .38, "#33436a", "#526590", "#223253");
  block(x + .02, z - .15 - step, lift, .24, .28, .38, "#33436a", "#526590", "#223253");
  block(x - .3, z - .19, lift + .38, .6, .36, .49, color, "#f2cf90", "#344c6975");
  for (const [offset, swing] of [[-.44, step], [.31, -step]] as const)
    block(x + offset, z - .12 + swing, lift + .42, .13, .23, .4, "#efb542", "#ffdb73", "#c98b27");
  block(x - .23, z - .17, lift + .87, .46, .33, .39, "#f9c94e", "#ffe188", "#d89a2f");
  const hat = ["#8c4a34", "#eaf7fc", "#2e6751", "#313746"][outfit ?? -1];
  if (hat) {
    block(x - .31, z - .22, lift + 1.21, .62, .43, .065, hat, hat, "#31374660");
    block(x - .18, z - .16, lift + 1.27, .36, .30, .10, hat, hat, "#31374660");
  } else {
    block(x - .11, z - .09, lift + 1.26, .22, .18, .08, "#f9c94e", "#ffe188", "#d89a2f");
  }
  const ctx = canvasContext!;
  ctx.fillStyle = "#332b25";
  for (const offset of [-.085, .075]) {
    const [eyeX, eyeY] = project(x + offset, z + .16, lift + 1.1);
    ctx.fillRect(eyeX - 1, eyeY, 2.4, 3);
  }
}

function draw() {
  if (!canvasContext) return;
  const ctx = canvasContext;
  const sky = ctx.createLinearGradient(0, 0, 0, viewHeight);
  sky.addColorStop(0, "#8bc5e9");
  sky.addColorStop(1, "#d8eddd");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, viewWidth, viewHeight);
  const clouds = [[-5.9, -7, 1.4], [4.1, -7, 1.8]];
  for (const [x, z, width] of clouds) rectangle(x!, z!, width!, .9, .9, "#f3f9fa");
  block(-6.5, -5.6, -.38, 13, 11.5, .38, "#617e52", "#89a86a", "#506747");
  rectangle(-4.9, -.6, 9.8, 2.5, 0, "#d7ba88");
  rectangle(-1.2, -4.3, 2.4, 10.2, 0, "#e7cc9a");
  rectangle(-2.2, -2.4, 4.4, 2.5, 0, "#edd7a9");
  block(-2.45, -5.25, 0, 4.9, 1.7, 1.8, "#ce6955", "#ef9478", "#a84942");
  block(-2.6, -5.35, 1.8, 5.2, 1.9, .24, "#e7a644", "#ffcc64", "#bf7831");
  block(-.55, -3.57, 0, 1.1, .16, 1.23, "#2b4854", "#79a1a0", "#284049");
  for (const x of [-1.87, 1.05]) block(x, -3.53, .65, .82, .1, .56, "#a9e0ee", "#e0f4f8", "#508b9f");

  const avatar = avatarIndex();
  const others = visitors.value;
  const objects = [
    ...guides.value.map(({ x, z, color }) => ({ z, paint: () => figure(x, z, color) })),
    { z: -.75, paint: () => {
      block(-.87, -1.49, 0, 1.74, 1.25, .37, "#5c8ea5", "#94cbda", "#44758f");
      rectangle(-.7, -1.35, 1.4, .97, .38, "#5aafcf");
      block(-.14, -.97, .38, .28, .25, .43, "#d8f2ec", "#f3f8ec", "#9ac4c5");
    } },
    ...[[-5, -2.9], [5, -2.7], [-5.2, 2.5], [5.2, 2.7]].map(([x, z]) => ({
      z: z!, paint: () => {
        block(x! - .15, z!, 0, .3, .35, .8, "#95694b", "#b48256", "#775038");
        block(x! - .55, z! - .33, .72, 1.1, .95, .93, "#48865f", "#72ae72", "#356d53");
      },
    })),
    ...others.map(visitor => ({ z: visitor.z, paint: () => figure(visitor.x, visitor.z, colors[visitor.avatar]!, visitor.stride, 0, visitor.avatar) })),
    { z: player.value.z, paint: () => figure(player.value.x, player.value.z, colors[avatar]!, active.size ? distanceRun : 0, height, avatar) },
  ];
  objects.sort((a, b) => a.z - b.z).forEach(({ paint }) => paint());
  ctx.font = "600 12px system-ui";
  ctx.textAlign = "center";
  for (const { name, x: worldX, z, lift } of [
    ...guides.value.map(resident => ({ ...resident, lift: 0 })),
    ...others.map(visitor => ({ ...visitor, name: visitor.username, lift: 0 })),
    { name: "You", ...player.value, lift: height },
  ]) {
    const [x, y] = project(worldX, z, 1.56 + lift);
    const width = ctx.measureText(name).width + 14;
    ctx.fillStyle = name === "You" ? "#33644e" : "#253746";
    ctx.beginPath();
    ctx.roundRect(x - width / 2, y - 13, width, 18, 6);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.fillText(name, x, y);
  }
}

function resize() {
  if (!canvas.value || !canvasContext) return;
  const { width, height } = canvas.value.getBoundingClientRect();
  const ratio = Math.min(devicePixelRatio || 1, 1.5);
  canvas.value.width = width * ratio;
  canvas.value.height = height * ratio;
  canvasContext.setTransform(ratio, 0, 0, ratio, 0, 0);
  viewWidth = width;
  viewHeight = height;
  scale = Math.min(width / 14.8, height / 8.1);
  draw();
}

function walk(dx: number, dz: number, distance: number) {
  const step = distance / Math.hypot(dx, dz);
  const x = Math.max(PLAZA_BOUNDS.minX, Math.min(PLAZA_BOUNDS.maxX, player.value.x + dx * step));
  const z = Math.max(PLAZA_BOUNDS.minZ, Math.min(PLAZA_BOUNDS.maxZ, player.value.z + dz * step));
  if (Math.abs(x) < 1.04 && z > -1.65 && z < -.08) return;
  distanceRun += Math.hypot(x - player.value.x, z - player.value.z);
  player.value = { x, z };
}

function updateClosestVisitor() {
  let nearest: RoamingVisitor | undefined;
  let distance = 1.1;
  for (const visitor of visitors.value) {
    const gap = Math.hypot(visitor.x - player.value.x, visitor.z - player.value.z);
    if (gap < distance) {
      nearest = visitor;
      distance = gap;
    }
  }
  closestPeer.value = nearest;
}

const visitorSpawns = [
  [-3.6, 2.8], [3.6, 2.8], [-2.55, -2.2], [2.65, -2.1], [-4.15, .45],
] as const;

async function loadVisitors() {
  if (loadingVisitors.value) return;
  requestedVisitors = true;
  loadingVisitors.value = true;
  visitorError.value = "";
  const request = new AbortController();
  visitorRequest = request;
  try {
    const accounts = await api("/plaza/visitors", {
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(12000)]),
    }, plazaVisitorsSchema);
    if (request.signal.aborted) return;
    needsSignIn.value = false;
    visitors.value = accounts.map((account, index) => {
      const [x, z] = visitorSpawns[index]!;
      const preferred = legoAvatars.findIndex(avatar => avatar.url === account.avatarUrl);
      return {
        ...account, x, z, avatar: preferred >= 0 ? preferred : parseInt(account.id.slice(-1), 16) % legoAvatars.length,
        targetX: x, targetZ: z, speed: 0, stride: 0, retargetAt: 0,
      };
    });
    updateClosestVisitor();
    draw();
    if (visitors.value.length && inView && motionAllowed()) animate();
  } catch (error) {
    if (request.signal.aborted) return;
    needsSignIn.value = error instanceof ApiError && error.status === 401;
    if (needsSignIn.value) {
      visitors.value = [];
      updateClosestVisitor();
      draw();
    } else {
      visitorError.value = error instanceof Error ? error.message : "Couldn’t load Gather visitors.";
    }
  } finally {
    if (!request.signal.aborted) loadingVisitors.value = false;
  }
}

function roam(time: number, elapsed: number) {
  for (const visitor of visitors.value) {
    const dx = visitor.targetX - visitor.x;
    const dz = visitor.targetZ - visitor.z;
    const distance = Math.hypot(dx, dz);
    if (distance > .04 && time < visitor.retargetAt) {
      const step = Math.min(distance, visitor.speed * elapsed);
      visitor.x += dx * step / distance;
      visitor.z += dz * step / distance;
      visitor.stride += step;
    } else if (time >= visitor.retargetAt) {
      const direction = Math.sign(visitor.x);
      visitor.targetX = Math.random() < .2 ? visitor.x : direction * (1.7 + Math.random() * 2.65);
      visitor.targetZ = visitor.targetX === visitor.x ? visitor.z : -2.7 + Math.random() * 7.4;
      visitor.speed = Math.random() < .4 ? 2.75 : 1.25;
      visitor.retargetAt = time + 1700 + Math.random() * 2800;
    } else {
      visitor.stride = 0;
    }
  }
}

function updateMotion() {
  if (inView && visitors.value.length && motionAllowed()) animate();
}

function animate() {
  if (frame) return;
  previous = 0;
  frame = requestAnimationFrame(tick);
}

function jump() {
  if (jumpStarted !== undefined) return;
  jumpStarted = performance.now();
  animate();
}

function tick(time: number) {
  frame = 0;
  const roaming = inView && motionAllowed() && visitors.value.length > 0;
  if (roaming && !active.size && jumpStarted === undefined && previous && time - previous < 1000 / 30 - 1) {
    frame = requestAnimationFrame(tick);
    return;
  }
  const elapsed = previous ? Math.min((time - previous) / 1000, .05) : .016;
  previous = time;
  let dx = 0;
  let dz = 0;
  for (const direction of new Set(active.values())) { dx += direction.x; dz += direction.z; }
  if (dx || dz) walk(dx, dz, elapsed * 3.7);
  if (jumpStarted !== undefined) {
    const progress = Math.max(0, (time - jumpStarted) / 550);
    height = progress >= 1 ? 0 : Math.sin(progress * Math.PI) * PLAZA_BOUNDS.maxJump;
    if (progress >= 1) jumpStarted = undefined;
  }
  if (roaming) roam(time, elapsed);
  updateClosestVisitor();
  draw();
  if (active.size || jumpStarted !== undefined || roaming) frame = requestAnimationFrame(tick);
}

function start(key: string, direction: Direction) {
  active.set(key, direction);
  animate();
}

function stopAll() {
  active.clear();
  draw();
}

function onKey(event: KeyboardEvent) {
  const key = event.key.toLowerCase();
  const direction = directions.find(option => option.name === keys[key]);
  if (direction && !event.altKey && !event.metaKey && !event.ctrlKey) {
    event.preventDefault();
    start(key, direction);
  } else if (key === " " && !event.repeat) {
    event.preventDefault();
    jump();
  } else if ((key === "e" || key === "enter") && (nearby.value || closestPeer.value) && !event.repeat) {
    event.preventDefault();
    speak();
  }
}

function touchStart(event: PointerEvent, direction: Direction) {
  if (event.button !== 0) return;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  walk(direction.x, direction.z, .14);
  updateClosestVisitor();
  draw();
  start(String(event.pointerId), direction);
}

function touchEnd(event: PointerEvent) {
  active.delete(String(event.pointerId));
}

function moveWithKeyboard(event: MouseEvent, direction: Direction) {
  if (event.detail !== 0) return;
  walk(direction.x, direction.z, .36);
  updateClosestVisitor();
  draw();
}

function openDialog(community: boolean) {
  if (!dialog.value?.open) returnFocus = document.activeElement as HTMLElement | undefined;
  stopAll();
  showCommunity.value = community;
  dialog.value?.showModal();
  void nextTick(() => dialog.value?.querySelector<HTMLButtonElement>(".plaza-close")?.focus());
}

function speak() {
  if (closestPeer.value) {
    void talkToPlayer(closestPeer.value.id);
    return;
  }
  if (!nearby.value) return;
  answered.value = false;
  conversation.value = nearby.value;
  openDialog(false);
}

async function talkToPlayer(id: string) {
  if (talking.value) return;
  talking.value = true;
  talkError.value = "";
  try {
    const thread = await api("/conversations/direct", {
      method: "POST", body: JSON.stringify({ userId: id }),
    }, conversationResponseSchema);
    await router.push({ path: "/app", query: { chat: thread.id } });
  } catch (error) {
    talkError.value = error instanceof Error ? error.message : "Couldn’t open chat.";
  } finally {
    talking.value = false;
  }
}

onMounted(() => {
  if (!canvas.value) return;
  canvasContext = canvas.value.getContext("2d");
  observer = new ResizeObserver(resize);
  observer.observe(canvas.value);
  window.addEventListener("blur", stopAll);
  reducedMotion.addEventListener("change", updateMotion);
  viewportObserver = new IntersectionObserver(([entry]) => {
    inView = entry?.isIntersecting ?? false;
    if (!inView) return;
    if (!requestedVisitors) void loadVisitors();
    else if (visitors.value.length && motionAllowed()) animate();
  });
  viewportObserver.observe(canvas.value);
  resize();
});

watch(() => props.avatar, draw);
watch(() => preferences.motion, updateMotion);
onUnmounted(() => {
  visitorRequest?.abort();
  observer?.disconnect();
  viewportObserver?.disconnect();
  window.removeEventListener("blur", stopAll);
  reducedMotion.removeEventListener("change", updateMotion);
  cancelAnimationFrame(frame);
});
</script>

<template>
  <div class="plaza-console">
    <div class="plaza-stage" tabindex="0" role="group" aria-label="Brick Plaza" aria-describedby="plaza-help"
      @keydown="onKey" @keyup="active.delete($event.key.toLowerCase())" @blur="stopAll">
      <canvas ref="canvas" aria-hidden="true"></canvas>
      <p class="plaza-sign"><Users :size="17" /> {{ visitors.length ? `${visitors.length} of ${PLAZA_VISITOR_COUNT} Gather visitors` : "Brick Plaza" }}</p>
      <p class="plaza-prompt" aria-live="polite">
        {{ closestPeer ? `${closestPeer.username}’s character is nearby` : nearby ? `${nearby.name} is nearby` : "Explore the plaza and meet its builders" }}
      </p>
    </div>
    <div class="plaza-controls">
      <div class="plaza-directions" role="group" aria-label="Run around the plaza">
        <button v-for="direction in directions" :key="direction.name" type="button" :aria-label="`Run ${direction.name}`"
          @pointerdown="touchStart($event, direction)" @pointerup="touchEnd" @pointercancel="touchEnd"
          @lostpointercapture="touchEnd" @click="moveWithKeyboard($event, direction)">
          <component :is="direction.icon" :size="21" />
        </button>
      </div>
      <div class="plaza-actions">
        <button type="button" class="plaza-jump" @click="jump"><ArrowUp :size="19" /> Jump</button>
        <button type="button" class="plaza-talk" :disabled="(!nearby && !closestPeer) || talking" @click="speak">
          <MessageCircle :size="19" /> {{ closestPeer ? `Message ${closestPeer.username}` : nearby ? `Talk to ${nearby.name}` : "Talk" }}
        </button>
      </div>
    </div>
    <div class="plaza-live">
      <p v-if="visitorError" role="status">{{ visitorError }}</p>
      <p v-else-if="visitors.length">The characters roam on their own, even when the account holders are offline.</p>
      <p v-else-if="!needsSignIn && !loadingVisitors">No other eligible accounts are available right now.</p>
      <p v-if="talkError" role="alert">{{ talkError }}</p>
      <div class="plaza-live-actions">
        <RouterLink v-if="needsSignIn" class="plaza-talk" :to="{ path: '/app', query: { from: 'plaza' } }">Sign in to meet Gather users</RouterLink>
        <button v-else type="button" class="plaza-talk" :disabled="loadingVisitors" @click="loadVisitors">
          <Users :size="19" /> {{ loadingVisitors ? "Finding visitors…" : visitorError ? "Try again" : "Shuffle visitors" }}
        </button>
        <button type="button" class="plaza-jump" @click="openDialog(true)">Community board</button>
      </div>
    </div>
    <dialog ref="dialog" class="plaza-dialog" aria-labelledby="plaza-dialog-title" @close="returnFocus?.focus()">
      <button type="button" class="plaza-close" aria-label="Close plaza panel" @click="dialog?.close()"><X :size="22" /></button>
      <template v-if="showCommunity">
        <h3 id="plaza-dialog-title">Builders’ community</h3>
        <h4>Gather visitors</h4>
        <p v-if="needsSignIn">Sign in to see Gather accounts you can message.</p>
        <p v-else-if="loadingVisitors">Finding visitors…</p>
        <p v-else-if="!visitors.length">No visitors to show right now.</p>
        <ul v-else class="plaza-community plaza-visitor-list">
          <li v-for="visitor in visitors" :key="visitor.id">
            <img :src="legoAvatars[visitor.avatar]?.url" alt="" width="48" height="48" />
            <strong>{{ visitor.username }}</strong>
            <button class="plaza-jump" type="button" :disabled="talking" @click="talkToPlayer(visitor.id)">Message</button>
          </li>
        </ul>
        <p v-if="talkError" role="alert">{{ talkError }}</p>
        <template v-if="guides.length">
          <h4>Plaza guides</h4>
          <ul class="plaza-community">
            <li v-for="resident in guides" :key="resident.name">
              <img :src="resident.avatar.url" alt="" width="56" height="56" />
              <div><strong>{{ resident.name }}</strong><span>{{ resident.role }} · {{ resident.project }}</span></div>
            </li>
          </ul>
        </template>
      </template>
      <template v-else-if="conversation">
        <div class="plaza-person">
          <img :src="conversation.avatar.url" alt="" width="72" height="72" />
          <div><h3 id="plaza-dialog-title">{{ conversation.name }}</h3><p>{{ conversation.role }}</p></div>
        </div>
        <p class="plaza-line" aria-live="polite">{{ answered ? conversation.reply : conversation.line }}</p>
        <div class="plaza-dialog-actions">
          <button v-if="!answered" type="button" class="plaza-talk" @click="answered = true">What are you building?</button>
          <button v-if="conversation.name === 'Remy'" type="button" class="plaza-talk" @click="openDialog(true)"><Users :size="18" /> Open community board</button>
        </div>
      </template>
    </dialog>
  </div>
</template>

<style src="./brick-plaza.css"></style>
