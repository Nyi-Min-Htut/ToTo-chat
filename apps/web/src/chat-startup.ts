import { queryOptions, type QueryClient } from "@tanstack/vue-query";
import { startupUserResponseSchema, userResponseSchema } from "@chat/contracts";
import { api } from "./api";

export function currentUserOptions(client: QueryClient) {
  return queryOptions({
    queryKey: ["me"],
    staleTime: 30_000,
    retry: false,
    retryOnMount: false,
    async queryFn({ signal }) {
      const options = { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) };
      if (client.getQueryData(["conversations"])) {
        return api("/auth/me", options, userResponseSchema);
      }
      const { conversations, ...user } = await api("/auth/me?include=conversations", options, startupUserResponseSchema);
      if (conversations && !client.getQueryData(["conversations"])) {
        client.setQueryData(["conversations"], conversations);
      }
      return user;
    },
  });
}
