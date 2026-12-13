<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberClock/master/src-tauri/icons/icon.png" width="120" alt="CyberClock">
</p>

## 📋 CyberClock {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- changelog-summary:start -->
Fixes the first-run language picker so every language shows its name and applies instantly, repairs the About diagnostic copy, and gives the main window full keyboard access: focusable nav, hidden views out of the tab order, and named switches with visible focus.
<!-- changelog-summary:end -->

> **New to CyberClock?** A cyber-neon Windows clock with analog and digital views, calendar notes, alarms, timers, relaxation tools, and compact floating modes.

---

### ✨ Key Features & Highlights

- 🌐 **First-run language picker fixed**: The onboarding wizard now shows all six languages by their native names, marks the active one, and applies your choice to the whole interface the moment you click.
- ⌨️ **Keyboard access throughout the main window**: The bottom navigation is made of real buttons with a visible focus ring, hidden views and closed dialogs leave the tab order, and every Settings switch is named after its row with a focus ring you can actually see.
- ♿ **Fields with proper names**: Timer duration inputs and the calendar note field now expose accessible names, so screen readers announce them correctly in every language.
- 🛠️ **About diagnostics repaired**: Copying the diagnostic information from About works again instead of failing silently.
- 🔔 **Update notice, complete**: The in-app update notice lists every release highlight, and the tray update signal now uses the suite-style notice button.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Corrige el selector de idioma del primer arranque para que cada idioma muestre su nombre y se aplique al instante, repara el diagnóstico del panel Acerca de y da a la ventana principal acceso completo por teclado: navegación enfocable, vistas ocultas fuera del orden de tabulación e interruptores con nombre y foco visible.

> **¿Nuevo en CyberClock?** Un reloj Windows cyber-neón con vistas analógica y digital, notas de calendario, alarmas, temporizadores, herramientas de relax y modos flotantes compactos.

---

### ✨ Novedades destacadas

- 🌐 **Selector de idioma del primer arranque, corregido**: El asistente muestra ahora los seis idiomas con su nombre nativo, marca el activo y aplica tu elección a toda la interfaz en el momento en que haces clic.
- ⌨️ **Acceso por teclado en toda la ventana principal**: La navegación inferior está formada por botones reales con anillo de foco visible, las vistas ocultas y los diálogos cerrados salen del orden de tabulación, y cada interruptor de Configuración lleva el nombre de su fila con un anillo de foco que sí se ve.
- ♿ **Campos con nombre adecuado**: Los campos de duración del temporizador y el campo de nota del calendario exponen ahora nombres accesibles, para que los lectores de pantalla los anuncien correctamente en cada idioma.
- 🛠️ **Diagnóstico de Acerca de, reparado**: Copiar la información de diagnóstico desde el panel Acerca de funciona de nuevo en lugar de fallar en silencio.
- 🔔 **Aviso de actualización, completo**: El aviso dentro de la app enumera todas las novedades de la versión, y la señal de actualización de la bandeja usa ahora el botón de aviso estilo suite.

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
