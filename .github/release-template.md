<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberClock/master/src-tauri/icons/icon.png" width="120" alt="CyberClock">
</p>

## 📋 CyberClock {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- changelog-summary:start -->
Ships a single zip backup that carries custom alarm sounds, automatic snapshots marked by content, keyboard-accessible calendar days and confirmation dialogs, and one fixed danger colour for destructive cues.
<!-- changelog-summary:end -->

> **New to CyberClock?** A cyber-neon Windows clock with analog and digital views, calendar notes, alarms, timers, relaxation tools, and compact floating modes.

---

### ✨ Key Features & Highlights

- 💾 **Backups carry your sounds**: Export writes one `.zip` with settings, notes, timers and every custom alarm sound, and importing it repoints each alarm at the restored copy. Older JSON exports still import.
- 🗂️ **Automatic snapshots, now complete**: The rotating snapshots include custom sounds too, each row says whether it holds sounds or settings only, and a line above the list shows when the last copy was taken.
- ⌨️ **Calendar from the keyboard**: Day cells are focusable, Enter or Space opens the selected day, and the arrow keys walk the grid with a visible focus ring.
- ✅ **Confirmation dialogs that explain themselves**: Each one carries an icon for its subject (check, alert, trash, download, restore), the message uses the interface typeface, and the keyboard works: Escape cancels, Enter confirms.
- 🎯 **Clearer close choice**: Minimize to tray is marked as the recommended option in the first-close dialog, which also starts with keyboard focus.
- 🎨 **Consistent danger colour**: Deletes, resets, exit cues and timer warnings derive from one fixed red token, so they no longer shift with a green or blue accent.
- 🪟 **Tighter About window**: The dialog is now 570×457, sized to its own content instead of leaving empty space above the footer.
- 📌 **Tray polish**: The pin tip follows the suite look, the flyout panels drop their redundant titles, and the suite rows read their one-line labels from all six language catalogs.
- 📚 **Updated documentation**: A translation contribution guide, a multilingual interface wiki page, and corrected shortcut and window-size tables in both READMEs.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Incluye una copia de seguridad en un único zip con los sonidos de alarma personalizados, instantáneas automáticas marcadas por contenido, calendario y diálogos de confirmación manejables con teclado, y un color de peligro fijo para las acciones destructivas.

> **¿Nuevo en CyberClock?** Un reloj Windows cyber-neón con vistas analógica y digital, notas de calendario, alarmas, temporizadores, herramientas de relax y modos flotantes compactos.

---

### ✨ Novedades destacadas

- 💾 **Las copias incluyen tus sonidos**: La exportación genera un único `.zip` con los ajustes, las notas, los temporizadores y cada sonido de alarma personalizado, y al importarlo cada alarma vuelve a apuntar a su copia. Los JSON anteriores se siguen importando.
- 🗂️ **Instantáneas automáticas completas**: Las copias rotativas incluyen también los sonidos personalizados, cada fila indica si lleva sonidos o solo ajustes, y una línea sobre la lista muestra cuándo se tomó la última copia.
- ⌨️ **Calendario con el teclado**: Los días reciben el foco, Enter o Espacio abre el día seleccionado y las flechas recorren la cuadrícula con un anillo de foco visible.
- ✅ **Diálogos de confirmación que se explican**: Cada uno lleva un icono según su tema (check, alerta, papelera, descarga, restauración), el mensaje usa la tipografía de la interfaz y el teclado funciona: Escape cancela y Enter confirma.
- 🎯 **Cierre más claro**: Minimizar a la bandeja aparece como opción recomendada en el diálogo del primer cierre, que además empieza con el foco del teclado.
- 🎨 **Color de peligro coherente**: Los borrados, los reinicios, la salida y los avisos del temporizador salen de un único rojo fijo, así que ya no cambian con un acento verde o azul.
- 🪟 **Ventana Acerca de más ajustada**: El diálogo mide ahora 570×457, ajustado a su contenido en lugar de dejar espacio vacío sobre el pie.
- 📌 **Bandeja pulida**: El aviso de fijar sigue el estilo de la suite, los paneles laterales pierden sus títulos redundantes y las filas de la suite leen su etiqueta de una línea desde los seis catálogos de idioma.
- 📚 **Documentación actualizada**: Guía para contribuir traducciones, página wiki de interfaz multilingüe y tablas de atajos y tamaños de ventana corregidas en ambos README.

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
