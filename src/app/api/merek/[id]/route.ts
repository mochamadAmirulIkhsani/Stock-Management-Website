import {
  createLookupItemHandlers,
  MEREK_LOOKUP_CONFIG,
} from "@/lib/lookup-routes";

export const { PATCH, DELETE } = createLookupItemHandlers(MEREK_LOOKUP_CONFIG);
