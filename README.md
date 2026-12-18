# Tienda de Beats — Fase A: lista para vender (Vite + JavaScript vanilla)

Aplicación migrada de un único `galeria-beats.html` a Vite con módulos ES.
Sin frameworks: solo HTML, CSS y JavaScript vanilla.

- **STEP 1**: migración a Vite + módulos.
- **STEP 2**: acceso a datos aislado tras un adapter local.
- **Fase A**: preparada para desplegar en Vercel y vender con enlaces de Payhip.

## Comandos

```bash
npm install      # instalar dependencias (solo Vite)
npm run dev      # desarrollo en http://localhost:5173/
npm run build    # build de producción en dist/
npm run preview  # servir dist/ en http://localhost:4173/
```

> Si `npm` no se reconoce en PowerShell, usa `npm.cmd` o abre una terminal nueva.

## Estructura

```text
index.html              HTML principal (idioma en, metadatos sociales)
vercel.json             configuración de build para Vercel
public/
  covers/               portadas  .jpg  → se sirven en /covers/beat-001.jpg
  audio/                previews .mp3  → se sirven en /audio/night-shift.mp3
src/
  main.js               punto de entrada: arranca storefront + admin
  storefront.js         escena 3D, panel del beat, reproductor
  admin.js              dashboard, lista, formulario, ajustes, hash router
  styles/main.css       todo el CSS original, sin cambios
  data/seed.js          ★ FUENTE DE VERDAD del catálogo público
  lib/art.js            cover provisional generado con canvas
  lib/utils.js          utilidades compartidas ($, fmt, slugify, ...)
  audio/engine.js       reproductor + DEMO (sintetiza audio si no existe)
  services/
    dataAdapter.js      interfaz única de datos que usa la UI
    localAdapter.js     único punto que toca localStorage + IndexedDB
```

### Capas de datos (STEP 2)

```text
UI (storefront.js · admin.js · audio/engine.js)
  └──► dataAdapter.js     beats · ajustes · media   ← único import de la UI
          └──► localAdapter.js                      ← único que toca storage
                  ├──► localStorage  (shop:products, shop:settings)
                  └──► IndexedDB     (shop-media / m)
```

La UI solo conoce `dataAdapter`: ni `localStorage`, ni `IndexedDB`,
ni claves internas, ni el prefijo de referencia `media:`, ni los campos
`id` / `createdAt` / `updatedAt` (los decide el adapter).

## Cómo se vende

El botón **BUY no procesa pagos**: abre un enlace externo (`buyUrl`) que apunta a
**Payhip** (el monolito ya venía pensado así — la validación del admin se llama
literalmente *Payhip product URL*).

```text
Visitante pulsa BUY  ──►  payhip.com  ──►  pago  ──►  Payhip entrega WAV + licencia PDF
                              └── Payhip gestiona IVA, links de descarga y facturas
```

Tú nunca tocas tarjetas ni tienes responsabilidad PCI. **Ni hace falta backend de pagos.**

### Dónde vive cada archivo

| Archivo | Dónde va | ¿Se sube a la web? |
|---|---|---|
| WAV / AIFF master | **Payhip** (lo subes como producto) | **NO** — nunca al sitio |
| MP3 de preview (30 s) | `public/audio/` | Sí |
| Portada `.jpg` | `public/covers/` | Sí |

> Si metes WAVs en `public/` revientas el repo y el deploy. Los WAV solo viven en Payhip.

## ★ La fuente de verdad del catálogo es `src/data/seed.js`

Esto es lo más importante de toda esta fase y es fácil de confundirse:

```js
// dataAdapter.js — si el visitante no tiene nada guardado, carga el SEED del bundle
let list = localAdapter.kvGet("shop:products", null);
if(!list) list = SEED.map(...);
```

- **Los visitantes** reciben el catálogo embebido en el JS → **`seed.js`**.
- **El admin** escribe en `localStorage` → solo afecta **a tu navegador**.
- Por tanto: **lo que cambies en el admin NO llega a la tienda pública.**

### 🎛 El admin: existe **solo en local**

- El enlace de Admin está **oculto** en la web pública.
- Además la ruta `#/admin` **redirige a la tienda en todo dominio que no sea
  `localhost`** (`LOCAL_ADM` en `src/admin.js`). Es decir: **el admin no existe
  en producción**, ni siquiera escribiendo la URL a mano.

Se abre en local:

```bash
npm run dev
# → http://localhost:5173/#/admin
```

Desde ahí se cambian **covers, audios, precios, licencias, links de Payhip, BPM,
estado (draft/published/hidden)** y se **añaden beats nuevos** — todo lo del
formulario de 6 fieldsets.

### 📤 Botón `Export to project…` (dashboard)

Es lo que convierte el admin local en una publicación real. Escribe en tu carpeta
del proyecto:

| Destino | Contenido |
|---|---|
| `src/data/seed.js` | el catálogo completo, como objetos planos |
| `public/covers/` | los covers que subiste en el admin |
| `public/audio/` | los audios que subiste en el admin |

**¿Por qué saca también los ficheros?** Porque al subir un cover/audio el admin lo
guarda en **IndexedDB** con una referencia opaca `media:img-…`, y eso **solo existe
en tu navegador**. Si no lo exportaras, el visitante vería el fallback (`art()`) y
el audio demo. El export reescribe esas referencias a rutas reales:
`media:img-…` → `covers/beat-001.png`.

Pide elegir la **carpeta raíz del proyecto** (la que contiene `package.json`) y
funciona en **Chrome, Edge o Brave** (File System Access API).

> Tras exportar, `seed.js` queda como **objetos planos** (`const SEED = [ … ]`),
> sin el helper `beat(n,título,overrides)` — porque un beat creado en el admin
> puede tener un `id` que ese helper no podría regenerar. Puedes seguir tocándolo
> a mano, pero lo cómodo es **editar en el admin y reexportar**.

### Flujo completo para publicar un cambio

```bash
npm run dev                       # 1. admin local
#    → http://localhost:5173/#/admin
#    → editar beats → "Export to project…" → elegir la carpeta del proyecto
npm run build                     # 2. compila
git add .                         # 3. publica
git commit -m "update catalog"
git push                          # ← Vercel despliega solo (~40 s)
```

## Despliegue en Vercel

### 🟢 En producción

> **https://casino-eight-sepia.vercel.app**

| | |
|---|---|
| Proyecto Vercel | `casino` (equipo `alteregooffline-afk`, plan Hobby) |
| Dominio | `casino-eight-sepia.vercel.app` |
| Origen | GitHub `alteregooffline-afk/Casino` → `main` |
| Build | `npm run build` → `dist/` (fijado en `vercel.json`) |
| Estado | Ready |

La app usa **hash router** (`#/admin`), así que **no hace falta ninguna regla de rewrite**.

### Flujo de publicación

Cada `git push` a `main` despliega **solo**, en ~40 s:

```bash
git add .
git commit -m "Descripción del cambio"
git push          # ← Vercel construye y publica automáticamente
```

> Git está instalado como **MinGit portable** en
> `%LOCALAPPDATA%\Programs\Git\cmd` (añadido al PATH de usuario).
> **No** usa winget ni requiere permisos de administrador.

### Si hay que reconectar desde cero

```bash
git remote add origin https://github.com/alteregooffline-afk/Casino.git
git push -u origin main
# vercel.com → Add New… → Project → importa el repo → Deploy
```

> Vercel detecta Vite solo. Si prefieres la CLI: `npm i -g vercel` y `vercel`.

## ☁️ Catálogo en la nube (Supabase) — admin desde cualquier dispositivo

**El problema que resuelve:** sin backend, el admin solo escribe en el navegador donde
se abre (localStorage + IndexedDB), así que un cambio hecho en la laptop no se ve en el
link público ni en el móvil. Con Supabase el catálogo vive en una tabla y todos los
dispositivos leen lo mismo.

| Modo | Cómo se activa | Dónde viven los datos |
|---|---|---|
| **Local** (por defecto) | no hay `.env` | localStorage/IndexedDB de ese navegador |
| **Nube** | `.env` con `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` | tabla `beats` + buckets `covers`/`audio` de Supabase |

- La tienda pública lee el catálogo al cargar y **se actualiza sola** al volver a la
  pestaña: si publicaste algo desde otro dispositivo, recarga y lo muestra.
- `#/admin` deja de estar bloqueado en producción y **pide login** (email + contraseña).
  RLS exige además estar en la tabla `admins`: autenticarse no basta.
- `supabase-js` solo entra en el bundle cuando hay claves (import dinámico): en modo
  local la web sigue pesando lo mismo de siempre.
- Los ajustes del admin (nombre, moneda, duración por defecto) se quedan en el navegador:
  no hay tabla para ellos en el esquema.

**Paso a paso completo en [`SUPABASE-SETUP.md`](./SUPABASE-SETUP.md)** (crear proyecto →
ejecutar la migración → crear el usuario admin → claves). Resumen:

1. supabase.com → proyecto nuevo → **Project Settings → API**: copia *Project URL* y *anon public*.
2. **SQL Editor** → pega y ejecuta `supabase/migrations/20260101000000_init_store.sql`
   (crea `beats`, `beat_licenses`, `admins`, RLS y los buckets `covers`/`audio`).
3. **Authentication → Sign In / Providers → Email**: desactiva *Allow new users to sign up*.
   **Users → Add user** (marca *Auto Confirm*) y conviértelo en admin con el `insert into public.admins` del SETUP.
4. `cp .env.example .env` y rellena las dos claves (`.env` está en `.gitignore`).
5. **Vercel → Settings → Environment Variables**: añade las mismas dos variables
   (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) y redeploya — sin esto la web
   publicada seguiría en modo local.
6. Abre `https://casino-eight-sepia.vercel.app/#/admin`, entra con tu usuario y pulsa
   **Import catalog from seed.js** para pasar los 7 beats a la nube.

## ☑ Checklist antes de lanzar

- [x] **Audio real**: los 7 MP3 de preview (30 s) están en `public/audio/` y
      `seed.js` apunta a ellos. Se generaron desde los masters con
      `node scripts/make-previews.mjs <manifest.json> public/audio` (corte exacto
      en frontera de frame, sin instalar nada) — los masters **no** están en el repo.
      **`DEMO=false`** en `src/audio/engine.js:5`: si falta un fichero el panel
      dice *PREVIEW UNAVAILABLE* en vez de sintetizar un tono.
- [x] **Portadas reales**: `public/covers/beat-001.jpg` … `beat-007.jpg` están y
      coinciden con `seed.js` (verificado: 0 problemas de cover).
- [x] **URLs de Payhip reales** en `seed.js` — las 7 apuntan a `payhip.com/buy?…`
      reales; ninguna queda en `DEMO` ni en `null`.
      ⚠ El orden de las variantes se reasignó el 2026-12-17 (lista del usuario):
      **confirmar con la compra de prueba** que cada BUY abre el beat correcto.
- [x] **Tu nombre artístico**: el sitio dice **Zeven** en el `<title>`, en la meta
      description, en `og:title` y en `dataAdapter.js` (`DEFAULTS.producer`).
- [x] **`og:image` + `canonical` + `og:url`**: añadidos en `index.html` apuntando a
      `https://casino-eight-sepia.vercel.app/` y a `covers/beat-001.jpg`
      (más `twitter:image` y `twitter:card=summary_large_image`).
- [ ] **Compra de prueba real** de principio a fin con tarjeta en Payhip.
- [x] **Páginas legales**: `public/legal.html` con términos, privacidad, reembolsos
      y acuerdo de licencia, enlazado desde la cabecera de la tienda, con
      `7evenoffline@gmail.com` como contacto. Pendiente: revisión legal.
- [x] **Enlace Admin**: oculto en la cabecera **y** bloqueado en producción
      (`#/admin` redirige a la tienda en cualquier dominio que no sea
      `localhost`). Uso real: `npm run dev` → `localhost:5173/#/admin`.

> **`npm run check`** valida el catálogo: cover, audio, `buyUrl` https y precio de
> cada beat, y avisa si `DEMO` sigue en `true`. Sale con código 1 si falta material.

## Estado

- **🟢 ADMIN LOCAL CON EXPORTACIÓN**: el admin (`#/admin`) **solo funciona en
  `localhost`** — en producción redirige a la tienda, así que no hay panel
  público. Nuevo botón **`Export to project…`** en el dashboard: escribe
  `src/data/seed.js` + extrae los covers/audios de IndexedDB a
  `public/covers/` y `public/audio/`, reescribiendo `media:…` → rutas reales.
  Verificado: 12 beats, `JSON.parse` correcto, mapeo inverso de estado
  (`coming-soon`/`sold`/`hidden`), extracción de media (252 B escritos),
  0 errores de consola.
- **🟢 DESPLEGADO EN PRODUCCIÓN**: https://casino-eight-sepia.vercel.app
  — proyecto Vercel `casino`, rama `main`, build `npm run build` → `dist/`.
  Verificado en vivo: `lang="en"`, 11 CDs, panel, botón BUY activo, 0 errores JS.
  Los covers ya **no** dan 404: `public/covers/beat-001.jpg` … `beat-007.jpg`
  están en el repo y se sirven en `/covers/`.
- **Fase A COMPLETADA**: `index.html` en inglés (`lang="en"`), metadatos sociales
  (OG + Twitter), enlace Admin oculto, estructura `public/covers` + `public/audio`,
  `vercel.json` configurado y documentación de despliegue. `npm run build` pasa.
- **Checklist de lanzamiento actualizado**: audio real (7 previews de 30 s),
  portadas, `DEMO=false`, URLs de Payhip, nombre artístico (Zeven),
  `og:image`/`canonical`/`og:url` y la página legal `/legal.html` están hechos.
  Sigue pendiente solo la **compra de prueba** en Payhip.
- Step 1 COMPLETADO: `npm install`, `npm run build` y `npm run dev` funcionan.
- Step 2 COMPLETADO: acceso a datos aislado tras `dataAdapter` → `localAdapter`.
  Interfaz: `getBeats · getBeat · getPublishedBeats · createBeat · updateBeat ·
  deleteBeat · publishBeat · unpublishBeat · uniqueSlug · subscribe ·
  getSettings · updateSettings · getMedia · saveMedia · deleteMedia`.
- Datos locales intactos: localStorage, IndexedDB, SEED y DEMO siguen activos.
  Las claves `shop:products` y `shop:settings` no cambiaron: los datos existentes se conservan.
- **Pendiente para vender**: ver *Checklist antes de lanzar* — solo queda la
  **compra de prueba** en Payhip (y la revisión legal de `/legal.html`).
- Supabase NO conectado. Para conectarlo: crear `supabaseAdapter.js` con la misma
  interfaz que `localAdapter.js` y cambiar el import en `dataAdapter.js`.
  **Pendiente:** el adapter es síncrono para beats/ajustes (localStorage) y Supabase es
  asíncrono — habrá que convertir la interfaz a Promises y añadir `await` en la UI.
  Supabase **no** procesa pagos: para cobrar hace falta Payhip o igualmente Stripe.

## Referencia

`Galería de beats, etapa 4.html` es el monolito original, conservado como respaldo.
