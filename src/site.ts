import { del, get, list, put } from "@vercel/blob";
import { isPublic } from "./github.ts";
import { createHub, type Store } from "./hub.ts";

const access = "private";

const store: Store = {
  put: async (path, text) => {
    await put(path, text, { access, allowOverwrite: true, contentType: "application/json" });
  },
  get: async (path) => {
    const found = await get(path, { access, useCache: false });
    return found?.stream ? new Response(found.stream).text() : undefined;
  },
  list: async (prefix, limit) => (await list({ prefix, limit })).blobs.map((blob) => blob.pathname),
  remove: (paths) => del(paths),
};

/** The notice board as it runs on the public site. */
export const site = createHub({ store, isPublic });
