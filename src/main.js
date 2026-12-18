/* STEP 1: punto de entrada de la app Vite (JavaScript vanilla).
   El orden importa: primero el catálogo en memoria (Supabase o local) y DESPUÉS
   se cargan la tienda y el admin — por eso las importaciones son dinámicas. */
import { dataAdapter } from "./services/dataAdapter.js";

await dataAdapter.init();

const { initStorefront } = await import("./storefront.js");
const { route } = await import("./admin.js");

initStorefront();
route();

/* La tienda pública se actualiza sola: al volver a la pestaña se vuelve a leer el
   backend y, si el catálogo cambió (desde otro dispositivo), se recarga la página.
   Nunca se recarga encima del admin, para no perder una edición a medias. */
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible") return;
  if (!dataAdapter.isRemote()) return;
  if (document.getElementById("adm")?.hidden === false) return;
  if (await dataAdapter.refresh()) location.reload();
});
