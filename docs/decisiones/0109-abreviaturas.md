# 0109. Abreviaturas: la lista, sus comprobaciones y la leyenda de cada tabla y figura (R11)

- **Fecha:** 29/11/2026
- **Estado:** hecha (29/11), propuesta pendiente de revisar por el usuario.
- **Pregunta del plan:** PLAN 5.8, «Abreviaturas» [V1], y 5.4, «Leyenda de abreviaturas automática» [V1]; revisión de la v0.4, R11 (aceptada). Es lo último del «panel de comprobaciones completo» de la fase 3, después de la coherencia de las cifras (ficha [0108](0108-coherencia-de-cifras.md)).

## Qué faltaba
Las revistas piden que cada abreviatura se defina la primera vez que se usa, en el resumen y en el texto por separado, y que cada tabla y figura se entienda sola, con sus abreviaturas en una leyenda al pie. Hacerlo a mano en un artículo con muchas tablas es largo y se descuadra con cada cambio. Las notas ya eran objetos desde la fase 0 (R11); faltaba todo lo demás.

## Qué se decide
1. **Las abreviaturas se encuentran en el propio texto**, sin una lista que haya que mantener aparte:
   - **«forma larga (SIGLA)»**: «proteína C reactiva (PCR)». La forma larga se busca letra a letra, de derecha a izquierda, con la primera al principio de una palabra. Es la regla de Schwartz y Hearst, escrita de nuevo;
   - **«SIGLA (forma larga)»**: «DAS28 (Disease Activity Score 28)», solo si las letras encajan;
   - **siglas inglesas de términos en español**, como «fármacos antirreumáticos modificadores de la enfermedad (DMARD)»: se toman las últimas palabras de la frase, sin cifras, cuando al menos la mitad de las letras de la sigla empiezan alguna de ellas. Quedan marcadas como «desarrollo deducido: compruébalo». No se toma por definición un paréntesis que no lo es: «enzimas musculares (CPK)», «segundo investigador (AG)»;
   - **la leyenda de una tabla o figura**: una nota general que empieza con «PCR: proteína C reactiva; VSG: …» (también con «Abreviaturas:» delante, o con «,» o «=»). Se lee solo hasta donde acaba: en los Word importados, la leyenda y las notas «a.», «b.» suelen ir en el mismo párrafo.
2. **Qué es una abreviatura**:
   - una palabra mayormente en mayúsculas, con dos o más: «PCR», «DAS28», «IgG», «TNFα», «COVID-19», «CI», «DM»;
   - no lo son los números romanos habituales (II, IV, X), las palabras en mayúsculas de las tablas de GRADE («CRÍTICO», «IMPORTANTE», «ALTA») ni las que tienen tilde o ocho letras o más;
   - un plural con «s» es la misma abreviatura («DMARDs», «AINEs»);
   - «anti-TNF» y «Anti-CD20» cuentan como «TNF» y «CD20»; «DAS28-VSG» va entera, o por partes si «DAS28» y «VSG» se definen por separado;
   - ADN, ARN, VIH, UI y algunas más no necesitan definición, salvo que el artículo las defina como otra cosa.
3. **Cuatro comprobaciones**, todas «Conviene revisar», en cada ámbito por separado: el texto (sin bibliografía ni secciones finales, como declaraciones, contribuciones y agradecimientos) y cada resumen. No se comprueban los títulos ni las líneas en mayúsculas («ANEXOS», «ÍNDICE»):
   - **usada sin definirla** (`abbr-undefined`), con «Ir» a su primer uso;
   - **usada antes de definirla** (`abbr-before`);
   - **definida más de una vez** (`abbr-repeated`), con «Ir» a la segunda definición;
   - **definida y no vuelta a usar** (`abbr-unused`). Una definida en el texto y usada solo en una tabla sí se usa.
   Las dos primeras y la última se pueden marcar todas a la vez, como los «no se cita» (ficha 0085).
4. **La leyenda de cada tabla y figura** (`abbr-legend`): cada una tiene que explicar las abreviaturas que usa en su título, celdas y notas.
   - El aviso dice lo que falta o lo que sobra, y enseña la leyenda que quedaría, en orden alfabético.
   - El desarrollo de cada abreviatura sale de una leyenda que ya lo tenga, del texto o del resumen.
   - Lo que no se define en ningún sitio queda como «XX», un pendiente que el panel ya avisa (ficha 0041), para que el autor lo escriba.
   - **«Añadir la leyenda»** escribe una nota general nueva al final de la tabla o figura; **«Actualizar la leyenda»** reescribe la que tiene, conservando sus desarrollos y lo que la seguía en la misma nota. Las dos son un solo paso que se deshace.
5. **La lista de abreviaturas del artículo**, plegable en «Avisos» bajo «Palabras por sección»: cada una con su desarrollo (o «sin definir»), si es deducido, cuántas veces se usa e «Ir» a su definición o a su primer uso.
6. **En el núcleo**, `abbreviations.ts` (`looksLikeAbbreviation`, `singular`, `abbreviationsIn`, `longFormFor`, `findDefinitions`, `legendOf`, `legendLine` y `abbreviationReport`), llamado desde `checkArticle`, que da también `abbreviations` en su informe. En la ventana, `setLegendNote` en `parts.ts`.

## Cómo se comprobó
- **Pruebas nuevas** en `packages/core/test/abbreviations.test.ts` (9): qué es una abreviatura; encontrarlas enteras, por partes, en singular, y las que no hace falta definir; la forma larga letra a letra; definiciones de las tres formas y paréntesis que no lo son; leyendas, también pegadas a otra nota; las cuatro comprobaciones en el texto, con las secciones finales fuera; el resumen por separado; la leyenda de una tabla (sin leyenda, con una que sobra y lo que la seguía, y completa); y la demostración (la tabla tiene su leyenda, la figura no; una abreviatura nueva sin definir en Métodos).
- **Con los tres Word del usuario**, convertidos en la carpeta temporal y borrados después:
  - las dos revisiones narrativas dan 8 y 18 avisos, de abreviaturas que de verdad se usan sin definir (SER, EULAR, DAS28, OR…), definidas dos veces o no usadas;
  - el informe de 137 tablas reconoce la leyenda de 33 tablas (de 38 con notas) y avisa de 132 tablas o figuras con abreviaturas sin explicar, de 54 sin definir en el texto, 8 usadas antes de definirlas, 12 definidas más de una vez y 24 definidas y no usadas (una lista de fármacos al principio).
  - Antes de los ajustes salían «CRÍTICO», «IMPORTANTE», «ANEXOS» o «Anti-TNF» como abreviaturas, «CI», «DM» y «MD» se tomaban por números romanos y algunos desarrollos deducidos estaban mal recortados.
- **Prueba del editor** nueva en Chromium: el aviso de la figura de la demostración enseña su leyenda, «Añadir la leyenda» la escribe en sus notas y el aviso desaparece; la lista de abreviaturas.
- **En la vista del navegador**: lo mismo, con la nota a la vista bajo la figura y sin errores en la consola.
- Pasan las 289 pruebas de npm y las 16 del editor en Chromium. Dos pruebas antiguas de las comprobaciones contaban todos los avisos del ejemplo; ahora dejan fuera los de abreviaturas, que tienen sus propias pruebas.

## Por qué
- Encontrar las definiciones en el texto evita mantener una lista aparte: el autor escribe como siempre y la lista sale sola.
- Comprobar cada ámbito por separado es lo que piden las revistas: el resumen y cada tabla se leen solos.
- La leyenda como nota normal se ve y se edita en su sitio, va igual al Word y al PDF, y vuelve en la copia de los coautores. El aviso la mantiene al día sin que nadie la reescriba a mano.

## Qué se descartó
- **Una lista de abreviaturas guardada en el proyecto** (`resources/`, PLAN 5.1): por ahora no hace falta, porque las leyendas hacen de registro para las tablas. Llegará con el diccionario de abreviaturas de una especialidad (paquete para LLM, PLAN 5.12).
- **Una leyenda generada al exportar, sin escribirla en la nota**: no se vería ni se podría corregir en el editor.
- **Definir una abreviatura en su primer uso con un botón**: escribe en el texto del autor; queda «Ir».
- **Avisar de las abreviaturas en los títulos**: las revistas no lo piden.

## Consecuencias
- El panel de comprobaciones de la fase 3 está completo, salvo el formato numérico y las tablas y figuras citadas fuera de orden.
- Un desarrollo deducido mal recortado puede entrar en una leyenda: el aviso enseña la leyenda antes de escribirla, y se deshace con Ctrl+Z.
- Los avisos de abreviaturas no impiden el envío ni cuentan para «Listo para enviar».
- Sin probar en la ventana de Tauri ni en WebKit.
