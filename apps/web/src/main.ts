import { createApp } from "vue";
import { createPinia } from "pinia";
import { createRouter, createWebHistory } from "vue-router";
import { VueQueryPlugin } from "@tanstack/vue-query";
import App from "./App.vue";
import LandingView from "./views/LandingView.vue";
import "./style.css";
const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: "/",
      component: LandingView,
      meta: { title: "Gather — A little closer." },
    },
    {
      path: "/app",
      component: () => import("./views/ChatView.vue"),
      meta: { title: "Messages — Gather" },
    },
    { path: "/chat", redirect: "/app" },
    { path: "/:pathMatch(.*)*", redirect: "/" },
  ],
  scrollBehavior(to, from) {
    if (to.path !== from.path) return { top: 0 };
    if (to.hash) return { el: to.hash, behavior: "smooth" };
  },
});
router.afterEach((to) => {
  document.title = String(to.meta.title ?? "Gather");
});
createApp(App)
  .use(createPinia())
  .use(router)
  .use(VueQueryPlugin, {
    queryClientConfig: {
      defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } },
    },
  })
  .mount("#app");
