<script setup lang="ts">
import { computed, ref } from "vue";
import { ArrowUp, Clock3, Gamepad2, MessageCircle, Paperclip, Pause, Play, Plus, Radio } from "lucide-vue-next";
import { legoAvatars } from "@chat/contracts/avatars";
import BrickPlaza from "../components/BrickPlaza.vue";
import MotionScene from "../components/MotionScene.vue";
import ThemePicker from "../components/ThemePicker.vue";
import { usePreferences } from "../state";

const preferences = usePreferences();
const selected = ref(0);
const explorer = computed(() => legoAvatars[selected.value]!);
const demonstration = ref(false);
</script>

<template>
  <div class="landing gather-landing">
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="gather-nav">
      <RouterLink to="/" class="wordmark" aria-label="Gather home">
        <span class="brand-symbol"><MessageCircle :size="18" /></span>gather<span class="brand-period">.</span>
      </RouterLink>
      <nav aria-label="Main navigation">
        <a href="#crew">Avatars</a>
        <a href="#plaza">Brick Plaza</a>
        <a href="/guide.html">Guide</a>
      </nav>
      <div class="gather-nav-actions">
        <ThemePicker />
        <RouterLink to="/app" class="gather-pill gather-secondary">Sign in</RouterLink>
      </div>
    </header>

    <main id="main">
      <section class="launch-hero">
        <div class="launch-copy">
          <h1>Drop in.<br /> <em>Say hello.</em></h1>
          <p>Chat live with friends, send voice notes and files, and pick a LEGO-style avatar. Messages expire 24 hours after sending.</p>
          <div class="launch-actions">
            <RouterLink to="/app?mode=register" class="gather-pill gather-primary">Create an account</RouterLink>
            <a href="#plaza" class="gather-pill gather-secondary"><Gamepad2 :size="19" /> Explore Brick Plaza</a>
          </div>
        </div>

        <div class="launch-scene">
          <div class="portal-world" aria-hidden="true">
            <div class="portal-floor"></div>
            <div class="portal-depth">
              <span v-for="ring in 4" :key="ring" class="portal-ring" :style="{ '--ring': ring }"></span>
            </div>
            <img class="portal-portrait" :src="explorer.url" alt="" width="256" height="256" fetchpriority="high" />
            <span class="portal-brick portal-brick-pink"></span>
            <span class="portal-brick portal-brick-blue"></span>
          </div>
          <aside class="portal-chat" aria-label="Interactive chat preview">
            <div class="portal-chat-person"><img :src="legoAvatars[1].url" alt="" width="36" height="36" />
              <div><strong>Jamie</strong><small>Chat preview</small></div>
            </div>
            <p>Meet you inside? <span aria-hidden="true">✦</span></p>
            <p v-if="demonstration" class="portal-message-sent" aria-live="polite">On my way!</p>
            <button type="button" class="portal-compose" :aria-label="demonstration ? 'Reset chat preview' : 'Send preview message'"
              @click="demonstration = !demonstration">
              {{ demonstration ? "Try again" : "On my way!" }}
              <span><ArrowUp :size="17" /></span>
            </button>
          </aside>
          <button type="button" class="portal-motion" :aria-pressed="preferences.motion"
            :aria-label="preferences.motion ? 'Pause landing animation' : 'Enable landing animation'"
            @click="preferences.motion = !preferences.motion">
            <Pause v-if="preferences.motion" :size="17" /><Play v-else :size="17" />
          </button>
        </div>
      </section>

      <section id="crew" class="gather-section gather-crew">
        <div class="gather-section-intro">
          <h2>Meet the crew.</h2>
          <p>Choose your character for Brick Plaza. In Gather, you can change your profile picture anytime.</p>
        </div>
        <div class="crew-portraits" role="group" aria-label="Choose your plaza character">
          <button v-for="(avatar, index) in legoAvatars" :key="avatar.url" type="button" :aria-pressed="index === selected" @click="selected = index">
            <img :src="avatar.url" alt="" width="256" height="256" loading="lazy" />
            <span>{{ avatar.name }}</span>
          </button>
        </div>
      </section>

      <section id="plaza" class="gather-section plaza-section">
        <div class="gather-section-intro">
          <h2>Brick Plaza</h2>
          <p>Explore the clubhouse or sign in to meet up to five randomly selected Gather users. Walk up to a visitor or use the community board to start a real chat.</p>
          <p id="plaza-help">Focus the plaza and use WASD or the arrow keys to run, Space to jump, and E to talk. On touch, use the buttons below the plaza.</p>
        </div>
        <BrickPlaza :avatar="explorer" />
      </section>

      <section class="gather-section gather-features" aria-labelledby="gather-features-title">
        <h2 id="gather-features-title">What you can do in Gather</h2>
        <div>
          <article><Radio :size="23" /><h3>Chat live</h3><p>Find friends by username, see when they’re typing, and reply with messages, reactions, and stickers.</p></article>
          <article><Paperclip :size="23" /><h3>Share more than text</h3><p>Send voice notes, photos, videos, and files. Use My devices to move files between your own devices.</p></article>
          <article><Clock3 :size="23" /><h3>Keep it to 24 hours</h3><p>Messages and stored attachments expire 24 hours after sending. Files you download stay on your device.</p></article>
        </div>
      </section>

      <MotionScene />

      <section class="gather-section gather-questions">
        <h2>Good to know</h2>
        <div>
          <details><summary>How do I start a conversation?<Plus :size="20" /></summary><p>Create an account, select New conversation, and search for your friend’s Gather username.</p></details>
          <details><summary>Can I use more than one device?<Plus :size="20" /></summary><p>Yes. Sign in to the same Gather account on each device. You can also open My devices to send a file to yourself.</p></details>
          <details><summary>Can I change my avatar?<Plus :size="20" /></summary><p>Yes. Select your profile picture in the conversation list, then choose another portrait or use your initials.</p></details>
        </div>
      </section>
    </main>
    <footer class="gather-footer">
      <RouterLink to="/" class="wordmark" aria-label="Gather home">gather<span class="brand-period">.</span></RouterLink>
      <a href="/guide.html">Read the guide</a>
      <RouterLink to="/app">Open chat</RouterLink>
    </footer>
  </div>
</template>

<style src="./landing.css"></style>
