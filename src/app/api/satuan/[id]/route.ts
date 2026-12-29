import { createLookupItemHandlers, SATUAN_LOOKUP_CONFIG } from "@/lib/lookup-routes";

export const { PATCH, DELETE } = createLookupItemHandlers(SATUAN_LOOKUP_CONFIG);
