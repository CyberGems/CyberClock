# Envíos a winget

[English](winget-submissions.md) · **Español**

Instrucciones para mantener los envíos de CyberClock. Los releases automáticos conservan por defecto la congelación de los PR en cola.

## Sustituir una versión defectuosa en cola

Los envíos automáticos de releases siguen congelando un PR con `Validation-Completed`. Si su instalador tiene un defecto confirmado, publica primero un release estable corregido, con una versión superior y sus propios instaladores. Nunca sustituyas un binario en la URL antigua ni reutilices el número de versión anterior. La excepción explícita siguiente reinicia las validaciones y la revisión; no garantiza conservar la misma prioridad.

Ejecuta manualmente el workflow de envío, indicando los tres campos de sustitución:

```powershell
gh workflow run submit-winget.yml --repo CyberGems/CyberClock -f release_tag="v{version}" -f replace_queued_pr="{number}" -f replace_queued_version="{defective-version}" -f replacement_reason="{reason}"
```

- `inputs.release_tag` identifica el último release estable publicado, que debe ser posterior a la versión en cola.
- `inputs.replace_queued_pr` identifica el PR existente exacto. El script rechaza un PR ausente, un número distinto o varios PR pendientes del paquete, en lugar de crear otro o cerrar duplicados.
- `inputs.replace_queued_version` debe coincidir con la versión defectuosa que contiene ese PR.
- `inputs.replacement_reason` es una explicación no vacía, de una sola línea y hasta 1000 caracteres. Queda registrada en la descripción administrada del PR, conservando las notas de los revisores.

El script pausa la revisión convirtiendo el PR en borrador, avanza su rama existente con un commit sin force-push, verifica la versión, los archivos y los hashes de los blobs de los manifiestos, y lo devuelve a revisión. Un PR que ya era borrador permanece así.

Si la sustitución o la verificación falla después de pausar, revisa el PR y mantenlo en borrador hasta confirmar los manifiestos corregidos; reintentar una sustitución ya registrada no realiza nuevas escrituras ni cambia automáticamente el estado de borrador.

Para usarlo en local, añade `--replace-queued-pr`, `--replace-queued-version` y `--replacement-reason` junto a `--manifest-directory`. Los eventos alojados de release, push y pull request no pueden solicitar la excepción.

El token necesita acceso al fork propio y a los PR de upstream, incluido `workflow` cuando la rama incorpora cambios en los workflows de upstream. El flujo predeterminado también vuelve a comprobar la congelación antes de actualizar una rama, para que una validación que termine durante la ejecución no la descongele silenciosamente.
