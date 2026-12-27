import { createLookupCollectionHandlers, SATUAN_LOOKUP_CONFIG } from "@/lib/lookup-routes";

export const { GET, POST } = createLookupCollectionHandlers(SATUAN_LOOKUP_CONFIG);
