<p align="center">
  <a href="./README.md">English</a> · Español
</p>

<p align="center">
  <a href="https://cybergems.org/es/apps/cyberclock/">
    <img src="https://cybergems.org/banners/es/cyberclock.png" alt="Reloj, temporizador, cronómetro y calendario" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/CyberGems/CyberClock/releases/latest"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FCyberGems%2FCyberClock%2Fmaster%2Fpackage.json&query=%24.version&prefix=%20Descargar%20v&suffix=%20&style=for-the-badge&label=&labelColor=0891B2&color=0891B2" alt="Descargar la última versión" /><img src="https://img.shields.io/badge/Windows_10%2F11_(64--bit)-2563EB?style=for-the-badge" alt="Windows 10/11 (64 bits)" /></a>
  &nbsp;<a href="https://github.com/CyberGems/CyberClock/releases"><img src="https://img.shields.io/badge/Todas_las_versiones-30363D?style=for-the-badge&logo=github&logoColor=white" alt="Todas las versiones" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Licencia-GPL--3.0--only-1F2428.svg?style=flat-square&color=334155" alt="Licencia" />&nbsp;
  <img src="https://img.shields.io/badge/Plataforma-Windows_10%2F11-1F2428.svg?style=flat-square&color=334155" alt="Plataforma" />&nbsp;
  <img src="https://img.shields.io/badge/Tauri-2-1F2428.svg?style=flat-square&logo=tauri&logoColor=white&color=334155" alt="Tauri" />&nbsp;
  <a href="https://github.com/CyberGems/CyberClock/wiki/Home-es"><img src="https://img.shields.io/badge/Wiki-Documentaci%C3%B3n-1F2428?style=flat-square&logo=gitbook&logoColor=white&color=334155" alt="Wiki" /></a>&nbsp;
  <a href="https://github.com/CyberGems/CyberClock/releases"><img src="https://img.shields.io/badge/Notas_de_la_versi%C3%B3n-475569?style=flat-square" alt="Notas de la versión" /></a>
</p>

---

<div align="center">

### Reloj, calendario, temporizadores, paisajes sonoros y reloj parlante opcional en una aplicación ligera.

</div>

<p align="center">
  <a href="https://cybergems.org/es/apps/cyberclock/">
    <img src="https://cybergems.org/featured/cyberclock-es.webp" alt="Vista destacada de CyberClock en escritorio" width="840" />
  </a>
</p>

---

## 📑 Índice

- [👋 Introducción](#-introducción)
- [🖼️ Capturas](#️-capturas)
- [🕐 ¿Por qué CyberClock?](#-por-qué-cyberclock)
- [✨ Funciones principales](#-funciones-principales)
- [⬇️ Instalación](#️-instalación)
- [🧭 Cómo usar la app](#-cómo-usar-la-app)
- [🛠️ Stack tecnológico y arquitectura](#️-stack-tecnológico-y-arquitectura)
- [⌨️ Atajos de teclado](#️-atajos-de-teclado)
- [⭐ Dale una estrella a CyberClock](#-dale-una-estrella-a-cyberclock)
- [❤️ Donar](#️-donar)
- [📄 Licencia](#-licencia)
- [❓ Preguntas frecuentes](#-preguntas-frecuentes)
- [🔗 Ver también](#-ver-también)

<details>
<summary><strong>🔗 Enlaces relacionados (fuera de este README)</strong></summary>

- 🌐 [CyberClock en la web](https://cybergems.org/es/apps/cyberclock/) — resumen, descarga y guía de SmartScreen
- 📚 [Documentación y FAQ — Wiki](https://github.com/CyberGems/CyberClock/wiki/Home-es) — solución de problemas y guías detalladas
- 💾 [Releases](https://github.com/CyberGems/CyberClock/releases) — instaladores, versiones portátiles y changelog
- 🟣 [Suite CyberGems](https://github.com/CyberGems) — todas las apps de código abierto

</details>

---

## 👋 Introducción

El tiempo en un escritorio suele llegar por partes: el reloj de la barra de tareas, un calendario aparte, el temporizador del móvil, un cronómetro que nunca recuerdas dónde pusiste. CyberClock los reúne en una sola ventana con esferas analógicas y digitales de 10 diseños, un calendario completo con agenda y notas del día, temporizador de cuenta atrás, cronómetro de precisión y alarmas, además de un reloj parlante opcional que anuncia la hora y lee las alarmas en voz alta. Las herramientas principales se desprenden como su propio widget flotante: reloj, calendario, temporizador, cronómetro o sesión de relajación, cada uno con su propio diseño y siempre visible sobre tus demás ventanas. El Modo Mini reduce toda la app a una barra compacta con 20 skins, un módulo de bienestar añade paisajes sonoros grabados, y cada ajuste de acento, tamaño y transparencia se queda en local, con copias automáticas de tus alarmas, notas y preferencias en la carpeta que elijas. Construido con **Tauri v2** y **Rust**.

*Gratuito y de código abierto: sin anuncios, sin rastreo, sin telemetría y sin SDK de analítica. Solo disfrútalo.*


- **Privacidad:** consulta [PRIVACY.es.md](PRIVACY.es.md). CyberClock no envía tus datos por su cuenta. Las únicas conexiones automáticas están listadas ahí y ninguna contiene datos personales.

> 🌐 La interfaz admite varios idiomas. Consulta [Idiomas y localización](https://github.com/CyberGems/CyberClock/wiki/Languages-and-Localization-es) para ver la lista actual y cómo cambiarlos.

---

## 🖼️ Capturas

![Ventana principal de CyberClock con reloj analógico, reloj digital superior, calendario de tres meses, agenda de próximos días y resumen de hoy](docs/screenshots/main-es.png)

*Vista en modo completo con esfera Segmentos, calendario trimestral, notas próximas y resumen de la fecha actual.*

![Catálogo de las 20 skins del Modo Mini de CyberClock: #1 a #10 en diseño en línea de una fila a la izquierda y #11 a #20 en diseño apilado de dos filas a la derecha](docs/screenshots/mini-es.png)

*Las 20 skins disponibles del Modo Mini: diseños #1 a #10 en formato en línea de una fila (izquierda) y #11 a #20 apilados de dos filas (derecha).*

Consulta la galería completa de capturas en [cybergems.org](https://cybergems.org/es/apps/cyberclock#capturas).

---

## 🕐 ¿Por qué CyberClock?

La mayoría de las apps de reloj te muestran la hora y nada más. CyberClock transforma tu escritorio en un **centro de productividad y bienestar**: medición elegante del tiempo, herramientas de precisión para el trabajo y el estudio, y un módulo de relajación para desconectar. Todo empaquetado en una app Tauri ligera y con rendimiento nativo.

| Necesidad | Solución |
|---|---|
| Medición elegante del tiempo | Reloj analógico renderizado en canvas + pantalla digital con 10 diseños de esfera seleccionables |
| Mantente organizado | Calendario completo con agenda, notas por día, fase lunar y calendario flotante |
| Mide tu trabajo | Temporizador, cronómetro de precisión y widgets flotantes de escritorio persistentes |
| Relájate y concéntrate | 6 paisajes sonoros ambientales grabados con mezcla de capas |
| Escucha la hora | Reloj parlante opcional con voces de Windows, tres estilos de anuncio, horas de silencio y lectura de alarmas |
| Ahorra espacio en pantalla | Modo Mini: barra de reloj compacta siempre visible con 20 skins únicas |
| No pierdas tus alarmas | Copias automáticas rotativas en cada inicio y antes de cada restauración, con tus sonidos de alarma personalizados, carpeta propia y retención |
| Hazlo tuyo | 11 tintes de acento, escala de tamaño de texto, controles de transparencia, multi-monitor |

---

## ✨ Funciones principales

### 🕐 Reloj y calendario
- **Reloj analógico:** renderizado en canvas con animaciones suaves y acentos neón; puede ocultarse en el modo completo para dar todo el ancho al calendario
- **Diez diseños de esfera:** Segmentos, Minimalista, Clásica, HUD, Cuántica, Cronógrafo, Matriz Hex, Núcleo Reactor, Circuito PCB y la esfera Corona de Gemas con el tinte de acento
- **Pantalla digital:** fuente Space Grotesk con celdas de dígitos de ancho fijo (12H / 24H)
- **Reloj ampliado:** haz clic en el reloj o la fecha de la barra de título para llenar toda la pantalla con el reloj digital: saludo, barra de progreso de segundos, próxima alarma y el nombre editable de la esfera (haz clic para cambiarlo). Incluye su propio botón de Modo Mini y muestra siempre los segundos; Esc, la flecha de regreso o un clic en el fondo vuelven al panel, y su estado abierto se recuerda entre reinicios
- **Calendario completo:** vista mensual con agenda y notas por día
- **Inteligencia de fechas:** día del año, semana ISO, días restantes, fase lunar
- **Notas del día:** adjunta notas a fechas concretas con un editor en ventana
- **Widget de calendario flotante:** calendario de escritorio compacto e independiente con 10 skins ciberpunk/neón, rotación automática diaria, ventana emergente de selección de fecha, vistas previas rápidas de notas, navegación multi-mes y menú contextual propio
- **Widget de reloj analógico flotante:** reloj analógico de escritorio flotante con diseños de esfera personalizables, siempre visible y con visibilidad en la barra de tareas

### ⏱️ Temporizador y cronómetro
- **Temporizador de cuenta regresiva:** pantalla digital grande con milisegundos, botones de preajuste, barra de progreso visual y estado de advertencia
- **Cronómetro:** medición de precisión con registro de vueltas, delta frente al promedio, resaltado de la mejor/peor vuelta y exportación al portapapeles
- **Widgets flotantes de escritorio:** abre ventanas compactas independientes de temporizador y cronómetro con soporte de varias ranuras; los widgets se recuerdan y se restauran entre reinicios de la app
- **Skins independientes y renombrado:** elige skins distintas por tipo de widget (Reloj Mini, Temporizador, Cronómetro) y personaliza los títulos de los widgets
- **Lanzamiento entre widgets:** crea fácilmente temporizadores, cronómetros, relojes analógicos, calendarios o una sesión de relajación desde el menú contextual de cualquier widget activo
- **Preajustes del temporizador flotante:** suma 30s, 1m, 5m, 10m o 15m a la duración armada sin iniciar la cuenta regresiva (se puede ocultar desde el menú contextual)
- **Dígitos en reposo y pantalla ampliada:** dígitos de contador mejorados en todas las skins, con el estado a cero atenuado hasta que se arma un tiempo

### 🧘 Módulo de relajación
- **6 paisajes sonoros ambientales:** Noche, Bosque, Espacio Exterior, Océano, Lluvia, Chimenea
- **Audio ambiental grabado:** seis paisajes sonoros reales reproducidos con la Web Audio API, con síntesis procedural como respaldo si faltan los archivos
- **Pausa real:** al pausar, el audio baja suavemente y se congela el tiempo de sesión. Al reanudar, el audio sube gradualmente desde el mismo punto (la barra espaciadora alterna reproducir/pausar)
- **Mezcla ambiental:** Usa el **+** de una tarjeta para añadir esa pista a la mezcla (Lluvia + Chimenea, Océano + Espacio Exterior…). Pulsa la tarjeta para reproducirla sola. Despliega **Capas de la mezcla** en el reproductor para ajustar el volumen de cada capa o quitarla. Al plegarla quedan visibles el resumen y **Volumen general**. Al reabrir CyberClock, se recuperan la mezcla, el volumen de cada capa y el estado plegado o desplegado de la lista. Usa Reanudar en Relax para volver a escucharla. Volumen general controla toda la mezcla
- **Flujo Zen:** reproducción aleatoria de todas las pistas con un clic
- **Parada Automática suave:** el temporizador de parada automática funde el audio suavemente durante el último minuto
- **Visualizador de espectro de audio:** visualización de frecuencias en tiempo real
- **Widget de Relax:** sesión compacta de escritorio con el nombre de la pista, un botón grande para reproducir o pausar, controles de detener, siguiente y aleatorio, Volumen general y controles para añadir, quitar o ajustar capas, estado de reproducción, la cuenta regresiva y los controles de Parada Automática, un Espectro de Audio que puedes ocultar desde el menú del widget y 10 diseños. Usa el botón **Widget de Relax** para abrirlo o cerrarlo. El widget controla la sesión principal de Relax y puede reanudar la mezcla guardada con el modo completo oculto
- **Tiempo de sesión:** tiempo transcurrido y cuenta regresiva de Parada Automática junto a la pista y los controles. La duración elegida se recupera en Relax y en el widget al reabrir CyberClock
- **Mezclas guardadas:** usa el icono de lista en Relax o en el widget para guardar, cargar, renombrar o eliminar mezclas. Elige **Actualizar con la mezcla actual** para guardar las capas de la sesión y sus volúmenes individuales en una mezcla existente. En Relax también puedes ajustar las capas activas directamente en sus tarjetas
- **Programador automático:** programa horarios de reproducción automática. CyberClock recuerda si dejaste esta sección plegada o desplegada al reabrir la app
- **Aviso de silencio:** un banner discreto con un botón de Activar con un clic si el audio global está silenciado

### 📌 Modo Mini
- **20 skins únicas:** diseños distintos para la barra de reloj compacta, cada uno con sus propias dimensiones y zoom opcional (75 %, 100 %, 125 %, 150 % o 200 %)
- **Nota emergente nativa:** ventana emergente al pasar el cursor que muestra notas del calendario y alarmas activas, con creación, edición y eliminación de notas directamente en el escritorio
- **Herramientas flotantes con skin:** las ventanas de temporizador y cronómetro reutilizan los diseños seleccionados con disposiciones dimensionadas para sus controles
- **Zoom individual por widget:** controles de escala independientes para ajustar el tamaño de cada herramienta flotante por separado
- **Ocultación automática en pantalla completa multi-monitor:** el reloj mini y los widgets flotantes se ocultan solos ante aplicaciones o juegos en pantalla completa en cualquier monitor conectado
- **Controles de transparencia:** deslizadores de opacidad del fondo y del contenido
- **Siempre visible:** mantiene el reloj visible sobre otras ventanas
- **Bloqueo de posición:** bloqueo contextual por widget (Reloj Mini, Temporizadores, Cronómetros, Reloj Analógico, Calendario, Relajación)
- **Desvanecido automático (atenuación por inactividad):** desvanecido opcional al 70 %, 50 % o 30 % tras 5 o 10 segundos, o al 20 % tras 5 segundos; al pasar el cursor se restaura la opacidad completa al instante
- **Mostrar Fecha y Mostrar Segundos:** interruptores en el menú del Modo Mini; ocultar la fecha acorta la barra (ambas vuelven al pasar el cursor)
- **Avance del Día:** línea opcional en el borde inferior de la barra mini. Al pasar el cursor muestra cuánto del día ha pasado, en porcentaje
- **Clic a través:** deja que los clics del ratón atraviesen el reloj mini y los widgets flotantes (se alterna desde los menús contextuales, la bandeja o desde Configuración)

### 🔔 Alarmas y campanadas
- **Locución de hora (Reloj Parlante).** En **Hora** elige campanadas horarias o locución cada 15, 30 o 60 minutos. El timbre previo opcional usa el 70 % del volumen de la voz. En **Voz** puedes elegir o instalar voces de Windows y ajustar el estilo (Natural, Militar / 24h, Conciso). Activa **Leer las alarmas en voz alta** en **Alarmas** y cambia esa preferencia para una alarma desde su editor
- **Campanadas horarias y alertas:** campanadas de cuarto de hora (:00, :15, :30, :45), media hora (:00, :30) y en punto (:00) con control de volumen dedicado, vistas previas de prueba instantánea y ventana de silencio. Solo hay un intervalo activo a la vez; cada uno conserva su sonido, su botón Probar y su archivo personalizado
- **Volumen de campanadas dedicado:** deslizador de volumen independiente para las campanadas horarias y las alertas de intervalo, que conserva el volumen maestro de alarma
- **6 sonidos de campanada:** Campana de Cristal, Timbre Suave, Arpegio Neón, Gong Zen, Aurora y Caja de Música para las campanadas horarias
- **Campanada personalizada:** carga tu propio archivo de audio para un intervalo de campanada
- **Ventana de horario:** silencia las campanadas durante horas concretas
- **Alarmas:** vista de Alarmas con preajustes, tarjetas y diseñador. Elige glifos visuales de un catálogo de 24 iconos, configura repetición de sonido con preajustes de pausa (0s, 1s, 2s…30s), o programa una vez, diario, entre semana, fines de semana o días personalizados. Las alarmas nuevas empiezan en Sin sonido, con veinte tonos sintetizados o tu propio MP3 o WAV. Posponer va de 3 minutos a 12 horas, con la duración en el desplegable junto al botón Posponer; al sonar la alarma se restaura y enfoca el Modo Completo. Eliminar después de la alarma la quita al cerrar el aviso. Duplicar copia una alarma, y las plantillas guardan una configuración sin programarla

### 🖥️ Integración con escritorio
- **Bandeja del sistema:** menú emergente HTML personalizado con navegación deslizante, anclado al icono de la bandeja (con compatibilidad para barras de tareas verticales) y con submenú de Ayuda completo, incluido un acceso al diálogo de fecha y hora de Windows. Un clic izquierdo trae el reloj delante y no lo oculta. El menú dice si está en pantalla, y lista Modo Completo y Modo Mini juntos, con el actual marcado. Nueva Alarma abre el diseñador en Modo Completo
- **Opciones de minimizar y cerrar:** botón dedicado para minimizar en la barra de título, comportamiento al cerrar configurable (minimizar a la bandeja, pasar a Modo Mini o salir) con diálogo de confirmación en el primer cierre, botón de cierre directo y descarte desde el fondo
- **Buscar ajustes:** localiza opciones de todas las pestañas por nombre, descripción o sección. Pulsa `Ctrl+F` en Configuración y selecciona un resultado para ir al control original.
- **Atajo global:** muestra u oculta el reloj desde cualquier lugar (Alt+Shift+C por defecto; graba tu propia combinación o desactívala en Configuración)
- **Monitor automático:** el modo completo se abre en el monitor donde está el ratón (estilo CyberLauncher), o fíjalo a una pantalla preferida
- **Modo completo en el área de trabajo:** el modo completo llena el área de trabajo de la pantalla seleccionada y queda fijado allí: se respetan barras de tareas ancladas en cualquier borde, y el arrastre o el doble clic de maximizar/restaurar no pueden romper el diseño
- **Guardián de precisión del reloj:** comprobación periódica de desfase NTP mostrada en Configuración, con notificación de Windows cuando la hora del sistema se desvía más de un minuto
- **Soporte multi-monitor:** elige en qué pantalla aparece CyberClock; los cambios de pantalla se detectan y la ventana se reposiciona sola
- **Inicio automático con Windows:** inicio basado en el registro, ofrecido como opción en el propio instalador y sincronizado con el interruptor de Configuración (la app reconcilia ambos en cada arranque)
- **Avisos de actualización:** búsqueda opcional al iniciar. Un aviso flotante muestra una vista previa de las notas bilingües y permite iniciar, cancelar o completar la actualización cuando quieras.
- **Seis idiomas de interfaz:** inglés, español, alemán, francés, italiano y portugués de Brasil, con la lista de idiomas en un único registro y un guard de localización en CI
- **Respaldo y Datos:** exporta un único `.zip` con la configuración, las alarmas, las notas, los temporizadores y tus sonidos de alarma personalizados, e impórtalo de vuelta (las exportaciones JSON antiguas se siguen importando); copias automáticas rotatorias en cada inicio y antes de cada restauración, con carpeta propia y número de copias a conservar; restaura cualquier copia (antes se guarda una instantánea de seguridad), abre la carpeta de datos local o restablece los valores de fábrica desde una pestaña dedicada
- **Ventana Acerca de accesible:** Acerca de estándar de la suite con enlaces, opciones de donación, apps destacadas de la suite, búsqueda de actualizaciones y entrada "Acerca de..." en todos los menús contextuales de widgets flotantes y Modo Mini. Cada uno de esos menús abre con el nombre del widget y CyberClock
- **Bienvenida personalizada:** un nombre para mostrar opcional añade un saludo según la hora junto a la marca CyberClock cuando se abre el modo completo

---

## ⬇️ Instalación

### Instalación (recomendada)

1. Descarga el instalador más reciente desde [Releases](https://github.com/CyberGems/CyberClock/releases/latest)
2. Ejecuta el instalador `.exe`, elige uno de los seis idiomas del instalador y sigue el asistente (ofrece iniciar CyberClock con Windows)
3. Inicia CyberClock. No necesitas ningún otro requisito: **no** necesitas Node.js, Rust ni ninguna herramienta de desarrollador

### Versión portable

- Descarga `CyberClock_<version>_x64-portable.zip` desde el [último release](https://github.com/CyberGems/CyberClock/releases/latest)
- Extráelo a cualquier carpeta y ejecuta `CyberClock.exe`
- La configuración y los sonidos de alarma importados se guardan en una carpeta `data/` junto al ejecutable; actualiza las copias portables descargando el siguiente ZIP desde la página del release

### 🛡️ Windows SmartScreen

Windows puede mostrar un aviso de SmartScreen la primera vez que ejecutas el instalador de CyberClock: esta es una app de hobby sin firmar, así que Windows aún no ha construido reputación para el archivo. Esto es esperado; el código fuente es público para que puedas inspeccionar exactamente qué hace.

Para continuar:

<details>
<summary><strong>Cómo ejecutar el instalador (paso a paso)</strong></summary>

Windows muestra este aviso para cualquier instalador sin un certificado de firma de código de pago; no significa que el archivo sea inseguro. No hagas clic en "No ejecutar":

1. Ejecuta el instalador `CyberClock_{version}_x64-setup.exe`. Windows puede mostrar el diálogo azul "Windows protegió tu PC".

![Aviso de Windows SmartScreen](https://cybergems.org/branding/smartscreen-warning.svg)

2. Haz clic en el pequeño enlace **Más información**. El diálogo expandido muestra tu instalador: `CyberClock_{version}_x64-setup.exe`.

![Diálogo de SmartScreen tras Más información](https://cybergems.org/branding/smartscreen-runanyway.svg)

3. Haz clic en **Ejecutar de todos modos**. El instalador arranca con normalidad.

Puedes verificar el archivo de forma independiente: compara el SHA con el release de GitHub, escanéalo en VirusTotal o compila desde el código fuente. Más detalles: [guía de SmartScreen en el sitio web](https://cybergems.org/es/download#smartscreen).

</details>

---

## 🧭 Cómo usar la app

CyberClock se abre en la vista completa del reloj; el icono de la bandeja lo mantiene a mano cuando está oculto y `Alt+Shift+C` lo muestra u oculta en su modo actual.

1. Abre **Temporizador**, pulsa **25m** para un bloque de concentración y pulsa **INICIAR**.
2. Cuando suene, toma un descanso de 5 minutos. Repite tres o cuatro veces antes de uno más largo.
3. Haz clic derecho en el icono de la bandeja y elige **Nuevo Temporizador** para dejar la cuenta regresiva flotando sobre otras apps.

Los ajustes, las notas, las alarmas y los temporizadores se guardan en tu PC y se pueden exportar en un único `.zip` que incluye además tus sonidos de alarma personalizados. Cambia o desactiva el atajo global en **Configuración → General → Mostrar u ocultar el reloj**; el reloj mini no tiene atajos fijos propios, pero Mayús+F10 (o la tecla Menú) abre su menú contextual igual que el clic derecho.

Consulta [¿Cómo se usa CyberClock?](https://github.com/CyberGems/CyberClock/wiki/How-Do-You-Use-es) para ver ejemplos cotidianos y las guías completas.

---

## 🛠️ Stack tecnológico y arquitectura


### Requisitos del sistema

| Requisito | Mínimo |
|---|---|
| **Sistema operativo** | Windows 10 de 64 bits o posterior |
| **Arquitectura** | x64 |
| **Procesador** | Doble núcleo a 1 GHz o equivalente |
| **Memoria** | 2 GB |
| **Espacio en disco** | ~100 MB |
| **Entorno de ejecución** | WebView2 Evergreen Runtime (el instalador lo descarga) |
| **Privilegios** | Usuario estándar |

- **Plataforma:** Windows 10 / 11
- **Framework:** Tauri v2 (backend en Rust + frontend HTML/CSS/JS)
- **Audio:** Web Audio API — paisajes grabados, mezcla con fundido y síntesis de respaldo
- **Estilos:** propiedades CSS personalizadas para theming dinámico
- **Arquitectura:** multiventana (main, mini, menu, tray_menu, about, mini_tip, tray_pin_tip) más ventanas flotantes dinámicas de widget, con comandos y eventos de Tauri

```
CyberClock/
├── src/                    Frontend (HTML/CSS/JS)
│   ├── main/              Ventana principal (reloj, calendario, temporizador, cronómetro, relajación)
│   ├── mini/              Barra de reloj del Modo Mini + su menú contextual
│   ├── tray/              Menú de la bandeja del sistema
│   ├── about/             Ventana Acerca de
│   ├── shared/
│   │   ├── themes.css     Tokens de diseño (base sobria única + capa de acento derivada)
│   │   ├── tint.js        Motor de tinte de acento (11 presets, semillas normalizadas)
│   │   ├── base.css       Estilos base
│   │   ├── i18n.js        Motor de i18n (seis idiomas)
│   │   ├── languages.js   Registro de idiomas (espejo de languages.json)
│   │   ├── locales/       Un catálogo JSON por idioma
│   │   ├── locales.generated.js  Catálogos como global de script clásico
│   │   ├── icons.js       Sistema de iconos SVG
│   │   ├── audio-engine.js Reproducción Web Audio, mezcla en capas y pausa real
│   │   └── tauri-bridge.js Puente a la API de Tauri
│   └── assets/
│       ├── images/        Iconos y gráficos
│       └── sounds/        Archivos de audio ambiental
└── src-tauri/             Backend en Rust
    ├── src/
    │   ├── main.rs        Punto de entrada
    │   ├── lib.rs         Lógica central (ventanas, bandeja, inicio, programador)
    │   ├── settings.rs    Almacenamiento atómico de configuración
    │   └── updater.rs     Sistema de actualizaciones
    ├── bin/               open-taskbar-settings.exe, compilado desde OpenTaskbarSettings.cs
    ├── capabilities/      Permisos de Tauri
    └── icons/             Iconos de la app
```

### Arquitectura multi-ventana

CyberClock abre las ventanas auxiliares y los widgets flotantes bajo demanda. En Modo Mini, Modo Completo se carga en segundo plano para las sesiones programadas y el widget de Relax. Al volver al Modo Mini o cerrar el widget, CyberClock libera Modo Completo cuando no hay audio en curso ni temporizadores, cronómetros o ediciones pendientes.

| Ventana | Propósito | Tamaño |
|---|---|---|
| `main` | Aplicación completa (reloj, calendario, temporizador, cronómetro, relajación) | 1024×768 y se extiende al área de trabajo del monitor |
| `mini` | Barra de reloj compacta | 260×48 base y luego la skin y el zoom elegidos |
| `menu` | Menú contextual del Modo Mini y los widgets | 292 px de ancho, alto ajustado al contenido |
| `tray_menu` | Menú de la bandeja del sistema | 290 px de ancho y 420–460 px de alto, se ensancha a 544 px al abrir su panel lateral |
| `about` | Acerca de CyberClock | 570×457 al abrir |
| `mini_tip` | Agenda, avisos de actualización y controles de alarma del Modo Mini | Se ajusta al contenido |
| `tray_pin_tip` | Aviso de primer inicio para mantener visible el icono de la bandeja | 380 px de ancho, 220–460 px de alto |
| `float-*` | Widgets flotantes que se abren por separado | Depende del widget y del zoom |

La comunicación entre frontend y backend usa comandos de Tauri (`invoke()`) y eventos (`emit()`). Las actualizaciones de configuración se transmiten mediante el evento `settings:updated` en todas las ventanas.

### Compilar desde el código fuente (desarrolladores)

Solo necesario si quieres modificar CyberClock o compilarlo tú mismo; los usuarios normales pueden omitir esta sección.

#### Requisitos previos

- [Node.js](https://nodejs.org/) (última LTS)
- [Rust](https://www.rust-lang.org/) 1.90+
- Tauri CLI, instalado por `npm install` (no hace falta configurarlo aparte)

#### Desarrollo

```bash
npm install
npm run dev
```

#### Compilación para producción

```bash
npm run build
```

El ejecutable compilado es `CyberClock.exe` y el instalador NSIS queda en `src-tauri/target/release/bundle/nsis/`.

#### Comprobaciones

```bash
npm test                # pruebas unitarias (node --test)
npm run i18n:check      # paridad de catálogos, claves del marcado e idiomas del instalador
node scripts/smoke.mjs  # comprobación rápida del repositorio
```

Después de editar `src/shared/locales/*.json`, ejecuta `npm run i18n:sync` antes de la comprobación.

#### Entorno solo para releases

- `TAURI_SIGNING_PRIVATE_KEY` y `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: firman los artefactos del actualizador y `latest.json`. Sin ellas, el empaquetado se detiene con "A public key has been found, but no private key".
- `--startup`: bandera interna que escribe la entrada de inicio de Windows; es la que selecciona el Modo Mini al arrancar cuando esa opción está activa.
- `CYBERCLOCK_TEST_WEBVIEW2_ARGS=--remote-debugging-port=9222` y `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`: solo en compilaciones de depuración; las define `npm run tray:check:local` (`scripts/run-tray-check.ps1`) para que WebView2 abra el puerto de DevTools que usa `scripts/check-tray-rows.mjs`. El runner escribe sus logs en una carpeta temporal, no en la raíz del repositorio, y admite `-StopAfter` para detener la app al terminar.
- Compilación para Microsoft Store: `npx tauri build --features msstore --config src-tauri/tauri.msstore.json` (ya documentada en `Cargo.toml`).

### 🎨 Temas y personalización

#### 11 tintes de acento
Una paleta estructural sobria, con superficies de azul marino profundo y texto neutro, donde el color entra solo a través del acento: resplandores, bordes, resaltados y un sutil toque ambiental en los paneles. La interfaz nunca se inunda de color.

- **Cian** *(predeterminado)*: cian tropical tranquilo
- **Hielo**: hielo pálido sobre azul marino profundo
- **Azul**: azul aciano apagado
- **Menta**: verde hierbabuena suave
- **Salvia**: verde salvia suave
- **Oro**: oro suave a la luz de una vela
- **Ámbar**: ámbar cálido y arenoso
- **Coral**: coral apagado
- **Rosa**: rosa empolvado
- **Violeta**: lavanda empolvada
- **Plata**: gris plateado neutro monocromo

Los tintes se derivan de un color semilla único (normalizado a una banda compartida de
luminosidad/saturación, con Plata siempre neutro) mediante `src/shared/tint.js`, de modo
que cada preset sigue siendo legible y ningún acento puede lavar la interfaz. La marca
CyberGems conserva su color fijo con independencia del tinte seleccionado. Las
configuraciones guardadas con los antiguos temas de 5 skins migran automáticamente a su
tinte heredero.

#### Opciones de pantalla
- Formato de hora: 12H / 24H
- Mostrar u ocultar segundos
- Modo Mini: opacidad del fondo y opacidad del contenido
- Saludo de bienvenida: nombre para mostrar opcional junto a la marca en el modo completo

### 🌍 Ayuda a traducir

¿Encontraste una redacción mejor o un error en una traducción? Abre un pull request contra el catálogo de un idioma en este repositorio. Cambia solo el valor traducido, usa un pull request por idioma y ejecuta la verificación de localización antes de enviarlo. Consulta la [guía de traducciones](https://cybergems.org/es/translations/) o la [ruta del catálogo y el comando](https://github.com/CyberGems/CyberClock/wiki/Languages-and-Localization-es).

---

## ⌨️ Atajos de teclado

| Atajo | Acción |
|---|---|
| `Alt+Shift+C` (predeterminado, global) | Muestra u oculta el reloj en su modo actual |
| `F1` | Abre Acerca de CyberClock |
| `Ctrl+,` | Abre o cierra Configuración |
| `Ctrl+/` | Abre la hoja de Atajos de teclado |
| `Alt+M` | Abre el menú Más de la barra de título |
| `Alt+C` | Cambia al Modo Mini |
| `Alt+F4` | Cierra la app, aunque la X esté configurada para minimizar, ocultar en la bandeja o pasar al Modo Mini |
| `Mayús+F10` o `Menú` (elemento enfocado) | Abre el menú contextual del elemento enfocado, incluidos los campos editables |
| `Intro` o `Espacio` (día del calendario) | Abre el día enfocado; las flechas se mueven entre días |
| `Intro` (editor de notas) | Guarda la nota del día abierta; `Mayús+Intro` inserta un salto de línea |
| `Espacio` (vista Relajación) | Reproduce o pausa el paisaje sonoro, salvo que el foco esté en un botón o campo |
| `Ctrl+Intro` (tarjeta de pista de Relax) | Reproduce o añade ese paisaje sonoro |
| `Ctrl+F` (Configuración) | Enfoca Buscar ajustes |
| `Intro` o `Flecha abajo` (búsqueda de ajustes) | Abre el primer resultado o recorre la lista |
| `Escape` | Limpia una búsqueda de ajustes que tenga texto; si no, cierra Configuración, los diálogos y los editores |

Cambia o desactiva el atajo global en **Configuración → General → Mostrar u ocultar el reloj**. Abre la hoja de Atajos de teclado con `Ctrl+/`, desde **Más → Ayuda → Atajos de teclado** o desde el menú Ayuda de la bandeja. El reloj mini no tiene atajos fijos propios: Mayús+F10 (o la tecla Menú) abre su menú contextual igual que el clic derecho, y todo lo demás está disponible desde ese menú y desde el menú de la bandeja. Referencia completa: [Atajos de teclado](https://github.com/CyberGems/CyberClock/wiki/Keyboard-Shortcuts-es).

### Estado de las traducciones

La interfaz está en inglés, español, alemán, francés, italiano y portugués de Brasil. Las notas de versión del aviso de actualización siguen solo en inglés y español, porque vienen del cuerpo del release de GitHub, no del catálogo de la app.

---

## ⭐ Dale una estrella a CyberClock

¿Te sirve **CyberClock**? Deja una ⭐ en GitHub para apoyar el desarrollo y ayudar a más personas a encontrarla.

<p align="center">
  <a href="https://github.com/CyberGems/CyberClock">
    <img src="https://cybergems.org/media/star/cyberclock-star-es.gif" alt="Dale una estrella a CyberClock en GitHub" width="680" />
  </a>
</p>

---

## ❤️ Donar

**CyberClock** es 100% gratis y de código abierto. Si te resulta útil, por favor considera [donar](https://cybergems.org/es/donate) o [dar una estrella al repo en GitHub](https://github.com/CyberGems/CyberClock) para apoyar el desarrollo continuo. [Lee la historia completa](https://cybergems.org/es/about/) del proyecto. ¡Gracias! 🙏

<p align="center">
  <a href="https://github.com/sponsors/CyberGems"><img src="https://img.shields.io/badge/Sponsor-GitHub-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="Patrocinar CyberGems en GitHub" /></a>
</p>

<p align="center">
  <a href="https://www.paypal.com/donate/?hosted_button_id=M4PY3UPJA5Y6Q"><img src="https://img.shields.io/badge/Donar-PayPal-0070BA?style=for-the-badge&logo=paypal" alt="Donar con PayPal" /></a>
</p>

<p align="center">
  <a href="https://ko-fi.com/cybergems"><img src="https://img.shields.io/badge/Apóyame_en_Ko--fi-FF5E5B?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Apóyame en Ko-fi" /></a>
</p>

<p align="center">
  <a href="https://buymeacoffee.com/cybergems"><img src="https://img.shields.io/badge/Invítame_a_un_café-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Invítame a un café" /></a>
</p>

<div align="center">

<details>
<summary><b>Donaciones cripto (BTC, ETH, USDT, LTC, DOGE): haz clic para ver las direcciones</b></summary>

| Activo | Dirección | QR |
|---|---|---|
| **<img src="src/assets/donate/btc.svg" width="18" height="18" alt="" />&nbsp;&nbsp;BTC** | <pre><code>bc1q5mxzz05nmvsheqzx7970euswta3fksxzcfzag4</code></pre> | <img src="src/assets/donate/qr-btc.png" width="90" height="90" alt="QR de BTC" /> |
| **<img src="src/assets/donate/eth.svg" width="18" height="18" alt="" />&nbsp;&nbsp;ETH** | <pre><code>0x79b703Ec0f77493679Fcd280aF3b983E20c580B8</code></pre> | <img src="src/assets/donate/qr-eth.png" width="90" height="90" alt="QR de ETH" /> |
| **<img src="src/assets/donate/usdt.svg" width="18" height="18" alt="" />&nbsp;&nbsp;USDT (ERC20 / BEP20)** | <pre><code>0x79b703Ec0f77493679Fcd280aF3b983E20c580B8</code></pre> | <img src="src/assets/donate/qr-eth.png" width="90" height="90" alt="QR de USDT" /> |
| **<img src="src/assets/donate/usdt.svg" width="18" height="18" alt="" />&nbsp;&nbsp;USDT (TRC20)** | <pre><code>TSVbSk1HSyZ1NprCnAYiw56ECwXgH887mD</code></pre> | <img src="src/assets/donate/qr-usdt-tron.png" width="90" height="90" alt="QR de USDT TRC20" /> |
| **<img src="src/assets/donate/ltc.svg" width="18" height="18" alt="" />&nbsp;&nbsp;LTC** | <pre><code>LWGnEHgcFCE2BRkzLnsdPDD8Y8ZeDK577X</code></pre> | <img src="src/assets/donate/qr-ltc.png" width="90" height="90" alt="QR de LTC" /> |
| **<img src="src/assets/donate/doge.svg" width="18" height="18" alt="" />&nbsp;&nbsp;DOGE** | <pre><code>DRJ8XKP6PiSZ2amMWDeBawkfD2Sy2WTBsy</code></pre> | <img src="src/assets/donate/qr-doge.png" width="90" height="90" alt="QR de DOGE" /> |

> ⚠️ Envía solo el activo seleccionado en la red indicada. Usar la red incorrecta provocará la pérdida permanente de fondos.

</details>

</div>

---

## 📄 Licencia

CyberClock se distribuye bajo los términos de la Licencia Pública General GNU v3.0 únicamente (GPL-3.0-only). Consulta [LICENSE](LICENSE) para el texto completo de la licencia.

Este proyecto usa asistentes de programación con IA. Consulta la [declaración de uso de IA](AI-DISCLOSURE.es.md).

Copyright (C) 2026 CyberGems

---

## ❓ Preguntas frecuentes

Para preguntas frecuentes, guías de solución de problemas e instrucciones detalladas de configuración, visita las [Preguntas frecuentes](https://github.com/CyberGems/CyberClock/wiki/FAQ-es) o la [documentación en línea](https://cybergems.org/es/docs/cyberclock/FAQ).

---

<div align="center" style="background:#0D0F17; border:1px solid rgba(0,255,255,0.12); border-radius:12px; padding:28px 20px; margin-top:32px;">

### ¡Gracias por usar CyberClock! 🎉

Creado por [**CyberGems**](https://cybergems.org/es/)

</div>
<p align="center">
  <a href="https://www.reddit.com/submit?url=https%3A%2F%2Fcybergems.org%2Fes%2Fapps%2Fcyberclock%2F&title=CyberClock%3A%20herramienta%20de%20escritorio%20gratuita%20y%20de%20c%C3%B3digo%20abierto%20para%20Windows"><img src="https://img.shields.io/badge/Compartir_en_Reddit-FF4500?style=for-the-badge&logo=reddit&logoColor=white" alt="Compartir en Reddit" /></a>
  &nbsp;<a href="https://twitter.com/intent/tweet?text=CyberClock%3A%20herramienta%20de%20escritorio%20gratuita%20y%20de%20c%C3%B3digo%20abierto%20para%20Windows&url=https%3A%2F%2Fcybergems.org%2Fes%2Fapps%2Fcyberclock%2F"><img src="https://img.shields.io/badge/Compartir_en_X-1DA1F2?style=for-the-badge&logo=x&logoColor=white" alt="Compartir en X" /></a>
  &nbsp;<a href="https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fcybergems.org%2Fes%2Fapps%2Fcyberclock%2F"><img src="https://img.shields.io/badge/Compartir_en_Facebook-1877F2?style=for-the-badge&logo=facebook&logoColor=white" alt="Compartir en Facebook" /></a>
  &nbsp;<a href="mailto:?subject=CyberClock%3A%20herramienta%20de%20escritorio%20gratuita%20y%20de%20c%C3%B3digo%20abierto%20para%20Windows&body=CyberClock%3A%20herramienta%20de%20escritorio%20gratuita%20y%20de%20c%C3%B3digo%20abierto%20para%20Windows%20https%3A%2F%2Fcybergems.org%2Fes%2Fapps%2Fcyberclock%2F"><img src="https://img.shields.io/badge/Compartir_por_Email-EA4335?style=for-the-badge&logo=gmail&logoColor=white" alt="Compartir por correo" /></a>
  &nbsp;<a href="https://t.me/share/url?url=https%3A%2F%2Fcybergems.org%2Fes%2Fapps%2Fcyberclock%2F&text=CyberClock%3A%20herramienta%20de%20escritorio%20gratuita%20y%20de%20c%C3%B3digo%20abierto%20para%20Windows"><img src="https://img.shields.io/badge/Compartir_en_Telegram-26A5E4?style=for-the-badge&logo=telegram&logoColor=white" alt="Compartir en Telegram" /></a>
  &nbsp;<a href="https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fcybergems.org%2Fes%2Fapps%2Fcyberclock%2F"><img src="https://img.shields.io/badge/Compartir_en_LinkedIn-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white" alt="Compartir en LinkedIn" /></a>
</p>

---

## 🔗 Ver también

Más aplicaciones gratuitas, de código abierto y con la privacidad primero de [**CyberGems**](https://github.com/CyberGems):

| App | Descripción |
|:---:|---|
| 📢&nbsp;[**CyberFeeds**](https://github.com/CyberGems/CyberFeeds#readme) | Lector RSS y Atom de alto rendimiento y local-first, creado para la velocidad, la privacidad y la lectura limpia. |
| 🚀&nbsp;[**CyberLauncher**](https://github.com/CyberGems/CyberLauncher#readme) | Lanzador de aplicaciones para Windows con esquinas calientes, programador, monitor de sistema y terminal integrada. |
| 💻&nbsp;[**CyberManager**](https://github.com/CyberGems/CyberManager#readme) | Gestor de tareas ligero y de alto rendimiento, virtualizado y nativo de NT, una potente alternativa al Administrador de Tareas. |
| 📝&nbsp;[**CyberNotes**](https://github.com/CyberGems/CyberNotes#readme) | App de notas centrada en la privacidad con texto enriquecido, carpetas, pestañas y almacenamiento local protegido con bcrypt. |
| ⚡&nbsp;[**CyberPaste**](https://github.com/CyberGems/CyberPaste#readme) | Gestor de portapapeles con la privacidad primero para texto, código, imágenes, HTML y archivos. |
| 📸&nbsp;[**CyberSnap**](https://github.com/CyberGems/CyberSnap#readme) | Suite de captura y anotación de pantalla con herramientas vectoriales, OCR de alta velocidad, grabación de pantalla y selector de color. |
| ⭐&nbsp;[**CyberTray**](https://github.com/CyberGems/CyberTray#readme) | Lanzador de bandeja de alto rendimiento con hotspots, monitoreo de sistema, gestor de procesos y una estantería con búsqueda de apps, archivos y enlaces. |
| 💫&nbsp;[**CyberViewer**](https://github.com/CyberGems/CyberViewer#readme) | Visor y editor de imágenes completo diseñado para usuarios casuales y avanzados. |
| 🛡️&nbsp;[**CyberWall**](https://github.com/CyberGems/CyberWall#readme) | Cortafuegos de Windows fácil de usar con reglas por aplicación en tiempo real gracias al motor kernel WFP. |

➡️ **[Todas las aplicaciones en cybergems.org](https://cybergems.org/es/)**
