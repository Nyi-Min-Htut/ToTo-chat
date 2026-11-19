import { createApp } from "vue";
import { createPinia } from "pinia";
import { createRouter, createWebHistory } from "vue-router";
import { VueQueryPlugin } from "@tanstack/vue-query";
import App from "./App.vue";
import "./style.css";
const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: "/",
      component: () => import("./views/LandingView.vue"),
      meta: { title: "Gather — Live chat with friends" },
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
    if (to.hash) return { el: to.hash };
    if (to.path !== from.path) return { top: 0 };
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
