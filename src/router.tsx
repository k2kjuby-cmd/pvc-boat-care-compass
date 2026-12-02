import { QueryClient, dehydrate, hydrate } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    dehydrate: () => ({ queryState: JSON.stringify(dehydrate(queryClient, { shouldDehydrateQuery: q => q.state.status === "success" && ["site-settings", "catalog", "taxonomy", "product", "articles", "article"].includes(String(q.queryKey[0])) })) }),
    hydrate: (state) => { hydrate(queryClient, JSON.parse(state.queryState)); },
  });

  return router;
};
