import { createLookupItemHandlers, KATEGORI_LOOKUP_CONFIG } from "@/lib/lookup-routes";

export const { PATCH, DELETE } = createLookupItemHandlers(KATEGORI_LOOKUP_CONFIG);
