# 0107. El módulo de adaptación a revista (tercer paso de la fase 3)

- **Fecha:** 29/11/2026
- **Estado:** hecha (29/11), propuesta pendiente de revisar por el usuario.
- **Pregunta del plan:** PLAN 5.9, «Módulo de adaptación a revista» [V1]; P21 (sin IA: solo formato y requisitos). Sigue a la vista «Revista» (ficha [0105](0105-vista-revista-y-perfiles-del-equipo.md)) y al paquete para LLM (ficha [0106](0106-paquete-llm-perfil-de-revista.md)).

## Qué faltaba
Al elegir o cambiar la revista de un artículo, el texto no cambiaba y los avisos seguían al perfil nuevo, pero nada decía de una vez qué suponía ese cambio: qué hace SciDesk solo al exportar y qué tiene que hacer el autor. Tampoco se podía ver antes de cambiar, y no había forma de añadir el título o el resumen en otro idioma a un artículo ya creado, aunque la revista los pida.

## Qué se decide
1. **Un informe en la vista «Revista»**, encima del formulario del perfil, plegable, para el artículo que está en pantalla y el perfil del formulario (guardado o no, sea ya su revista o no).
   - **Antes de usar la revista** es una vista previa: «Si usas esta revista en «…»», abierto al principio. No cambia nada.
   - **Si ya es su revista**: «Adaptación de «…» a esta revista».
   - Arriba, la cuenta: «N cosas las hace SciDesk al exportar · M tareas para ti» (sin contar las de información).
   - Si el artículo tiene otra revista, las tareas que esa no pedía llevan la marca «nuevo».
   - Cambia al momento con lo que se escribe en el formulario (un límite más estricto es una tarea en cuanto se escribe) y con el texto del artículo.
2. **«Lo hace SciDesk al exportar, sin tocar tu texto»**: solo lo que de verdad hacen el Word y el PDF para la revista:
   - el estilo de cita (ya es el de la revista, o pasa a serlo al usarla, con el de antes);
   - fuente, tamaño, interlineado, márgenes laterales, páginas y números de línea;
   - tablas al final, pies de figura en lista aparte con cada figura en su archivo («figura-1»), imágenes sin metadatos;
   - manuscrito cegado y portada aparte con la revisión doble ciego;
   - numeración de las secciones y líneas de las tablas cuando las pone la revista;
   - las fuentes y tamaños propios, que no van a la revista.
3. **«Lo que tienes que hacer tú»**, en tres niveles como los avisos, cada tarea con su sitio («Ir») o con lo que la resuelve:
   - los avisos que dependen de la revista, con su mismo texto e id: límites de palabras, referencias, tablas, figuras, autores, palabras clave y título; declaraciones y secciones que pide la revista (con «Añadir «…»»); lo que delata a los autores en la revisión doble ciego (con «Ver en «Avisos»», donde se sustituye o se lleva a la portada). Los marcados como correctos o que no aplican no salen, y se cuentan;
   - el tipo de artículo que el perfil no tiene (no hay límites que comprobar) y el idioma que la revista no publica;
   - **el título, el resumen o las palabras clave en otro idioma** que pide la revista, con «Añadir el título en inglés» y «Añadir el resumen en inglés» (el resumen, con los apartados de la revista o, si el perfil no los da en ese idioma, con los de SciDesk, y una palabra clave vacía); el idioma se guarda en `translations` de `article.json`;
   - los apartados del resumen estructurado: si el perfil los nombra en ese idioma, tienen que coincidir (sin mayúsculas, tildes ni dos puntos finales); si no, cuántos son; o un resumen con apartados cuando la revista lo pide sin ellos, y al revés;
   - la apertura fija de una carta («Señor editor»);
   - un estilo de cita que eligió el usuario y no es el de la revista, con «Usar el de la revista» (al cambiar de revista se queda, ficha 0105), o el de una revista que SciDesk no tiene;
   - el inglés británico o estadounidense que pide la revista, con «Homogeneizar el inglés…» (ficha 0063);
   - las figuras en un formato que la revista no acepta (SVG frente a TIFF, JPEG, EPS, PDF…);
   - información: declaraciones que van en el formulario de envío o en un archivo aparte, documentos opcionales (puntos destacados con sus límites, resumen gráfico) y una guía leída hace más de un año.
4. **En el núcleo**, `adaptation.ts`: `adaptationReport(project, folder, profile, live)` compara con el perfil como si fuera la revista del artículo, sin escribir nada (una copia del proyecto en memoria), reutiliza `checkArticle` y marca lo nuevo frente a la revista actual; `addArticleTranslation`. En `new-article.ts`, `translationBlocks` (el título y el resumen de un idioma más, como los tendría un artículo nuevo). En `journal-profiles.ts`, `styleFollowsJournal`, la regla de si el estilo sigue a la revista, compartida con `setArticleJournal`.
5. **En la línea de órdenes**, `scidesk adapt <dir> [id | perfil.json]` (sin id, la revista del artículo; con `--store`, otra carpeta de datos).

## Cómo se comprobó
- **Pruebas nuevas** en `packages/core/test/adaptation.test.ts` (4): la vista previa de Reumatología Clínica para la demostración sin revista (lo aplicado, las tareas con su sitio, y que no se escribe nada); lo nuevo frente a la revista actual (The Lancet, solo con su estilo: el tipo que falta, el estilo que sigue a la revista y lo que deja de pedirse); un límite cambiado en el formulario; el estilo elegido por el usuario como tarea y la carta sin su apertura; el título y el resumen en inglés, el idioma guardado una vez y las tareas que desaparecen al escribirlos (y la de palabras clave que queda).
- **Prueba del editor** nueva en Chromium: vista previa, «Usar en este artículo», «Añadir el resumen en inglés» (con «Background and objective» en el texto) y la tarea que desaparece.
- **En la vista del navegador**: la vista previa y el informe tras usar la revista, «Añadir el título en inglés» y escribirlo, «Ir» a la figura, The Lancet frente a Reumatología Clínica con la marca «nuevo»; sin errores en la consola.
- `scidesk adapt` con un proyecto de demostración.
- Pasan las 271 pruebas de npm y las 15 del editor en Chromium.

## Por qué
- El plan pedía, al elegir o cambiar de revista, un informe en dos partes: lo que se aplica solo y lo que tiene que hacer el autor. Verlo antes de cambiar evita sorpresas en un artículo rechazado que se reenvía.
- El informe dice solo lo que las exportaciones hacen de verdad: el usuario confía en esa lista para no revisarlo a mano.
- Reutilizar los avisos (mismo texto, mismo id, lo ignorado ignorado) evita dos listas que digan cosas distintas.
- Añadir el título y el resumen en otro idioma no escribe texto del autor: pone la estructura que pide la revista, como «Añadir «Financiación»».

## Qué se descartó
- **Cambiar los apartados del resumen o recortar el texto por el autor**: toca su texto (P21); quedan como tareas.
- **Decir que se aplica lo que no se aplica**: el orden y los nombres de los apartados, el idioma de las referencias del perfil, y justificar o no el texto en el Word, no los cambia todavía la exportación, así que no salen en la lista.
- **Un diálogo al pulsar «Usar en este artículo»**: el informe ya está a la vista antes de pulsarlo.
- **Llevar las tareas nuevas (idiomas, apartados del resumen, formatos de figura) al panel de avisos**: por ahora solo en la vista «Revista»; los avisos siguen siendo los de la ficha 0041.

## Consecuencias
- Siguen en el plan los perfiles base por editorial (`extends`), el paquete de envío con la versión cegada y la hoja de envío.
- Las tareas de idioma, apartados del resumen y formato de las figuras no cuentan para «Listo para enviar» (ficha 0054) ni salen en «Avisos».
- «Añadir el resumen en inglés» necesita que el artículo tenga resumen (una carta no lo tiene).
- Sin probar en la ventana de Tauri ni en WebKit.
