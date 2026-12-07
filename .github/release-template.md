<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberClock/master/src-tauri/icons/icon.png" width="120" alt="CyberClock">
</p>

## 📋 CyberClock {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- changelog-summary:start -->
Fixes the tray and Help FAQ links, adds Dogecoin to the donation table, exposes the global hotkey to screen readers, and corrects the README and wiki to match the current app.
<!-- changelog-summary:end -->

> **New to CyberClock?** A cyber-neon Windows clock with analog and digital views, calendar notes, alarms, timers, relaxation tools, and compact floating modes.

---

### ✨ Key Features & Highlights

- 🔗 **FAQ links reach the FAQ**: The tray menu and Help now open the wiki FAQ page instead of dropping you on the wiki home.
- ♿ **Hotkey announced**: The Settings recorder exposes the current global shortcut through `aria-keyshortcuts`, so screen readers read it and it clears when the hotkey is off.
- 🪙 **Dogecoin added**: The donation table in both READMEs lists DOGE with its icon and QR code.
- 📚 **Documentation corrected**: Rust 1.90 minimum, WebView2 as the runtime, the real data paths and uninstaller checkbox, live language switching, the chime radio group, the 3 min to 12 h snooze range, the twenty synthesized alarm tones and the MP3/WAV custom file picker, the 75–200 % zoom, the 20 % auto-fade, the tray menu size, the two missing windows and five undocumented shortcuts.
- 🇪🇸 **Spanish wiki stays in Spanish**: Every internal link on a translated page now points to its `-es` counterpart instead of jumping back to English.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Incluye la corrección de los enlaces de Preguntas frecuentes, Dogecoin en la tabla de donaciones, el atajo global anunciado a los lectores de pantalla y la documentación de README y wiki alineada con la app actual.

> **¿Nuevo en CyberClock?** Un reloj Windows cyber-neón con vistas analógica y digital, notas de calendario, alarmas, temporizadores, herramientas de relax y modos flotantes compactos.

---

### ✨ Novedades destacadas

- 🔗 **Preguntas frecuentes, en su sitio**: La bandeja y Ayuda abren ahora la página de FAQ del wiki en lugar de la portada.
- ♿ **Atajo anunciado**: El campo de Configuración expone el atajo global actual mediante `aria-keyshortcuts`, así los lectores de pantalla lo leen, y lo retira cuando el atajo está desactivado.
- 🪙 **Dogecoin añadido**: La tabla de donaciones de ambos README incluye DOGE con su icono y su código QR.
- 📚 **Documentación corregida**: Rust 1.90 como mínimo, WebView2 como runtime, las rutas de datos reales y la casilla del desinstalador, el cambio de idioma en vivo, el grupo de opciones de las campanadas, la posposición de 3 min a 12 h, los veinte tonos de alarma sintetizados y el selector de archivos MP3/WAV para sonidos propios, el zoom de 75–200 %, el desvanecido al 20 %, el tamaño del menú de la bandeja, las dos ventanas que faltaban y cinco atajos sin documentar.
- 🇪🇸 **El wiki en español se queda en español**: Todos los enlaces internos de una página traducida apuntan ya a su versión `-es` en lugar de saltar al inglés.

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
