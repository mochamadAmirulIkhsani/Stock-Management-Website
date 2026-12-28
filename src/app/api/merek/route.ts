import {
  createLookupCollectionHandlers,
  MEREK_LOOKUP_CONFIG,
} from "@/lib/lookup-routes";

export const { GET, POST } = createLookupCollectionHandlers(MEREK_LOOKUP_CONFIG);
