# 0110. Formato numérico y orden de las tablas y figuras

- **Fecha:** 30/11/2026
- **Estado:** hecha (30/11), propuesta pendiente de revisar por el usuario.
- **Pregunta del plan:** PLAN 5.8, «Formato numérico» [V1] y «Tablas, figuras y referencias sin citar. Fuera de orden» [V1]. Con ellas, el panel de comprobaciones de la fase 3 queda completo, después de la coherencia de las cifras (ficha [0108](0108-coherencia-de-cifras.md)) y las abreviaturas (ficha [0109](0109-abreviaturas.md)).

## Qué faltaba
El plan pedía que el panel avisara del separador decimal incoherente, de «p < 0,05» frente a «p<.05», del espacio entre el número y la unidad y de intervalos de confianza escritos de formas distintas. También pedía avisar de las tablas y figuras fuera de orden. Son cosas que revisores y correctores de estilo devuelven, y que en un artículo con muchas tablas copiadas de otros sitios se mezclan sin que nadie lo vea.

## Qué se decide
1. **Ninguna revista lo dice en su perfil, así que se comprueba la coherencia dentro de cada idioma**, con la forma más usada en el artículo, y no una norma fija. Son cuatro avisos, todos «Conviene revisar», uno por cada parte del artículo que se aparta (el texto, cada resumen, cada tabla y cada figura). Cada aviso da la cuenta, hasta tres ejemplos y una muestra de cómo está escrito el resto:
   - **separador decimal** (`decimal-separator`): en inglés, siempre el punto; en español, el que más se usa, y la coma si hay empate. No se toman por decimales los miles («1.500» en español, «1,500» en inglés), las fechas, los DOI, las versiones de un programa («Review Manager 5.4», «RoB 2.0», «SPSS 25.0»), lo que sigue a «apartado», «versión» o «tabla» ni el número de sección escrito a mano al principio de un párrafo («3.1. Magnitud del problema»);
   - **valores de p** (`p-format`): «p» o «P», espacios alrededor del signo y cero delante («0,05» frente a «,05»). Se distinguen de «pH» y de «p. 23»;
   - **unidades** (`unit-space`): un número pegado a su unidad del SI («125mg», «24h», «1,0mg/kg») siempre se avisa, porque la norma lo pide; el espacio antes de «%» y de «°C» se compara con el resto, porque en español la RAE lo pide y en inglés las revistas lo quitan. No se toman «10h30», «DAS28» ni «1990s»;
   - **intervalos de confianza** (`ci-format`): la etiqueta («IC 95 %» frente a «IC del 95 %»; los espacios ya los mira el aviso del %) y lo que separa los límites (guion, raya corta, «a»/«to», punto y coma o coma). Un guion entre límites negativos («−2,0-−0,4») se avisa siempre, porque se lee como un signo menos.
2. **«Corregir»** escribe esos números como el resto: cambia el separador, pone o quita el espacio duro, la mayúscula o el cero, o cambia lo que separa los límites. Lo hace en un paso que se deshace, y con el control de cambios activo queda como cambio marcado. Toca solo los caracteres que cambian, así que las marcas se conservan. **«Corregir todas»** va al principio del grupo cuando hay varias partes. La etiqueta del intervalo no se corrige sola, y tampoco se pone un guion entre límites negativos.
3. **El orden de tablas y figuras.** Sus números ya siguen el orden de su primera referencia cruzada (PLAN 5.4), así que lo que puede estar fuera de orden es dónde están colocadas:
   - **colocada en otro orden que su número** (`part-order`): las que quedan fuera de la serie más larga en orden, para no avisar de todas cuando una sola está mal; el aviso dice antes o después de cuál está;
   - **colocada antes de su primera cita** (`part-before-citation`): solo si la revista las quiere en el texto (las tablas no van al final y las figuras no van aparte);
   - **«Llevar tras su primera cita»** la mueve detrás del párrafo que la cita primero, después de las tablas y figuras que ya estén allí, salvo una de su clase con número mayor. Es un paso que se deshace, con el mismo id y el mismo archivo.
4. **Números de tabla o figura escritos a mano** (`xref-by-hand`): «tabla 3», «tablas 2 y 4», «Figs. 1A–2» en el texto, los títulos, las celdas y las notas, salvo la bibliografía y un pie escrito como texto («Figura 1. Diagrama…»). No cambian si cambia el orden, y la tabla cuenta como no citada. El aviso dice qué tabla tiene hoy ese número y su título, para comprobar que es la que se quería, o que el artículo no tiene ninguna con ese número. **«Convertir en referencia cruzada»** pone en su lugar una referencia cruzada a esa tabla, solo en las cifras, de una en una o todas a la vez.
5. **Unidades en el diccionario de especialidad**: `packages/spell/specialty/common/unidades.txt` (mg, mL, mmHg, kDa, mSv…), porque una unidad separada de su número la subrayaba el corrector.
6. **En el núcleo**, `number-format.ts` (`decimalForm`, `formatTokens`, `formatFixes`, `numberFormatWarnings`) y `part-order.ts` (`handMentions`, `orderWarnings`), llamados desde `checkArticle`. En la ventana, `format-fix.ts` (`fixNumberFormat`, `handToXref`, `movePartAfter`), que lee cada bloque con las mismas reglas que el núcleo.

## Cómo se comprobó
- **Pruebas nuevas** en `packages/core/test/number-format.test.ts` (13):
  - decimales frente a miles en cada idioma, y lo que no es una cantidad;
  - las formas de los valores de p, de las unidades y de los intervalos, y sus correcciones;
  - la coherencia de un artículo por partes (una tabla con punto en un texto con coma, la coma en un resumen en inglés, las secciones finales fuera);
  - la demostración: sin avisos hasta que se escribe «15mg»;
  - las menciones escritas a mano, el orden de colocación, «antes de su primera cita» con su sitio de destino, y las tablas al final, que no avisan.
- **Con los tres Word del usuario**, convertidos en la carpeta temporal y borrados después:
  - las dos revisiones narrativas dan 0 y 1 aviso: «OR = 5.7; IC95%: 3.8–7.9» en un texto con coma decimal;
  - el informe de 137 tablas da 54 partes con punto decimal (tablas de GRADE en formato inglés dentro de un informe en español), 31 con valores de p escritos de otra forma, 8 con cifras pegadas a su unidad («125mg», «>80mg/día») y 3 números de tabla escritos a mano;
  - antes de los ajustes salían como decimales los números de sección escritos a mano y las versiones de los programas, y como mención a mano el pie de una figura escrito como texto.
- **Prueba del editor** nueva en Chromium: «15mg» se corrige a «15 mg» con espacio duro, y «tabla 1» escrita a mano pasa a referencia cruzada.
- **En la vista del navegador**: lo mismo, más un valor de p sin espacios corregido y una tabla nueva colocada antes de su cita y llevada detrás con el botón, sin errores en la consola.
- Pasan las 302 pruebas de npm y las 17 del editor en Chromium.

## Por qué
- La coherencia con el propio artículo no necesita saber la norma de cada revista y no da avisos falsos cuando el autor ha elegido otra forma: avisa de lo que se mezcla.
- Agrupar por tabla o parte del texto mantiene la lista corta: un informe con 135 tablas da una línea por tabla, no una por cifra, y «Corregir todas» lo arregla de una vez.
- Con los números que siguen a las citas, el orden solo puede fallar en la colocación. Mover la tabla es lo que haría el autor a mano.

## Qué se descartó
- **Pedir el formato al perfil de la revista** (separador, cero delante de p, espacio del %): ninguna guía lo dice de forma que se pueda leer, y la coherencia ya cubre lo que piden los revisores. Se puede añadir al perfil si alguna revista lo exige.
- **Avisar de cada cifra por separado**: en el informe de 137 tablas serían cientos de avisos.
- **Corregir la etiqueta del intervalo**: hay demasiadas formas para reescribirla sin riesgo; queda «Ir».
- **Números de referencias bibliográficas fuera de orden**: citeproc-js ya los numera por orden de aparición, también las que solo se citan en una tabla.

## Consecuencias
- El panel de comprobaciones de la fase 3 está completo, salvo las cifras de un intervalo lejos de su estimación (ficha 0108).
- Los avisos nuevos no impiden el envío ni cuentan para «Listo para enviar».
- `scidesk check` los lista con los demás.
- Sin probar en la ventana de Tauri ni en WebKit.
