import { createApp } from "vue";
import { createPinia } from "pinia";
import { createRouter, createWebHistory } from "vue-router";
import { QueryClient, VueQueryPlugin } from "@tanstack/vue-query";
import App from "./App.vue";
import "./install";
import "./style.css";
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } },
});
const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: "/",
      component: () => import("./views/LandingView.vue"),
      meta: { title: "TOTO — A little closer." },
    },
    {
      path: "/app",
      component: () => {
        void import("./chat-startup")
          .then(({ currentUserOptions }) => queryClient.prefetchQuery(currentUserOptions(queryClient)))
          .catch(() => {});
        return import("./views/ChatView.vue");
      },
      meta: { title: "Messages — TOTO" },
    },
    ...["recover", "reset"].map(action => ({
      path: `/account/${action}`,
      component: () => import("./views/PasswordRecoveryView.vue"),
      meta: { title: "Account recovery — TOTO" },
    })),
    { path: "/chat", redirect: "/app" },
    { path: "/:pathMatch(.*)*", redirect: "/" },
  ],
  scrollBehavior(to, from) {
    if (to.path !== from.path) return { top: 0 };
    if (to.hash && !to.hash.includes("=")) return { el: to.hash, behavior: "smooth" };
  },
});
router.afterEach((to) => {
  document.title = String(to.meta.title ?? "TOTO");
});
createApp(App)
  .use(createPinia())
  .use(router)
  .use(VueQueryPlugin, { queryClient })
  .mount("#app");
