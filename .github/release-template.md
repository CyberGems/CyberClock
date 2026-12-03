<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberClock/master/src-tauri/icons/icon.png" width="120" alt="CyberClock">
</p>

## 📋 CyberClock {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- changelog-summary:start -->
Adds English, Spanish, German, French, Italian and Brazilian Portuguese across the interface and installer, a first-run setup wizard, compact Mini Mode controls, and clearer update, tray, and settings experiences.
<!-- changelog-summary:end -->

> **New to CyberClock?** A cyber-neon Windows clock with analog and digital views, calendar notes, alarms, timers, relaxation tools, and compact floating modes.

---

### ✨ Key Features & Highlights

- 🌍 **Six languages everywhere**: The interface, settings search, calendar labels, snooze options and installer now ship in English, Spanish, German, French, Italian and Brazilian Portuguese, with a language choice on every installer run.
- 🧭 **First-run wizard**: New users get a short onboarding flow, and the tray pinning tip appears only while it is still useful.
- 🪟 **Compact Mini Mode**: Zoom selectors sit below the dial designs, Relax analog and calendar views share the same percentages, and pinning stays in the context menu.
- 🎛️ **Unified controls**: Mini Mode and floating controls use 14px icons, 28px hit targets and steadier hover states, with idle separators, glow and shadows removed.
- 🎨 **Refreshed dials and accent**: Gem Crown gains accent colors and a clearer logo, the segments and classic analog designs swap places, and cyan replaces azure as the default accent while azure remains available.
- 🔎 **Localized settings search**: Find settings by typing and move through results with the keyboard in all six languages.
- 🔔 **Clearer updates**: Notifications are exposed in settings and the preference is respected, manual downloads and installs stay actionable, and About shows installed and available versions.
- ⭐ **GitHub Star and suite links**: A hybrid Star action in About and Help, a bilingual README section, and links to the public source code and screenshot galleries.
- ⌨️ **Title bar and shortcuts**: Hotkeys are standardized, a native Alt+F4 always quits explicitly, Win+Down is shown in the minimize tooltip, and window titles lead with the app name.
- 📌 **Tray polish**: Tooltips are capped at 63 characters with an ellipsis and submenu flyouts stay beside the taskbar.
- 🔐 **Verifiable downloads**: SHA256SUMS.txt ships with every release and maintainer comments are stripped from published notes.
- 📚 **Updated documentation**: Bilingual tray, widget and Mini Mode screenshots, privacy policy, AI disclosure and language flags; the outdated translation-status notice is gone.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Añade inglés, español, alemán, francés, italiano y portugués de Brasil en la interfaz y el instalador, un asistente de primer arranque, controles compactos del Modo Mini y mejoras en actualizaciones, bandeja y Configuración.

> **¿Nuevo en CyberClock?** Un reloj Windows cyber-neón con vistas analógica y digital, notas de calendario, alarmas, temporizadores, herramientas de relax y modos flotantes compactos.

---

### ✨ Novedades destacadas

- 🌍 **Seis idiomas en todas partes**: La interfaz, la búsqueda de Configuración, las etiquetas del calendario, las opciones de posposición y el instalador están en inglés, español, alemán, francés, italiano y portugués de Brasil, y el instalador pide el idioma en cada ejecución.
- 🧭 **Asistente de primer arranque**: Los usuarios nuevos siguen un breve proceso de configuración y el aviso para fijar el icono en la bandeja aparece solo mientras siga siendo útil.
- 🪟 **Modo Mini compacto**: Los selectores de zoom se sitúan debajo de los diseños de esfera, Relax analógico y calendario comparten porcentajes, y la fijación sigue en el menú contextual.
- 🎛️ **Controles unificados**: El Modo Mini y los controles flotantes usan iconos de 14 px, áreas táctiles de 28 px y estados de hover más estables, sin separadores, brillos ni sombras en reposo.
- 🎨 **Esferas y acento renovados**: Gem Crown usa colores de acento y un logo más claro, se intercambian los diseños de segmentos y analógico clásico, y cian reemplaza a azur como acento predeterminado sin quitar azur.
- 🔎 **Búsqueda localizada en Configuración**: Encuentra ajustes escribiendo y navega los resultados con el teclado en los seis idiomas.
- 🔔 **Actualizaciones más claras**: Las notificaciones están en Configuración y se respeta la preferencia, las descargas e instalaciones manuales siguen funcionando y Acerca de muestra la versión instalada y la disponible.
- ⭐ **Estrella de GitHub y enlaces de la suite**: Acción híbrida de estrella en Acerca de y Ayuda, sección bilingüe en los README y enlaces al código público y a las galerías de capturas.
- ⌨️ **Barra de título y atajos**: Atajos unificados, Alt+F4 siempre significa salir, Win+Down aparece en el aviso de minimizar y los títulos de ventana empiezan por el nombre de la app.
- 📌 **Bandeja pulida**: Los avisos se limitan a 63 caracteres con elipsis y los submenús permanecen junto a la barra de tareas.
- 🔐 **Descargas verificables**: SHA256SUMS.txt se publica con cada release y las notas publicadas omiten los comentarios de mantenimiento.
- 📚 **Documentación actualizada**: Capturas bilingües de la bandeja, los widgets y el Modo Mini, política de privacidad, aviso de IA y banderas de idioma; se retira el aviso obsoleto sobre traducciones sin revisar.

### ℹ️ Antes de instalar

- **Windows:** esta versión aún no está firmada digitalmente. SmartScreen puede avisar antes de ejecutarla: **Más información › Ejecutar de todas formas**. Cuando Smart App Control está activado, Windows rechaza programas sin firmar; consulta la [política de firma de código](https://github.com/CyberGems/.github/blob/main/CODE_SIGNING.md). Verifica la descarga con los checksums SHA256 que aparecen más abajo.

</details>

---

### ℹ️ Before you install

- **Windows:** this release is not code-signed yet. SmartScreen may ask before it runs: **More info › Run anyway**. Where Smart App Control is on, Windows refuses unsigned programs; see the [code signing policy](https://github.com/CyberGems/.github/blob/main/CODE_SIGNING.md). Verify the download with the SHA256 checksums below.

---

### 📦 Downloads & Packages

> ⬇️ **Direct download:** click a file name to download it now. Same files as in **Assets** at the bottom of this page.

| File | Description | Platform |
| :--- | :--- | :--- |
| **[`CyberClock_{{VERSION_NUM}}_x64-setup.exe`](https://github.com/CyberGems/CyberClock/releases/download/{{VERSION}}/CyberClock_{{VERSION_NUM}}_x64-setup.exe)** | 🚀 **Recommended Installer** (NSIS Setup with Start Menu & Desktop options) | Windows 10 / 11 (x64) |
| **[`CyberClock_{{VERSION_NUM}}_x64-portable.zip`](https://github.com/CyberGems/CyberClock/releases/download/{{VERSION}}/CyberClock_{{VERSION_NUM}}_x64-portable.zip)** | 💼 **Portable package** (run from any folder, with settings and imported sounds stored beside it) | Windows 10 / 11 (x64) |

---

### 🔐 VirusTotal and SHA256

> 🇺🇸 🛡️ The report opens on VirusTotal and does not download anything. Sometimes one or two antivirus providers flag a safe file while the rest clear it; that is usually a false alarm. Our software is threat-free and the [source code is public](https://github.com/CyberGems/CyberClock), so anyone can check it. Compare the SHA-256 below with your download and use only the links on this page.
> 🇪🇸 🛡️ El informe se abre en VirusTotal y no descarga nada. A veces uno o dos proveedores de antivirus marcan un archivo seguro como amenaza, mientras los demás lo dan por limpio; suele ser una falsa alarma. Nuestro software está libre de amenazas y el [código es público](https://github.com/CyberGems/CyberClock), cualquiera puede comprobarlo. Compara el SHA-256 de abajo con tu descarga y usa solo los enlaces de esta página.

**Installer**: [View VirusTotal report](https://www.virustotal.com/gui/file/{{INSTALLER_HASH}})

```text
{{INSTALLER_HASH}}
```

**Portable**: [View VirusTotal report](https://www.virustotal.com/gui/file/{{PORTABLE_HASH}})

```text
{{PORTABLE_HASH}}
```

The checksums are also available as a downloadable [SHA256SUMS.txt](https://github.com/CyberGems/CyberClock/releases/download/{{VERSION}}/SHA256SUMS.txt).

---

📜 **Full changelog:** browse every version in [CHANGELOG.md](https://github.com/CyberGems/CyberClock/blob/master/CHANGELOG.md).

*Crafted with precision by [CyberGems](https://cybergems.org)*
