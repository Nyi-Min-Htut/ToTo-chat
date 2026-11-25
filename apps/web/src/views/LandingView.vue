<script setup lang="ts">
import { ref } from "vue";
import {
  ArrowUpRight,
  ArrowRight,
  ArrowUp,
  Check,
  MessageCircle,
  Layers,
  Radio,
  ChevronDown,
  BookOpen,
} from "lucide-vue-next";
import MotionScene from "../components/MotionScene.vue";
import { profileAvatars } from "@chat/contracts/avatars";
import ProfileAvatar from "../components/ProfileAvatar.vue";
import ThemePicker from "../components/ThemePicker.vue";
import InstallButton from "../components/InstallButton.vue";
const demoSent = ref(false);
const faqs = [
  { q: "Who can open a direct chat?", a: "TOTO checks that your account is one of the two participants before serving their messages." },
  { q: "When do messages disappear?", a: "Chat history and attachments expire 24 hours after sending. Downloads and screenshots can still be kept by the recipient." },
  { q: "How are messages protected?", a: "HTTPS protects messages in transit. New messages are encrypted in storage, and the TOTO server can decrypt them." },
  { q: "How do I use moods?", a: "Choose Mood at the top of a chat to play a three-second effect on your screen." },
];
</script>
<template>
  <div class="landing">
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="site-nav page-width">
      <RouterLink to="/" class="wordmark" aria-label="TOTO home"
        ><span class="brand-symbol"
          ><MessageCircle :size="18" :stroke-width="2" /></span
        >TOTO<span class="brand-period">.</span></RouterLink
      >
      <nav aria-label="Main navigation">
        <a href="#thoughtful">The little things</a
        ><a href="/guide.html">Guide <ArrowUpRight :size="13" /></a>
      </nav>
      <div class="nav-actions">
        <ThemePicker />
        <RouterLink to="/app" class="nav-signin">Sign in</RouterLink
        ><RouterLink
          to="/app?mode=register"
          class="button button-dark button-small"
          >Get started <ArrowUpRight :size="15"
        /></RouterLink>
      </div>
    </header>
    <main id="main">
      <section class="hero page-width">
        <div class="hero-copy">
          <h1>Chat one to one.<br /><em>Messages expire in 24 hours.</em></h1>
          <p>Send texts, photos, and voice notes to people you know.</p>
          <div class="hero-actions">
            <RouterLink to="/app?mode=register" class="button button-dark"
              >Start chatting <ArrowUpRight :size="18" /></RouterLink
            ><a href="/guide.html" class="quiet-link"
              >Read the guide <ArrowRight :size="16"
            /></a>
          </div>
          <div class="hero-install"><InstallButton /></div>
          <div class="hero-note">
            <ProfileAvatar v-for="avatar in profileAvatars.slice(0, 3)" :key="avatar.url" class="mini-avatar" :name="avatar.name" :url="avatar.url" />
            <span>Small hellos. Real conversations.</span>
          </div>
        </div>
        <div class="hero-art">
          <div class="orbit orbit-one"></div>
          <div class="orbit orbit-two"></div>
          <span class="art-spark spark-one">✳</span
          ><span class="art-spark spark-two">+</span>
          <div class="demo-window">
            <div class="demo-top">
              <div class="demo-person">
                <ProfileAvatar name="Jamie" :url="profileAvatars[0].url" />
                <div>
                  <strong>Jamie</strong
                  ><span><i class="status-dot"></i> Here with you</span>
                </div>
              </div>
              <span class="demo-tag">A LITTLE PREVIEW</span>
            </div>
            <div class="demo-body">
              <span class="date-divider">TODAY</span>
              <div class="demo-bubble">
                Same place, same time? ☕<span>10:41</span>
              </div>
              <div class="demo-bubble mine">
                Wouldn’t miss it.<span>10:42 <Check :size="12" /></span>
              </div>
              <div class="demo-bubble">
                Good. I have so much to tell you.<span>10:42</span>
              </div>
              <div v-if="demoSent" class="demo-bubble mine demo-new">
                See you there!<span>Just now <Check :size="12" /></span>
              </div>
              <div
                v-else
                class="demo-typing"
                aria-label="Illustrative typing indicator"
              >
                <i></i><i></i><i></i>
              </div>
            </div>
            <button
              class="demo-composer"
              @click="demoSent = !demoSent"
              :aria-label="
                demoSent ? 'Reset message preview' : 'Try the message preview'
              "
            >
              <span>{{
                demoSent ? "A little hello goes a long way." : "See you there!"
              }}</span
              ><span class="demo-send"><ArrowUp :size="18" /></span>
            </button>
          </div>
          <div class="floating-note">
            <span class="note-check"><Check :size="14" /></span>
            <div>
              Right where you left off.<small
                >History from the last 24 hours.</small
              >
            </div>
          </div>
          <p class="demo-disclaimer">
            An illustrative conversation. Try the send button.
          </p>
        </div>
      </section>
      <MotionScene />
      <div class="landing-strip page-width">
        <span>LESS SCROLLING. MORE CATCHING UP.</span
        ><a href="#thoughtful"
          >Made for the moments in between <ChevronDown :size="15"
        /></a>
      </div>
      <section id="thoughtful" class="thoughtful page-width">
        <div class="section-heading"><h2>Chat privacy</h2></div>
        <div class="feature-grid">
          <article>
            <span class="feature-icon"><MessageCircle :size="22" :stroke-width="1.4" /></span>
            <h3>Two participants</h3>
            <p>Only the two signed-in participants can open a direct chat.</p>
          </article>
          <article>
            <span class="feature-icon"><Layers :size="22" :stroke-width="1.4" /></span>
            <h3>24-hour history</h3>
            <p>Messages and attachments expire 24 hours after you send them.</p>
          </article>
          <article>
            <span class="feature-icon"><Radio :size="22" :stroke-width="1.4" /></span>
            <h3>Encrypted storage</h3>
            <p>New message text, voice notes, and file contents are encrypted in storage. The server holds the key.</p>
          </article>
        </div>
      </section>
      <section class="begin-section">
        <div class="page-width begin-layout">
          <div>
            <span class="eyebrow">ONE GOOD CONVERSATION AT A TIME</span>
            <h2>From “hey” to<br /><em>“tell me everything.”</em></h2>
            <RouterLink to="/app?mode=register" class="quiet-link"
              >Make yourself at home <ArrowUpRight :size="18"
            /></RouterLink>
          </div>
          <ol class="begin-steps">
            <li>
              <span>01</span>
              <div>
                <h3>A name that’s yours.</h3>
                <p>
                  Create an account and choose a username your friends can find.
                </p>
              </div>
            </li>
            <li>
              <span>02</span>
              <div>
                <h3>Find a familiar face.</h3>
                <p>Search their username and open your own conversation.</p>
              </div>
            </li>
            <li>
              <span>03</span>
              <div>
                <h3>Start with a little hello.</h3>
                <p>Send your first message. The rest is up to you.</p>
              </div>
            </li>
          </ol>
        </div>
      </section>
      <section class="faq-section page-width">
        <div>
          <span class="eyebrow">A FEW THINGS TO KNOW</span>
          <h2>Glad you asked.</h2>
          <a href="/guide.html" class="quiet-link"
            ><BookOpen :size="16" /> Read the full guide
            <ArrowUpRight :size="14"
          /></a>
        </div>
        <div class="faq-list">
          <details v-for="item in faqs" :key="item.q">
            <summary>{{ item.q }}<Plus :size="17" /></summary>
            <p>{{ item.a }}</p>
          </details>
        </div>
      </section>
      <section class="closing page-width">
        <span class="closing-star">✳</span>
        <h2>Your people.<br /><em>A little closer.</em></h2>
        <RouterLink to="/app?mode=register" class="button button-dark"
          >Start a conversation <ArrowUpRight :size="18" /></RouterLink
        ><span class="closing-caption">MAKE SOMEONE’S DAY. SAY HELLO.</span>
      </section>
    </main>
    <footer class="site-footer page-width">
      <RouterLink to="/" class="wordmark"
        >TOTO<span class="brand-period">.</span></RouterLink
      ><span>A quieter place to keep in touch.</span>
      <div>
        <a href="/guide.html">The guide <ArrowUpRight :size="13" /></a
        ><RouterLink to="/app"
          >Open TOTO <ArrowUpRight :size="13"
        /></RouterLink>
      </div>
    </footer>
  </div>
</template>
