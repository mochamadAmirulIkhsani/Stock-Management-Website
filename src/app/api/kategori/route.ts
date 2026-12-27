import { createLookupCollectionHandlers, KATEGORI_LOOKUP_CONFIG } from "@/lib/lookup-routes";

export const { GET, POST } = createLookupCollectionHandlers(KATEGORI_LOOKUP_CONFIG);
