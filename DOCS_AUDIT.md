# Auditoría de documentación de CyberClock

**Fecha:** 2026-12-06 (auditoría) · 2026-12-07 (correcciones aplicadas)
**Commit auditado:** `e411f74` (`master`, alineado con `origin/master`)
**Alcance:** `README.md`, `README.es.md`, `CHANGELOG.md`, `PRIVACY*.md`, `AI-DISCLOSURE*.md`, `docs/`, wiki local `../CyberClock.wiki/`, `.github/release-template.md`, manifiestos `winget-*.yaml`, `bump_version.ps1`
**Aplicado:** todos los hallazgos excepto los de winget (excluidos por indicación de Carlos). El detalle de qué se corrigió y qué se descartó está al final de este documento.

Método: cada afirmación se contrastó con el código, los catálogos de idioma, `tauri.conf.json`, los flujos de CI y el instalador compilado. También se ejecutaron las comprobaciones del propio proyecto.

| Comprobación | Resultado |
|---|---|
| `node scripts/smoke.mjs` | PASS (instalador 1.16.4, 6 idiomas, catálogo de suite, archivos ignorados) |
| `node scripts/check-i18n.mjs` | PASS (6 idiomas, 1075 claves cada uno) |
| `npm test` | PASS (28 pruebas) |
| `node .github/scripts/validate-release-summary.mjs` | PASS (29 palabras) |

**Resumen:** 40 problemas reales, 0 críticos, 10 de prioridad alta, 21 de prioridad media y 9 de prioridad baja. Tres hallazgos iniciales resultaron falsos positivos al contrastarlos con el código y los releases publicados (F1 fechas, F2 versiones sin publicar, C7 conteo de tonos) y quedan documentados como descartados, no como arreglos. El patrón dominante: la wiki quedó desfasada respecto a las funciones que cambiaron entre 1.7 y 1.18 (intervalos de campanada, zoom, posponer, respaldos), y las páginas en español enlazaban a las páginas en inglés.

Prioridades: **P1** afirmación falsa que un usuario puede comprobar y que le lleva a error; **P2** dato impreciso o desactualizado; **P3** pulido, terminología y enlaces menores.

---

## 1. Requisitos y compilación

### A1. Rust mínimo documentado es falso (P1)

- **Archivos:** `README.md:302`, `README.es.md:302`, `../CyberClock.wiki/Installation-and-Setup.md:10` (tabla de requisitos), `../CyberClock.wiki/Installation-and-Setup-es.md:10`, `src-tauri/Cargo.toml:9`
- **Qué está mal:** se documenta Rust **1.77.2+**, pero el árbol bloqueado en `Cargo.lock` exige mucho más: `tauri 2.12.5`, `tauri-utils 2.10.2`, `tauri-runtime 2.12.2`, `tray-icon 0.25.1` y los plugins declaran `rust-version = "1.90"`; `zip 9.5.1` declara `1.88`. Con 1.77.2 el proyecto no compila.
- **Evidencia:** `grep -m1 '^rust-version' ~/.cargo/registry/src/*/tauri-2.12.5/Cargo.toml` devuelve `rust-version = "1.90"`.
- **Texto propuesto (README EN):** `- [Rust](https://www.rust-lang.org/) 1.90+`
- **Texto propuesto (README ES):** `- [Rust](https://www.rust-lang.org/) 1.90+`
- **Texto propuesto (wiki EN):** `| **Rust** | 1.90+ |`
- **Texto propuesto (wiki ES):** `| **Rust** | 1.90+ |`
- **Además:** `src-tauri/Cargo.toml` debería declarar `rust-version = "1.90"` para que `cargo` falle con un mensaje claro en lugar de compilar a medias. Es un cambio de código, así que no se aplica en esta auditoría.

### A2. El runtime "None" no es cierto (P2)

- **Archivos:** `../CyberClock.wiki/Installation-and-Setup.md:15`, `../CyberClock.wiki/Installation-and-Setup-es.md:15`
- **Qué está mal:** la tabla dice `Runtime | None (Tauri bundles all dependencies)`. CyberClock depende de WebView2 y el propio instalador lo descarga si falta (por eso `PRIVACY.md:15` lista `go.microsoft.com` en la instalación).
- **Texto propuesto (EN):** `| **Runtime** | Microsoft Edge WebView2 (the installer downloads it when missing) |`
- **Texto propuesto (ES):** `| **Runtime** | Microsoft Edge WebView2 (el instalador lo descarga si falta) |`

### A3. Faltan los comandos de verificación y las variables de release (P2)

- **Archivos:** `README.md:305-318`, `README.es.md:305-318`
- **Qué está mal:** la sección de desarrollo solo documenta `npm install`, `npm run dev` y `npm run build`. No menciona nada de lo que el repositorio exige de verdad: `npm test`, `npm run i18n:check` (`i18n:sync` cuando cambian catálogos), `node scripts/smoke.mjs`, `npm run tray:check`, ni variables/flags relevantes.
- **Texto propuesto (añadir tras "Build for Production", EN):**

  ```markdown
  #### Checks

  ```bash
  npm test                # unit tests (node --test)
  npm run i18n:check      # locale parity, markup keys, installer languages
  node scripts/smoke.mjs  # repository smoke check
  ```

  After editing `src/shared/locales/*.json`, run `npm run i18n:sync` before the guard.

  #### Release-only environment

  - `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: sign the updater artifacts and `latest.json`. Without them the bundle step stops with "A public key has been found, but no private key".
  - `--startup`: internal flag written by the Windows Run entry; it is what selects Mini Mode at boot when that option is on.
  - `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`: debug builds only; used by `npm run tray:check:local`.
  - Microsoft Store build: `npx tauri build --features msstore --config src-tauri/tauri.msstore.json` (already documented in `Cargo.toml`).
  ```

- **Texto propuesto (ES):** misma estructura, traducida: `#### Comprobaciones`, `#### Entorno solo para releases`, con las mismas claves y banderas.

### A4. Tauri CLI aparece como requisito aunque ya viene en `devDependencies` (P3)

- **Archivos:** `README.md:303`, `README.es.md:303`
- **Qué está mal:** `@tauri-apps/cli` está en `devDependencies`, así que `npm install` lo instala. Listarlo como requisito aparte no rompe nada pero duplica el paso y confunde.
- **Texto propuesto:** eliminar la línea, o reescribirla como `- Tauri CLI, installed by ` + "`npm install`" + ` (no separate setup)`.

---

## 2. Instalación, rutas y privacidad

### B1. La ruta de datos de la wiki es incorrecta (P1)

- **Archivos:** `../CyberClock.wiki/Installation-and-Setup.md:133`, `:151`, `:153`; `../CyberClock.wiki/Installation-and-Setup-es.md:133`, `:151`, `:153`
- **Qué está mal:** indica `%APPDATA%\CyberClock\`. La ruta real es `%APPDATA%\com.cybergems.cyberclock\`, como dice `PRIVACY.md:5` y confirma el código (`settings.rs`, `storage_dir` + `app_config_dir`). Además la caché de WebView2 vive en `%LOCALAPPDATA%\com.cybergems.cyberclock\EBWebView`.
- **Texto propuesto (EN):** reemplazar las tres apariciones por `%APPDATA%\com.cybergems.cyberclock\` y añadir una fila:

  ```markdown
  | **Settings** | `%APPDATA%\com.cybergems.cyberclock\` |
  | **WebView2 cache** | `%LOCALAPPDATA%\com.cybergems.cyberclock\EBWebView\` |
  ```

- **Texto propuesto (ES):** mismo cambio con `%APPDATA%\com.cybergems.cyberclock\` y `%LOCALAPPDATA%\com.cybergems.cyberclock\EBWebView\`.

### B2. La edición portable sí registra el inicio automático (P1)

- **Archivos:** `../CyberClock.wiki/Installation-and-Setup.md:41`, `../CyberClock.wiki/Installation-and-Setup-es.md:41`
- **Qué está mal:** afirma que las copias portables "no crean accesos directos ni entradas de inicio automático". `README.md:189` dice lo contrario ("Auto-launch works, but new versions are downloaded by hand"), y `set_startup` en `src-tauri/src/lib.rs` no tiene ninguna guarda de portabilidad: escribe `HKCU\...\Run` con el ejecutable actual. Solo el almacenamiento cambia (carpeta `data/`).
- **Texto propuesto (EN):** `- Portable copies create no shortcuts, but Start with Windows works: the Run entry points at the portable executable. Update them by downloading the next portable ZIP.`
- **Texto propuesto (ES):** `- Las copias portables no crean accesos directos, pero Iniciar con Windows sí funciona: la entrada del registro apunta al ejecutable portable. Actualízalas descargando el siguiente ZIP portable.`

### B3. "Delete app data" no está en el instalador (P2)

- **Archivos:** `PRIVACY.md:5`, `PRIVACY.es.md:5`
- **Qué está mal:** dice que "el instalador ofrece una casilla **Delete app data**; al marcarla en una instalación nueva elimina las carpetas de datos". Esa casilla pertenece al **desinstalador** (página de confirmación, plantilla NSIS de Tauri) y acepta el flag `/DELETEAPPDATA` en modo silencioso. El script del instalador compilado (`[NSIS].nsi` extraído de `CyberClock_1.16.4_x64-setup.exe`) no contiene `deleteAppData` ni `MUI_UNPAGE_CONFIRM`; la casilla se inyecta solo al construir el desinstalador. Un usuario que la busque durante la instalación no la encontrará.
- **Evidencia:** `grep deleteAppData` sobre el `.nsi` extraído → sin coincidencias; la cadena aparece en el binario del CLI de Tauri dentro de `pages/uninstall-confirm.nsh`, cuya cabecera dice literalmente "Add a `Delete app data` checkbox to the **uninstaller** confirmation page".
- **Texto propuesto (EN):** `The uninstaller offers a **Delete the application data** checkbox (and accepts `/DELETEAPPDATA` for silent runs); when checked it removes `%APPDATA%\com.cybergems.cyberclock` and `%LOCALAPPDATA%\com.cybergems.cyberclock`.`
- **Texto propuesto (ES):** `El desinstalador ofrece la casilla **Eliminar los datos de la aplicación** (y acepta `/DELETEAPPDATA` en ejecuciones silenciosas); al marcarla elimina `%APPDATA%\com.cybergems.cyberclock` y `%LOCALAPPDATA%\com.cybergems.cyberclock`.`

### B4. Falta una conexión automática en la tabla de privacidad (P2)

- **Archivo:** `PRIVACY.md:11-15`, `PRIVACY.es.md:11-15`
- **Qué está mal:** la tabla solo lista `latest.json` en `github.com`. Cuando el aviso de actualización se muestra, `src/shared/update-utils.js:164` llama a `api.github.com/repos/CyberGems/CyberClock/releases/tags/v…` para leer las notas. Además, el botón "Star on GitHub" ejecuta `gh api PUT user/starred/CyberGems/CyberClock` (`github_star_cli.rs`), una llamada saliente que solo ocurre tras un clic.
- **Texto propuesto (añadir fila EN):** `| When an update notice is shown | `api.github.com` (release notes) | Read the release body for the notice preview | `autoUpdate` in Settings |`
- **Texto propuesto (ES):** `| Al mostrar el aviso de actualización | `api.github.com` (notas de la versión) | Leer el cuerpo del release para la vista previa del aviso | `autoUpdate` en Configuración |`
- **Nota:** la llamada del botón de estrella es una acción del usuario; conviene mencionarla en el párrafo final, no en la tabla, para no sugerir que es automática.

### B5. Erratas gramaticales en la política de privacidad en español (P2)

- **Archivo:** `PRIVACY.es.md:3`, `PRIVACY.es.md:9`
- **Qué está mal:** "Nunca envía **tu** ajustes" y "Ninguna envía **tu** ajustes" deben concordar en plural.
- **Texto propuesto:** `Nunca envía tus ajustes, sonidos de alarma o copias de seguridad a su autor ni a nadie más.` y `Ninguna envía tus ajustes, sonidos de alarma o copias de seguridad.`

### B6. El manifiesto winget declara ámbito de usuario (P3)

- **Archivo:** `winget-installer.yaml:4`
- **Qué está mal:** `Scope: user`, pero `tauri.conf.json` usa `installMode: "both"`, que permite instalación por máquina. Un usuario que instale para todos no verá el paquete como aplicable.
- **Texto propuesto:** `Scope: machine` o, si se prefiere no restringir, quitar `Scope` y dejar que winget lo infiera. Requiere validar con `winget validate`.

---

## 3. Funciones mal descritas

### C1. Las campanadas no son independientes (P1)

- **Archivos:** `../CyberClock.wiki/Alarms-and-Chimes.md:12`, `../CyberClock.wiki/Alarms-and-Chimes-es.md:12`, `../CyberClock.wiki/Settings.md:37`
- **Qué está mal:** dice que "cada intervalo es independiente y tiene su propio indicador de activación". En la interfaz son botones **radio** (`name="s-chime-interval"`, `index.html:1191/1222/1253`): activar uno desactiva los otros. El backend refuerza la exclusividad en `normalize_hourly_audio` (`settings.rs:825-831`).
- **Texto propuesto (EN):** `One interval is active at a time. Choosing En punto, Media hora or Cuarto de hora switches the others off; each interval keeps its own sound, Test button and custom file.`
- **Texto propuesto (ES):** `Solo hay un intervalo activo a la vez. Elegir En punto, Media hora o Cuarto de hora desactiva los demás; cada intervalo conserva su sonido, su botón Probar y su archivo personalizado.`

### C2. Las estadísticas del calendario no existen (P1)

- **Archivos:** `../CyberClock.wiki/Calendar.md:37-44`, `../CyberClock.wiki/Calendar-es.md:37-44`
- **Qué está mal:** documenta "Recuento de notas" y "Rachas" (Notes count / Streaks). No hay tal cálculo en la app: el calendario muestra día del año, semana ISO, días restantes del año, días restantes del mes y fase lunar de hoy (`app.js:6011-6015`).
- **Texto propuesto (EN):** sustituir la sección entera por:

  ```markdown
  ## Date Intelligence

  | Datum | Description |
  |---|---|
  | **Day of year** | Which day of the year it is |
  | **ISO week** | ISO-8601 week number |
  | **Days left in year** | Remaining days this year |
  | **Left in month** | Remaining days this month |
  | **Moon phase** | Tonight's phase, computed locally |
  ```

- **Texto propuesto (ES):** la misma tabla: `Día del año`, `Semana ISO`, `Días restantes del año`, `Restan del mes`, `Fase lunar`.

### C3. La fase lunar no se dibuja por día (P1)

- **Archivos:** `../CyberClock.wiki/Calendar.md:50`, `../CyberClock.wiki/Calendar-es.md:50`
- **Qué está mal:** "Moon phase icons are displayed per day (all 8 phases)". Solo hay un icono, el de hoy, en el resumen lateral (`stat-moon`, `app.js:6015`). La celda de cada día muestra número, punto de nota, hoy y selección, nada más.
- **Texto propuesto (EN):** `The dashboard shows tonight's moon phase (one of 8 phases) next to the date summary.`
- **Texto propuesto (ES):** `El panel muestra la fase lunar de hoy (una de 8 fases) junto al resumen de la fecha.`

### C4. Los días de fin de semana no se distinguen en la rejilla mensual (P2)

- **Archivos:** `../CyberClock.wiki/Calendar.md:13`, `../CyberClock.wiki/Calendar-es.md:13`
- **Qué está mal:** "Weekend days styled differently". Las celdas `.cal-day` no reciben clase de fin de semana; `.adp-weekend` existe solo en el selector de fecha del calendario flotante.
- **Texto propuesto (EN):** eliminar la línea, o escribir `The floating calendar's date picker tints weekend days.`
- **Texto propuesto (ES):** `El selector de fecha del calendario flotante tiñe los fines de semana.`

### C5. El zoom de Mini Mode no llega a 0.5× ni a 4× (P1)

- **Archivos:** `../CyberClock.wiki/Mini-Mode.md:19`, `../CyberClock.wiki/Mini-Mode-es.md:19`, `../CyberClock.wiki/Settings.md:99`, `../CyberClock.wiki/Settings-es.md:99`, `README.md:143`, `README.es.md:143`
- **Qué está mal:** se documenta **0.5×–4×**. La interfaz real ofrece chips de **75%, 100%, 125%, 150% y 200%** (`data-mini-zoom` en `index.html:2011-2015` y `mini/menu.html:748-752`). `ZOOM_STEPS = [0.5, 1, 2, 4]` en `mini/mini.js:161` es código muerto, no se usa.
- **Texto propuesto (README EN):** `each with its own dimensions and optional zoom (75% to 200%)`
- **Texto propuesto (README ES):** `cada uno con sus propias dimensiones y zoom opcional (75 % a 200 %)`
- **Texto propuesto (wiki EN):** `- Individual per-widget zoom controls (75%, 100%, 125%, 150%, 200%)`
- **Texto propuesto (wiki ES):** `- Zoom individual por widget (75 %, 100 %, 125 %, 150 %, 200 %) para escalar cada herramienta flotante por separado`

### C6. Posponer: la lista y el comportamiento del botón son otros (P1)

- **Archivos:** `README.md:163`, `README.es.md:163`, `../CyberClock.wiki/Alarms-and-Chimes.md:56`, `../CyberClock.wiki/Alarms-and-Chimes-es.md:56`
- **Qué está mal:** dos errores en una frase. (1) "5, 10, 15 o 30 minutos" omite el resto: el aviso ofrece 3, 5, 10, 15, 20, 30 y 45 min más 1, 2, 3, 4, 6, 8 y 12 h (`index.html:2638-2651`, misma lista en `mini/tip.js`). (2) "El botón muestra la demora" no es cierto: la etiqueta es siempre "Posponer"/"Snooze" (`app.js:1594`); la duración se elige en el desplegable contiguo.
- **Texto propuesto (README EN):** `Snooze runs from 3 minutes to 12 hours, chosen in the dropdown next to the Snooze button.`
- **Texto propuesto (README ES):** `Posponer va de 3 minutos a 12 horas, con la duración en el desplegable junto al botón Posponer.`
- **Texto propuesto (wiki EN):** `| **Snooze** | 3 min to 12 h: 3, 5, 10, 15, 20, 30 and 45 min, then 1, 2, 3, 4, 6, 8 and 12 h. Pick the delay in the dropdown next to the button |`
- **Texto propuesto (wiki ES):** `| **Posponer** | De 3 min a 12 h: 3, 5, 10, 15, 20, 30 y 45 min, luego 1, 2, 3, 4, 6, 8 y 12 h. Elige la demora en el desplegable junto al botón |`

### C7. "Veinte tonos sintetizados" — falso positivo; el dato original era correcto (P3) — corregido de vuelta

- **Archivos:** `README.md:169`, `README.es.md:169`, `../CyberClock.wiki/Alarms-and-Chimes.md:53`, `../CyberClock.wiki/Alarms-and-Chimes-es.md:53`, `Home.md:29`, `Home-es.md:29`, `FAQ.md:93`, `FAQ-es.md:93`
- **Qué decía la auditoría:** que el diseñador de alarmas ofrece solo 14 voces y que el "veinte" del README sumaba listas distintas (6 campanadas + 14 alarmas).
- **Por qué era incorrecto:** el selector de sonido del editor (`#alarm-edit-sound`, `index.html:471`) lista **20 opciones**: las 6 campanadas más las 14 voces de `ALARM_VOICES`, todas seleccionables como sonido de alarma. El "twenty synthesized tones" original era correcto.
- **Segundo error de la misma corrección:** el diálogo de archivo del editor de alarmas filtra a `["mp3", "wav"]` (`app.js:1796`). Los seis formatos de `AUDIO_EXTENSIONS` (`lib.rs:5666`) solo se ofrecen en las campanadas personalizadas, que llaman al diálogo sin filtro. Por eso el README original decía "your own MP3 or WAV".
- **Texto final (EN):** `with twenty synthesized tones or your own MP3 or WAV file`
- **Texto final (ES):** `con veinte tonos sintetizados o tu propio MP3 o WAV`
- **Estado:** revertido en los dos README, las cuatro páginas del wiki, el CHANGELOG, la plantilla de release y la ficha web.

### C8. Cuarto de hora mal enumerado en el README (P2)

- **Archivos:** `README.md:158`, `README.es.md:158`
- **Qué está mal:** "Quarter-hour (:15, :30, :45)" omite el :00 que el propio código dispara (`minute % 15 == 0`).
- **Texto propuesto (EN):** `Quarter-hour (:00, :15, :30, :45), half-hour (:00, :30), and full-hour (:00) chimes`
- **Texto propuesto (ES):** `Campanadas de cuarto de hora (:00, :15, :30, :45), media hora (:00, :30) y en punto (:00)`

### C9. El estado de advertencia del temporizador no es ámbar (P2)

- **Archivos:** `../CyberClock.wiki/Timer.md:17`, `../CyberClock.wiki/Timer-es.md:17`
- **Qué está mal:** dice que la pantalla "se vuelve ámbar". El aviso usa `--danger-a`, el token de peligro fijo, precisamente para que no cambie con el acento (cambio de 1.18 documentado en `CHANGELOG.md`).
- **Texto propuesto (EN):** `| **Warning state** | Display turns red for the last 10 seconds |`
- **Texto propuesto (ES):** `| **Estado de advertencia** | La pantalla se vuelve roja en los últimos 10 segundos |`

### C10. El desvanecido automático no tiene 15% (P2)

- **Archivos:** `../CyberClock.wiki/Mini-Mode.md:110`, `../CyberClock.wiki/Mini-Mode-es.md:110`, `README.md:151`, `README.es.md:151`
- **Qué está mal:** se anuncian "70%, 50%, 30% o 15%". El desplegable ofrece 70, 50, 30 y **20%**, cada uno a los 5 o 10 segundos (`index.html:2190-2196`).
- **Texto propuesto (README EN):** `Optional idle fading to 70%, 50%, 30% or 20% after 5 or 10 seconds, restoring full opacity on hover`
- **Texto propuesto (README ES):** `desvanecido opcional al 70 %, 50 %, 30 % o 20 % tras 5 o 10 segundos, que restaura la opacidad completa al pasar el cursor`
- **Texto propuesto (wiki EN/ES):** el mismo cambio en la lista de objetivos.

### C11. "Disable Animations" es en realidad "Enable Animations" (P2)

- **Archivos:** `../CyberClock.wiki/Settings.md:106`, `../CyberClock.wiki/Settings-es.md:106`
- **Qué está mal:** el nombre del control y su valor por defecto están invertidos. La etiqueta real es `settings.mini.animations` = "Enable Animations" / "Activar Animaciones", marcada por defecto, y el tooltip de bloqueo habla de "noAnimations" solo como estado apagado.
- **Texto propuesto (EN):** `| **Enable Animations** | Mini-mode motion and decorative effects; on by default |`
- **Texto propuesto (ES):** `| **Activar Animaciones** | Movimiento y efectos decorativos del Modo Mini; activado por defecto |`

### C12. El respaldo ya no es JSON (P2)

- **Archivos:** `../CyberClock.wiki/Home.md:30`, `../CyberClock.wiki/Home-es.md:30`
- **Qué está mal:** "Export/import ... as JSON". Desde 1.18 la exportación es un `.zip` con los sonidos; el JSON solo se acepta al importar.
- **Texto propuesto (EN):** `Export/import everything as a single `.zip` (older JSON exports still import); open the data folder; factory reset`
- **Texto propuesto (ES):** `Exporta/importa todo en un único `.zip` (las exportaciones JSON antiguas se siguen importando); abre la carpeta de datos; restablece a valores de fábrica`

### C13. El alto de la ventana de bandeja no es fijo (P3)

- **Archivos:** `README.md:287`, `README.es.md:287`
- **Qué está mal:** la fila dice "290×460, widens to 544 px". El ancho sí es correcto (290 px de tarjeta + 254 px de flyout + 20 px de sombra por lado = 544). El **alto** no es fijo: `tray_menu_geometry` se llama con 420 y con 460 según el camino (`lib.rs:6449`, `:6911`), y la ventana se ajusta además al alto del contenido.
- **Texto propuesto (EN):** `290 px wide and 420–460 px tall, widening to 544 px when its flyout opens`
- **Texto propuesto (ES):** `290 px de ancho y 420–460 px de alto, se ensancha a 544 px al abrir su panel lateral`

### C14. "View → Mini Mode" no existe (P2)

- **Archivos:** `../CyberClock.wiki/Mini-Mode.md:38`, `../CyberClock.wiki/Mini-Mode-es.md:38`
- **Qué está mal:** no hay menú "View". Los caminos reales son el menú de la bandeja, el menú contextual del reloj mini y la opción de Configuración para arrancar en ese modo.
- **Texto propuesto (EN):** `| **Tray icon** | Right-click → Mini Mode |` y eliminar la fila "Menu", o reescribirla como `| **Mini clock menu** | Right-click the mini clock → Full Mode toggle |`
- **Texto propuesto (ES):** `| **Icono de la bandeja** | Clic derecho → Modo Mini |` y ajustar la fila "Menú" del mismo modo.

### C15. El nombre de la marca no aparece en Mini Mode (P3)

- **Archivo:** `../CyberClock.wiki/Clock.md:80`
- **Qué está mal:** "Shown in full mode and in the mini mode skins that display it". Ninguna skin del reloj mini renderiza `clockBrand`; solo la esfera analógica del modo completo y el reloj ampliado.
- **Texto propuesto (EN):** `Shown on the analog dial and in the expanded clock.`
- **Texto propuesto (ES):** `Se muestra en la esfera analógica y en el reloj ampliado.`

### C16. "Refresh List" es "Refresh voices" (P3)

- **Archivos:** `../CyberClock.wiki/Alarms-and-Chimes.md:83`, `../CyberClock.wiki/Alarms-and-Chimes-es.md:83`
- **Qué está mal:** la etiqueta real es `voice.refresh` = "Refresh voices" / "Actualizar voces".
- **Texto propuesto (EN):** `| **Refresh voices** | Re-scans installed Windows voices without restarting the app |`
- **Texto propuesto (ES):** `| **Actualizar voces** | Vuelve a escanear las voces de Windows sin reiniciar la app |`

---

## 4. Atajos de teclado y comandos

### D1. La tecla L no hace nada (P1)

- **Archivos:** `../CyberClock.wiki/FAQ.md:64`, `../CyberClock.wiki/FAQ-es.md:64`
- **Qué está mal:** "Press the Lap button or use the L key". No existe ningún manejador de `L`/`KeyL` en `src/` (búsqueda exhaustiva sin resultados); las vueltas solo se registran con el botón.
- **Texto propuesto (EN):** `Press the Lap button while the stopwatch is running.`
- **Texto propuesto (ES):** `Pulsa el botón VUELTA mientras el cronómetro está en marcha.`

### D2. Enter no cierra Configuración (P2)

- **Archivos:** `../CyberClock.wiki/Clock.md:93`, `../CyberClock.wiki/Clock-es.md:93`
- **Qué está mal:** "Esc or Enter closes the Settings overlay". Solo Escape cierra; el código lo comenta explícitamente ("Enter keeps its normal control behavior", `app.js:7748`).
- **Texto propuesto (EN):** `> 💡 Esc closes the Settings panel.`
- **Texto propuesto (ES):** `> 💡 Escape cierra el panel de Configuración.`

### D3. El atajo de FAQ no abre FAQ (P3)

- **Archivos:** `../CyberClock.wiki/System-Tray.md:72`, `../CyberClock.wiki/System-Tray-es.md:72`
- **Qué está mal:** "Opens the wiki FAQ", pero la URL es `${REPO_URL}/wiki#faq`, que lleva a la portada del wiki, no a la página FAQ. El ancla `#faq` no existe en las páginas del wiki.
- **Texto propuesto (EN):** `Opens the wiki FAQ page` y corregir la URL a `/wiki/FAQ` (código, `tray.js:287`).
- **Texto propuesto (ES):** `Abre la página de preguntas frecuentes del wiki`, misma corrección de URL.

### D4. Faltan atajos en la tabla del README (P3)

- **Archivos:** `README.md:357-366`, `README.es.md:355-364`
- **Qué está mal:** la tabla omite atajos documentados y existentes: `F1` (Acerca de), `Ctrl+,` (Configuración), `Alt+M` (menú Más), `Alt+C` (Modo Mini), `Alt+F4` (cerrar). Están en la wiki, y el README dice "full reference" en la wiki, así que es una omisión menor pero deja incompleta la tabla de la portada.
- **Texto propuesto (EN):** añadir las cinco filas.
- **Texto propuesto (ES):** las mismas cinco con `F1`, `Ctrl+,`, `Alt+M`, `Alt+C`, `Alt+F4`.

---

## 5. Enlaces, idioma y terminología

### E1. El wiki en español enlaza a las páginas en inglés (P1)

- **Archivos:** `../CyberClock.wiki/Home-es.md:13`, `:51`, `:54-57`, `:59`, `:62-63`, `:66-67`, `:71`; `../CyberClock.wiki/How-Do-You-Use-es.md:21`, `:35`, `:49`, `:63`, `:77`, `:91`, `:99-101`
- **Qué está mal:** 32 enlaces internos de páginas en español apuntan a la versión inglesa (`How-Do-You-Use`, `Clock`, `Calendar`, `Timer`, `Stopwatch`, `Alarms-and-Chimes`, `Mini-Mode`, `Themes`, `Settings`, `Keyboard-Shortcuts`, `FAQ`, `Relaxation`). El lector en español sale del wiki traducido en el primer clic, contra la convención `<Page>-es.md` que el propio repositorio exige. Solo la línea 1 de cada página (el selector de idioma) debe apuntar al inglés.
- **Texto propuesto:** añadir el sufijo `-es` a todos esos destinos, por ejemplo `[Reloj](Clock-es)`, `[Calendario](Calendar-es)`, `[Configuración](Settings-es)`. Mantener el selector de idioma de la primera línea, que sí debe apuntar al inglés.

### E2. Dos encabezados sin traducir en el README en español (P2)

- **Archivos:** `README.es.md:35`, `README.es.md:51`
- **Qué está mal:** `## 📑 Table of Contents` y `<summary>🔗 Related links (outside this README)</summary>` están en inglés dentro del README español.
- **Texto propuesto:** `## 📑 Índice` y `<summary><strong>🔗 Enlaces relacionados (fuera de este README)</strong></summary>`

### E3. Nombres de skins en inglés dentro del README español (P2)

- **Archivos:** `README.es.md:79`, `README.es.md:81`, `README.es.md:83`
- **Qué está mal:** usa "Deep Space", "Emerald Terminal" y "Quantum". El catálogo `es.json` fija "Espacio Profundo", "Terminal Esmeralda" y "Cuántica"; la regla del repositorio es que el catálogo es la fuente de términos.
- **Texto propuesto:** `*Vista en modo completo con esfera Cuántica, calendario trimestral, notas próximas y resumen de la fecha actual.*`
- **Texto propuesto:** `![Barras flotantes del Modo Mini de CyberClock mostrando las skins Espacio Profundo apilada, Cuántica en línea y Terminal Esmeralda en línea con barra de progreso diario](docs/screenshots/mini-es.png)`
- **Texto propuesto:** `*Modo Mini en formato barra compacta siempre visible, con diseño apilado o en línea sobre tres de las 20 skins disponibles.*` (sin cambio, ya es correcto)

### E4. El README en español llama a las pestañas de otra forma que la app (P2)

- **Archivos:** `README.es.md:232`, `README.es.md:349`, `../CyberClock.wiki/Clock-es.md:31`, `:59`, `:78`, `:88-91`
- **Qué está mal:** el README y el wiki usan **Modo Full** (y **modo completo** en prosa), mientras el catálogo `es.json` fija `settings.tab.display = "Modo Full"` para la pestaña y `tray.fullMode = "Modo Completo"` para el modo. Es defendible que sean dos conceptos, pero hoy se mezclan: la misma ruta se escribe "Configuración > General" en un archivo y "Configuración → Modo Full" en otro.
- **Texto propuesto:** fijar una convención y aplicarla. Recomendación: pestaña `Modo Full`, modo `Modo Completo`, y usar siempre `>` o `→`, no ambos.

### E5. El FAQ del wiki apunta a un archivo de i18n que ya no contiene los textos (P2)

- **Archivos:** `../CyberClock.wiki/FAQ.md:158`, `../CyberClock.wiki/FAQ-es.md:158`
- **Qué está mal:** "UI strings are in `src/shared/i18n.js`". Hoy las cadenas viven en `src/shared/locales/<code>.json` y la lista de idiomas en `src/shared/languages.json`; `i18n.js` es solo el motor.
- **Texto propuesto (EN):** `UI strings live in `src/shared/locales/<language>.json`. Run `npm run i18n:check` before opening the pull request.`
- **Texto propuesto (ES):** `Las cadenas de la interfaz están en `src/shared/locales/<idioma>.json`. Ejecuta `npm run i18n:check` antes de abrir el pull request.`

### E6. La página de idiomas describe un control y un reinicio que no existen (P2)

- **Archivos:** `../CyberClock.wiki/Languages-and-Localization.md:14-15`, `../CyberClock.wiki/Languages-and-Localization-es.md:14-15`
- **Qué está mal:** habla de "**Interface language**" y de "si la app pide reiniciarse, acéptalo". La etiqueta real es "Language" / "Idioma" (`settings.langTitle`) y el cambio se aplica en vivo, sin reinicio.
- **Texto propuesto (EN):**

  ```markdown
  2. Open **Language** and choose your language.
  3. The whole interface switches immediately; no restart is needed.
  ```

- **Texto propuesto (ES):**

  ```markdown
  2. Abre **Idioma** y elige el tuyo.
  3. Toda la interfaz cambia al instante; no hace falta reiniciar.
  ```

### E7. Correcciones de estilo menores (P3)

- **`README.md:341` y `../CyberClock.wiki/Themes.md:31`:** "migrate automatically to their heir tint". "heir" no es el término; se quiere decir sucesor. → `migrate automatically to their successor tint` / `migran automáticamente a su tinte heredero` (el español ya es correcto).
- **`README.es.md:64`:** dos guiones largos en una sola frase; las normas del repositorio piden evitarlos. → sustituir el primero por dos puntos y el segundo por paréntesis.
- **`../CyberClock.wiki/Settings.md:36`:** el control se llama "Limit chimes to this schedule" / "Limitar las campanadas a este horario", no "Play sound from … to … only". Mismo cambio en `-es:36` y `Alarms-and-Chimes.md:37` / `-es:37`.

---

## 6. CHANGELOG y flujo de release

### F1. El CHANGELOG rompe el orden de versiones (P2) — corregido; las fechas son correctas

- **Archivos:** `CHANGELOG.md` (bloque 1.4.0 y bloque 1.4.1)
- **Qué estaba mal:** 1.4.0 aparecía **después** de 1.4.1 y con fecha posterior, lo que rompía el orden "más reciente primero". Ya está corregido moviendo 1.4.0 antes de 1.4.1.
- **Falso positivo descartado:** la auditoría inicial afirmaba que cinco fechas no coincidían con las etiquetas de git (1.16.2, 1.15.0, 1.12.0, 1.4.0, 1.1.0). Era un error de método: el CHANGELOG usa la **fecha de publicación** del release, no la del tag, y al comparar con `gh release list` las cinco coinciden exactamente. Las etiquetas se crean antes de publicar, por eso difieren. **No se tocaron las fechas.**

### F2. Faltan versiones en el CHANGELOG (P3) — falso positivo descartado

- **Archivo:** `CHANGELOG.md`
- **Qué decía la auditoría:** existían las etiquetas `v1.0.1` y `v1.0.2` sin entrada.
- **Por qué no aplica:** `gh release list` confirma que esas dos versiones nunca se publicaron, así que su ausencia en un registro orientado al usuario es correcta. No se añade nada.

### F3. El script de versiones recomienda un comando prohibido (P2)

- **Archivo:** `bump_version.ps1:43`
- **Qué está mal:** imprime `git commit -am 'v$subVersion'`, que las propias normas del repositorio prohíben (staging indiscriminado, puede arrastrar archivos ajenos o protegidos).
- **Texto propuesto:** `Write-Host "You can now stage the three version files and tag: git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml; git commit -m 'Bump version to $subVersion'; git tag v$subVersion"`

---

## 7. Documentación menor y estructura

### G1. Hay capturas huérfanas en `docs/` (P3)

- **Archivos:** `docs/screenshots/tray-menu-en.png`, `tray-menu-es.png`, `widgets-en.png`, `widgets-es.png`
- **Qué está mal:** el README no las usa y la wiki tampoco. Solo se consumen desde el sitio web mediante copias `.webp` en `_Website/public/screenshots/cyberclock/`. En el repositorio quedan sin referencia.
- **Texto propuesto:** ninguna corrección de texto. Decidir si se enlazan desde el README (hay dos capturas válidas sin usar) o si se dejan solo para el sitio, y anotarlo en `docs/README` si se mantiene el criterio.

### G2. La tabla de arquitectura omite dos ventanas en la línea de resumen (P3)

- **Archivo:** `README.md:244`, `README.es.md:244`
- **Qué está mal:** "Multi-window (main, mini, menu, tray_menu, about)" deja fuera `mini_tip` y `tray_pin_tip`, que sí aparecen en la tabla de 282-291 y existen en `tauri.conf.json`.
- **Texto propuesto (EN):** `Multi-window (main, mini, menu, tray_menu, about, mini_tip, tray_pin_tip) plus dynamic floating widgets, with Tauri commands/events`
- **Texto propuesto (ES):** `Multiventana (main, mini, menu, tray_menu, about, mini_tip, tray_pin_tip) más ventanas flotantes dinámicas, con comandos y eventos de Tauri`

### G3. El árbol de arquitectura lista `capabilities/` y `bin/` sin explicar el helper (P3)

- **Archivo:** `README.md:273-274`, `README.es.md:273-274`
- **Qué está mal:** se menciona `bin/ Bundled helper executables` pero no que sea `open-taskbar-settings.exe`, compilado desde `OpenTaskbarSettings.cs`, ni que los builds sin compilador de .NET caen en `ms-settings:taskbar`. Es el detalle que explica por qué el instalador empaqueta un `.exe` extra.
- **Texto propuesto (EN):** `    ├── bin/               open-taskbar-settings.exe, compiled from OpenTaskbarSettings.cs`
- **Texto propuesto (ES):** `    ├── bin/               open-taskbar-settings.exe, compilado desde OpenTaskbarSettings.cs`

---

## Verificado y correcto (sin cambios)

Estas afirmaciones se comprobaron y siguen siendo ciertas; conviene no tocarlas al aplicar las correcciones:

- **10 diseños de esfera** con los nombres exactos de `DIAL_DESIGN_DEFAULTS` (Segments, Minimal, Classic, HUD, Quantum, Chrono, Hex Matrix, Reactor Core, Circuit PCB, Gem Crown).
- **20 skins** de Mini Mode (1 a 20 en `en.json`, renombrados parcialmente en `es.json`).
- **10 tintes de acento** en `tint.js` y su migración desde los 5 temas antiguos.
- **6 idiomas** y **6 idiomas de instalador** (registro, NSIS y `CC_LANGDLL_INFO` coherentes).
- **24 iconos de alarma** (`ALARM_ICONS`), **6 campanadas** (`chime-*`), **6 paisajes** grabados, **9 preajustes** de temporizador (1m a 2h) y **5 de suma rápida** en el flotante (+30s a +15m).
- **Nombres de artefactos**: `CyberClock_<version>_x64-setup.exe` y `CyberClock_<version>_x64-portable.zip` coinciden con `release.yml`.
- **Rutas de build**: `CyberClock.exe` y `src-tauri/target/release/bundle/nsis/`.
- **Respaldo**: `.zip` con sonidos, importación de JSON antiguo, retención 3/5/10 y carpeta de destino personalizada.
- **Licencia GPL-3.0**, avisos de IA bilingües y enlaces de donación con sus QR existentes.
- **Enlaces relativos del README** (`docs/screenshots/*.png`, `src/assets/donate/*`) existen, y los anclajes del índice resuelven con el slugger de GitHub.
- **Rutas del sitio web** citadas en el README (`/apps/cyberclock`, `/es/apps/cyberclock`, `/docs/cyberclock/FAQ`, `/es/docs/cyberclock/FAQ`, `/banners/es/cyberclock.png`, `/translations`, `/es/translations`, `/branding/smartscreen-*.svg`) existen en el build del sitio.

---

## Recuento por categoría

| # | Categoría | P1 | P2 | P3 | Total |
|---|---|---|---|---|---|
| 1 | Requisitos y compilación | 1 | 2 | 1 | **4** |
| 2 | Instalación, rutas y privacidad | 2 | 3 | 0 | **5** |
| 3 | Funciones mal descritas | 5 | 8 | 2 | **15** |
| 4 | Atajos y comandos | 1 | 1 | 2 | **4** |
| 5 | Enlaces, idioma y terminología | 1 | 5 | 1 | **7** |
| 6 | CHANGELOG y release | 0 | 2 | 0 | **2** |
| 7 | Documentación menor | 0 | 0 | 3 | **3** |
| | **Total** | **10** | **21** | **9** | **40** |

Los totales excluyen B6 (winget, fuera de alcance por indicación de Carlos), los dos falsos positivos F1-fechas y F2, y el falso positivo C7 (el conteo de tonos original era correcto; ver la sección). En total: 3 falsos positivos documentados y descartados.

Lectura rápida: el bloque más urgente no era el README de portada, que estaba en buen estado, sino la **wiki** (categorías 3 y 4: 19 de los 40 problemas) y la **navegación del wiki en español** (E1). El hallazgo A1 (Rust 1.90) es el único que podía hacer perder una tarde a alguien que intente compilar.

---

## Estado de aplicación (2026-12-07)

Todos los hallazgos autorizados están aplicados. Se excluyeron los de winget (B6) por indicación expresa.

**Repositorio principal (`CyberClock`):**
- `README.md` / `README.es.md`: Rust 1.90, Tauri CLI vía `npm install`, secciones `Checks` y `Release-only environment`, zoom, desvanecido, campanadas, alarmas, posponer, alto de `tray_menu`, dos ventanas que faltaban en la línea de arquitectura, `bin/` explicado, cinco atajos añadidos, "heir" → "successor", encabezados traducidos en el README español, nombres de skins según catálogo, guion largo duplicado eliminado, separadores `→` unificados.
- `PRIVACY.md` / `PRIVACY.es.md`: casilla del desinstalador con rutas reales, fila de `api.github.com` y aclaración del botón de estrella; "tu ajustes" → "tus ajustes".
- `src-tauri/Cargo.toml`: `rust-version = "1.90"`.
- `bump_version.ps1`: el consejo final ya no usa `git commit -am`.
- `CHANGELOG.md`: bloque 1.4.0 movido antes de 1.4.1. Fechas intactas.
- `src/tray/tray.js` y `src/main/app.js`: el ítem FAQ abre `/wiki/FAQ` en lugar de `/wiki#faq`.

**Wiki (`../CyberClock.wiki`):**
- Requisitos, instalación, rutas de datos, desinstalación y arranque portable corregidos en las dos lenguas.
- Campanadas, posponer, sonidos de alarma, voces, calendario, inteligencia de fechas, fase lunar, zoom, desvanecido, animaciones, temporizador, marca del reloj, atajos, idioma, temas y FAQ alineados con la app.
- Los 32 enlaces internos del wiki español apuntan ya a las páginas `-es`; la primera línea de cada página sigue apuntando al inglés como selector de idioma. Comprobación programática: 0 enlaces en inglés restantes y 0 enlaces internos rotos.

**Descartado tras verificar:**
- F1 (fechas del CHANGELOG): usan la fecha de publicación y coinciden con los releases. No se tocaron.
- F2 (`v1.0.1`, `v1.0.2`): nunca se publicaron, su ausencia es correcta.
- C7 (conteo de tonos): el selector del editor de alarmas tiene 20 opciones (6 campanadas + 14 voces); el "twenty synthesized tones" original era correcto y el filtro de archivo del editor es MP3/WAV. Corregido de vuelta en README, wiki, CHANGELOG, plantilla de release y ficha web.
- G1 (capturas huérfanas): se mantienen sin enlazar. El commit `3d8c91c` las retiró del README a propósito y las dejó solo para el sitio web; reintroducirlas sería deshacer una decisión reciente de Carlos.

**Ficha web (`../_Website/src/data/apps/cyberclock.json`):**
- Corregidas las dos afirmaciones que ya no coincidían con la app: "statistics" en el calendario (ya no existen) y el desvanecido 15 % (hoy es 20 % tras 5 o 10 s). También los nombres de skin y de esfera en las capturas en español según el catálogo.

**Verificación ejecutada tras los cambios:** `node scripts/check-i18n.mjs` PASS (6 idiomas), `node scripts/smoke.mjs` PASS (incluye la nueva aserción de los enlaces FAQ), `npm test` PASS (28 + 3 Rust), `node .github/scripts/validate-release-summary.mjs` PASS, build del sitio web PASS (0 anclas rotas).
