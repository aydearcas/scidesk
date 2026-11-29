# 0108. Coherencia de las cifras (R8)

- **Fecha:** 29/11/2026
- **Estado:** hecha (29/11), propuesta pendiente de revisar por el usuario.
- **Pregunta del plan:** PLAN 5.8, «Coherencia de cifras» [V1]; revisión de la v0.4, R8 (aceptada). Es parte del «panel de comprobaciones completo» de la fase 3, después del módulo de adaptación a revista (ficha [0107](0107-adaptacion-a-revista.md)).

## Qué faltaba
Las comprobaciones miraban límites, secciones, pendientes, lo que no se cita y el cegado, pero no las cifras. Los errores con números (un porcentaje que no cuadra con su n/N, un intervalo de confianza que no contiene su estimación, un resumen que dice otra cosa que los resultados) son frecuentes, los revisores los encuentran y a veces acaban en una fe de erratas. El plan pedía hacerlo con reglas, sin IA.

## Qué se decide
1. **Seis reglas** en el núcleo (`numbers.ts`), todas en el nivel «Conviene revisar», cada aviso con su sitio («Ir») y un identificador estable para marcarlo como correcto:
   - **porcentajes que no cuadran con su n/N** (`percent-mismatch`): en el texto, «45/120 (38,5 %)», «45 de 120 (38 %)» o «45 of 120 (37.5%)», con el porcentaje calculado y el escrito. Se admite el redondeo y el truncado a los decimales escritos;
   - **en las tablas**, las celdas «n (%)»: en una fila cuya etiqueta lleva «%» (o con el % en la celda, o en una columna cuyo encabezado lo lleva), frente al total de su columna cuando el encabezado dice «n = 120». Así no se confunden con «media (DE)»;
   - **intervalos de confianza** con los límites al revés (`ci-reversed`) o que dejan fuera su estimación (`ci-outside`): «HR 0,65 (IC 95 %: 0,48-0,88)», «OR 1.8 (95% CI 1.2 to 2.6)», y también como los escribe GRADE, con unidades y «menos/más» en cada límite («MD 2,1 puntos menos; IC95% 2,65 menos a 1,55 menos»). Una diferencia escrita sin dirección («una diferencia de 2804,7 UI/L») frente a límites con «menos/más» se da por buena si encaja con cualquiera de los dos signos;
   - **valores de p imposibles** (`p-value`): «p = 0,000» (se propone «p < 0,001»), p mayor que 1 o negativo; «pH = 7,4» no es un valor de p;
   - **cifras del resumen que no aparecen** en el texto, las tablas ni las figuras (`abstract-number`), solo si el texto tiene ya al menos 50 palabras. Los enteros de 0 a 10 no se comparan, porque en el texto suelen ir en letra («tres meses»), ni el «95» de «IC 95 %»;
   - **el resumen en dos idiomas con cifras distintas** (`abstract-translation`), comparando valores y no la forma de escribirlos («5,1» = «5.1»);
   - **tamaños de muestra que no coinciden** (`sample-size`) entre el resumen, los métodos y el encabezado de la primera tabla («n = 120», «120 pacientes», «120 patients»). Solo avisa si dos sitios no tienen ningún valor en común; los grupos de la tabla se suman («n = 60» y «n = 60» dan 120).
2. **Los números se leen en el idioma de su bloque**: coma decimal en español y punto en inglés; «1.234» es mil doscientos treinta y cuatro en español, «0.048» no lo es, y un «5.1» escrito en español se lee como decimal. No se leen los números dentro de palabras («DAS28», «IL-6»).
3. **Lo que se cita en el aviso** es el fragmento del texto, cortado por palabras con «…».
4. **En el panel de avisos**, «Ir» lleva también al resumen (antes, sus avisos no tenían «Ir»), y las cifras del resumen se pueden marcar todas a la vez como los «no se cita» (ficha 0085).
5. Siempre, con o sin revista: no depende del perfil.

## Cómo se comprobó
- **Pruebas nuevas** en `packages/core/test/numbers.test.ts` (9): leer números en los dos idiomas; encontrarlos sin los de dentro de palabras ni el «95» del intervalo; porcentajes bien y mal; intervalos en español, en inglés y como GRADE; valores de p; celdas «n (%)» de una tabla con dos grupos; cifras del resumen que faltan en el texto y entre idiomas; tamaño de muestra, también sumando los grupos; y la demostración con una frase errónea en Métodos (dos avisos en su párrafo; la tabla de la demostración, bien).
- **Con los tres Word del usuario**, convertidos con «Nuevo desde Word» en la carpeta temporal (nada entra en el repositorio): ningún aviso en las dos revisiones narrativas; 4 en el informe de 137 tablas, que lee 399 porcentajes con su n/N y 35 intervalos de confianza. Los cuatro parecen errores de verdad del documento: dos porcentajes que no cuadran y dos estimaciones fuera de su intervalo con «menos» y «más» quizá cambiados. Antes de admitir unidades y «menos/más», leía solo 23 intervalos y daba un falso aviso, que se arregló.
- **En la vista del navegador**: en la demostración, «12» y «2,6» del resumen no están en el texto (es verdad), y una frase en Métodos con un porcentaje, un intervalo y un valor de p erróneos da sus tres avisos, con «Ir»; sin errores en la consola.
- Pasan las 280 pruebas de npm y las 15 del editor en Chromium. Una prueba del editor pulsaba el primer «Ir» de los avisos; ahora pulsa el del pendiente que busca.

## Por qué
- Es la comprobación que el plan juzgó de utilidad «muy alta»: errores frecuentes y caros (fes de erratas) que se encuentran con reglas.
- Todo en «Conviene revisar» y con «Es correcto»: una regla puede equivocarse, y lo que el autor confirma no vuelve.
- Leer los números en el idioma de cada bloque evita confundir separadores decimales y de miles en un artículo con resumen en dos idiomas.

## Qué se descartó
- **Intervalos sin etiqueta** («1,8 (1,2-2,6)»): sin «IC» o «CI» no se sabe si es un intervalo, un rango o un rango intercuartílico.
- **Intervalos lejos de su estimación** («aumentó 1,9 puntos respecto al inicio (IC95% 1,42 a 2,38)»): no hay forma segura de saber a qué número se refieren.
- **Comparar todas las cifras pequeñas del resumen**: las de 0 a 10 suelen ir en letra en el texto.
- **El formato numérico** (separador decimal coherente, «p<.05» frente a «p < 0,05», espacio entre número y unidad): es otro punto de PLAN 5.8; queda para después.

## Consecuencias
- Siguen del panel de comprobaciones completo las abreviaturas (lista, uso antes de definirlas, leyenda de cada tabla y figura, R11) y el formato numérico.
- Los avisos de cifras no impiden el envío ni cuentan para «Listo para enviar»: son «Conviene revisar».
- Sin probar en la ventana de Tauri ni en WebKit.
