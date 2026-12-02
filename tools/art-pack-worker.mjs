// Art packs (#531): a service worker that answers the page's /art/<key> requests with the player's picture
// for that key while the pack is on; every other request, and any failure, goes to the shipped art as before,
// so a broken pack never stops the game. The page asks for shipped art itself with X-POR-Shipped.
import { packPicture } from "./art-pack-store.mjs";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== location.origin || !url.pathname.startsWith("/art/") || event.request.headers.get("X-POR-Shipped")) return;
  const key = decodeURIComponent(url.pathname.slice(5));
  event.respondWith(packPicture(key).catch(() => undefined).then((blob) =>
    blob instanceof Blob ? new Response(blob, { headers: { "content-type": "image/png" } }) : fetch(event.request)));
});
