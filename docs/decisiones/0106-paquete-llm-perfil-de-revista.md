# 0106. Paquete para LLM del perfil de revista y revisión de su respuesta

- **Fecha:** 28/11/2026
- **Estado:** hecha (28/11), propuesta pendiente de revisar por el usuario. El usuario pidió seguir con el desarrollo; es el paso siguiente del plan después de la vista «Revista» (ficha [0105](0105-vista-revista-y-perfiles-del-equipo.md)).
- **Pregunta del plan:** PLAN 5.9, punto 3 («si no está, el programa ofrece un paquete para LLM») y «Cómo lo hace el usuario»; PLAN 5.12 (paquetes para LLM); ficha [0018](0018-paquetes-llm.md) (niveles de confidencialidad).

## Qué se decide
1. **El primer paquete para LLM es el del perfil de revista**, de nivel 0: no sale nada del proyecto, solo lo de la revista. En la vista «Revista», «Paquete para un LLM…» enseña antes de crearlo la lista exacta de lo que contiene (ficha 0018), con el idioma de las instrucciones (español o inglés). «Crear el paquete» escribe `articles/<artículo>/exports/paquete-llm-perfil-<id>.zip`, junto a las demás exportaciones. Al crearlo, un aviso en la vista dice dónde quedó y, a petición del usuario, ofrece «Ver carpeta de destino», que abre el explorador de archivos con el ZIP seleccionado (comando `reveal_file`, solo archivos que existen dentro del proyecto abierto). Si el proyecto no está en el disco (la demostración en la ventana de escritorio vive en memoria), el aviso ofrece «Guardar el paquete…»: el diálogo de guardar del sistema, que empieza en Documentos y solo propone el nombre del archivo (`save_file_as`); después, «Ver carpeta de destino» de lo guardado (`reveal_saved`, que solo enseña lo guardado así en la misma sesión). En la vista del navegador se ofrece como descarga.
2. **Qué lleva el ZIP:**
   - `manifest.json`: qué es, su nivel, la fecha, el idioma, cada archivo con su descripción y qué archivo hay que devolver;
   - `INSTRUCCIONES.md` (o `INSTRUCTIONS.md`), con las reglas: cada dato con su cita literal y breve de la guía; lo que la guía no dice se omite, sin valores habituales ni de otras revistas; los tipos de artículo con el valor más cercano de la lista; el estilo, solo de los que tiene SciDesk (si no, se conserva el actual y se dice en `notes`); y la forma de la respuesta;
   - `context/profile.json` (el perfil tal como está), `context/guide.txt` (si se pegó el texto de la guía; si no, el LLM tiene que abrir el enlace o decir que no pudo) y `context/vocabulary.md` (los valores de los campos con lista cerrada y los estilos de SciDesk);
   - `schema/response.schema.json`, el esquema publicado de la respuesta.
3. **Formatos nuevos** en `@scidesk/formats` (`llm-package.ts`, esquemas publicados): `llm-package` (el manifiesto) y `llm-response-journal-profile` (la respuesta: `format`, `kind`, `package`, `profile` y `notes`).
4. **«Importar la respuesta…»** acepta lo que suele salir de un LLM: el `response.json`, un ZIP que lo lleve, o la respuesta de chat guardada tal cual con el JSON en un bloque de código; también el perfil solo. La respuesta es un dato no confiable: no se ejecuta nada, y se limpia contra el esquema (`readJournalResponse`, `cleanProfile`):
   - se quitan los campos que no existen y cada dato que no vale (si sin él su grupo no vale, se va el grupo: la revisión, el resumen o el envío);
   - se conservan siempre el id, la versión y las fuentes del formulario (de la respuesta solo se toman la fecha de lectura y las fuentes nuevas válidas);
   - si la respuesta estropea el nombre, el estilo o los idiomas, se quedan los del formulario; un estilo que SciDesk no tiene también;
   - un dato sin fuente toma la de la guía;
   - se avisa si la respuesta es de otro paquete.
5. **La respuesta entra en el formulario, no en el disco.** Cada dato nuevo o cambiado queda **por revisar**, en amarillo, con su cita debajo (o «Sin cita»), lo que decía antes («Antes: …» o «Dato nuevo») y un botón «Revisado». Un aviso arriba cuenta los que faltan, con «Ir al siguiente» y «Dar todos por revisados». Otro aviso trae las notas del LLM y la lista de lo que no se ha usado y por qué. Nada se guarda hasta «Guardar en el programa». Las listas se comparan por lo que son (el tipo de artículo, la clase de declaración), no por su sitio.
6. **Lo que queda por revisar se conserva** en la carpeta local de datos (`journals/<id>.review.json`, con el id del último paquete), así que sigue marcado al volver a abrir el perfil; nunca va al proyecto.
7. **En la línea de órdenes**, `scidesk journal-package <id>` crea el paquete de un perfil del equipo o incluido (`--guide`, `--lang`, `--out`). `scidesk journal-answer <id> <respuesta>` lo lee, guarda el perfil en el equipo y lista lo que queda por revisar, lo descartado y las notas. Las dos admiten `--store`.

## Cómo se comprobó
- **Pruebas nuevas** en `packages/core/test/llm-journal.test.ts` (7):
  - los archivos del paquete, con la guía solo si la hay;
  - el ZIP;
  - una respuesta con errores típicos: un ISSN mal escrito, «40 references» en vez de 40, un tipo de artículo que no existe, un dato sin fuente, una revisión «triple», un estilo que no viene con SciDesk y un campo inventado; queda lo válido y se dice qué se quitó;
  - la respuesta de chat, el perfil solo y el ZIP;
  - otro paquete y una respuesta sin perfil;
  - el nombre, el estilo y los idiomas del formulario cuando la respuesta los rompe;
  - qué hay que revisar, emparejando los tipos de artículo por tipo.
- **Prueba del editor** nueva en Chromium: perfil nuevo, paquete, respuesta de chat importada con un dato que no vale, dos datos por revisar y uno revisado.
- **En la vista del navegador**: el panel con la lista del paquete, el paquete creado y ofrecido, una respuesta de chat con 13 datos por revisar (3 partes descartadas, con su motivo, y la nota del LLM), «Revisado» e «Ir al siguiente», guardar y volver a abrir (siguen 12 por revisar). Sin errores en la consola.
- `scidesk journal-package` y `journal-answer` con una carpeta de datos temporal.
- Pasan las 267 pruebas de npm y las 14 del editor en Chromium.

## Por qué
- Es la forma de tener el perfil de cualquier revista sin rellenarlo a mano ni conectar el programa a un modelo, como decidió el plan. La pantalla de revisión es el mismo formulario, así que no hay trabajo doble.
- Un LLM se equivoca de formas previsibles (valores con unidades, campos inventados, enumerados que no existen). Descartar solo lo que no vale, y decirlo, aprovecha el resto de la respuesta.
- Revisar dato a dato con la cita al lado es lo que pide el plan, y hace visible lo que el LLM ha puesto sin apoyo en la guía.

## Qué se descartó
- **Rechazar una respuesta entera si un dato no valida**: obligaría a repetir la conversación por un error menor.
- **Guardar el perfil al importarlo**: lo importado sin revisar no debe llegar al proyecto ni a otros.
- **Usar `checked` para marcar lo revisado**: ese campo es la fecha de comprobación del dato frente a su fuente, que es otra cosa; lo pendiente es del equipo, no del perfil.
- **Mandar al LLM el catálogo de estilos CSL entero**: el programa solo puede usar los que trae; el estilo que pida la guía, si no está, va en las notas.

## Consecuencias
- Siguen:
  - **el módulo de adaptación a revista** (PLAN 5.9): al cambiar de revista, lo que se aplica solo y lo que hay que hacer;
  - **los perfiles base por editorial** (`extends`);
  - **los lotes de perfiles** desde la vista «Revistas»;
  - **los demás paquetes** (diccionario de especialidad, abreviaturas, palabras sin reconocer), con este mismo formato.
- Sin probar con un LLM de verdad: las respuestas de las pruebas están escritas a mano imitando los errores típicos. Conviene probar el paquete con el LLM que use el usuario.
- Sin probar en la ventana de Tauri ni en WebKit.
