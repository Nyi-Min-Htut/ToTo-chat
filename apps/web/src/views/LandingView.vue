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
  Plus,
  Sun,
  Moon,
  BookOpen,
} from "lucide-vue-next";
import VibePicker from "../components/VibePicker.vue";
import MotionScene from "../components/MotionScene.vue";
import ThemePicker from "../components/ThemePicker.vue";
import { usePreferences } from "../state";
const preferences = usePreferences();
const demoSent = ref(false);
const faqs = [
  {
    q: "How do I start a conversation?",
    a: "Create your account, choose New conversation, and search for a friend by username. Select them and say hello. They’ll need a Gather account too.",
  },
  {
    q: "Will my messages be here when I come back?",
    a: "Yes. Messages are saved before they’re sent to connected participants. When you return, your conversation history loads again. Failed, unsent drafts stay only in the open tab.",
  },
  {
    q: "Can I use Gather in more than one tab?",
    a: "Yes. Your connected tabs receive new messages together. To try two different accounts, use separate browser profiles or a normal and private window.",
  },
  {
    q: "What is available today?",
    a: "The app offers direct text chat, username search, earlier message history, replies, edits and deletes, live typing and presence, voice notes, automatic sticker suggestions, message reactions, emoji suggestions, and four color themes with light or dark mode. Additional backend APIs are explained in the guide. Photos, videos, and files can be shared in chats or your private My devices space. Calls are not available.",
  },
];
</script>
<template>
  <div class="landing">
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="site-nav page-width">
      <RouterLink to="/" class="wordmark" aria-label="Gather home"
        ><span class="brand-symbol"
          ><MessageCircle :size="18" :stroke-width="2" /></span
        >gather<span class="brand-period">.</span></RouterLink
      >
      <nav aria-label="Main navigation">
        <a href="#thoughtful">The little things</a
        ><a href="/guide.html">How it works <ArrowUpRight :size="13" /></a>
      </nav>
      <div class="nav-actions">
        <ThemePicker />
        <button
          class="icon-button theme-button"
          @click="preferences.dark = !preferences.dark"
          :aria-label="preferences.dark ? 'Use light theme' : 'Use dark theme'"
        >
          <Sun v-if="preferences.dark" :size="17" /><Moon
            v-else
            :size="17"
          /></button
        ><RouterLink to="/app" class="nav-signin">Sign in</RouterLink
        ><RouterLink
          to="/app?mode=register"
          class="button button-dark button-small"
          >Get started <ArrowUpRight :size="15"
        /></RouterLink>
      </div>
    </header>
    <div class="landing-vibes page-width"><VibePicker /></div>
    <main id="main">
      <section class="hero page-width">
        <div class="hero-copy">
          <div class="eyebrow">
            <span class="tiny-line"></span> A SPACE FOR YOUR PEOPLE
          </div>
          <h1>A little hello.<br />A lot of <em>connection.</em></h1>
          <p>
            Good conversations don’t need much.<br class="desktop-break" />
            Just your people, a little space, and a place to begin.
          </p>
          <div class="hero-actions">
            <RouterLink to="/app?mode=register" class="button button-dark"
              >Find your people <ArrowUpRight :size="18" /></RouterLink
            ><a href="/guide.html" class="quiet-link"
              >Take a look around <ArrowRight :size="16"
            /></a>
          </div>
          <div class="hero-note">
            <span class="mini-avatar peach">A</span
            ><span class="mini-avatar sage">B</span
            ><span class="mini-avatar lilac">Y</span
            ><span>Small hellos. Real conversations.</span>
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
                <span class="avatar peach">J</span>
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
                >Your conversations, kept close.</small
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
        <div class="section-heading">
          <span class="eyebrow">NOTHING IN THE WAY</span>
          <h2>
            Everything a conversation needs.<br /><em
              >Room to breathe included.</em
            >
          </h2>
          <p>
            A considered space for everyday connection.<br />Simple where it
            should be. Thoughtful where it matters.
          </p>
        </div>
        <div class="feature-grid">
          <article>
            <span class="feature-icon"
              ><Radio :size="22" :stroke-width="1.4" /></span
            ><span class="feature-number">01 / IN THE MOMENT</span>
            <h3>A reply away.</h3>
            <p>
              Messages arrive as they happen. When your people are connected,
              the conversation keeps moving.
            </p>
            <div class="feature-foot">
              <span class="status-dot"></span> Live conversations
            </div>
          </article>
          <article>
            <span class="feature-icon"
              ><Layers :size="22" :stroke-width="1.4" /></span
            ><span class="feature-number">02 / ALWAYS FAMILIAR</span>
            <h3>Pick up where you left off.</h3>
            <p>
              Your saved history comes with you. Reopen a conversation, find an
              earlier message, and carry on.
            </p>
            <div class="feature-foot">
              <Check :size="13" /> Saved before it’s shared
            </div>
          </article>
          <article>
            <span class="feature-icon"
              ><MessageCircle :size="22" :stroke-width="1.4" /></span
            ><span class="feature-number">03 / JUST ENOUGH</span>
            <h3>A quieter kind of chat.</h3>
            <p>
              A clean list. A familiar name. A little hello. Everything is
              designed to make the next step feel natural.
            </p>
            <div class="feature-foot">
              <Plus :size="13" /> Less to learn, more to say
            </div>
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
        >gather<span class="brand-period">.</span></RouterLink
      ><span>A quieter place to keep in touch.</span>
      <div>
        <a href="/guide.html">The guide <ArrowUpRight :size="13" /></a
        ><RouterLink to="/app"
          >Open Gather <ArrowUpRight :size="13"
        /></RouterLink>
      </div>
    </footer>
  </div>
</template>
