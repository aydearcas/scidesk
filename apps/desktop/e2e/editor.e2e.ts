// The editor in a real browser engine (R37, record 0082): the basics a WebKit difference would
// break first. Each test starts from a clean browser: the first start, then the demo project.
import { expect, test, type Page } from "@playwright/test";

/** Ctrl on Windows, Cmd on macOS: what the app calls "Mod". */
const MOD = "ControlOrMeta";
/** The end of the line: End does not go there on a Mac, Cmd+Right does. */
const END = process.platform === "darwin" ? "Meta+ArrowRight" : "End";

async function openDemo(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Empezar", exact: true }).click();
  await page.getByRole("button", { name: "Abrir el proyecto de demostración" }).click();
  const editor = page.locator(".ProseMirror");
  await expect(editor.locator("h1.title")).toContainText("Actividad inflamatoria");
  return { editor, errors };
}

/** The empty paragraph under "Métodos" in the demo. */
const methods = (page: Page) => page.locator(".ProseMirror > h1", { hasText: /^Métodos$/ }).locator("xpath=following-sibling::p[1]");

test("opens the demo project without errors", async ({ page }) => {
  const { editor, errors } = await openDemo(page);
  await expect(editor.locator("section.part-abstract")).toBeVisible();
  await expect(editor.locator("figure.part-table")).toBeVisible();
  await expect(editor.locator(".citation").first()).toHaveText("1");
  await expect(page.locator("footer.statusbar").getByText("Guardado")).toBeVisible();
  expect(errors).toEqual([]);
});

test("typing counts the words and saves after a pause", async ({ page }) => {
  await openDemo(page);
  const words = page.getByText(/^\d+ palabras$/).first();
  // the count is worked out after a pause: wait until it stops changing
  let before = -1;
  await expect.poll(async () => {
    const now = Number((await words.textContent())!.split(" ")[0]);
    const stable = now === before;
    before = now;
    return stable;
  }, { intervals: [400] }).toBe(true);
  await methods(page).click();
  await page.keyboard.type("Estudio observacional de cohortes.", { delay: 15 });
  await expect(methods(page)).toHaveText("Estudio observacional de cohortes.");
  await expect(words).toHaveText(`${before + 4} palabras`);
  await expect(page.locator("footer.statusbar").getByText("Sin guardar")).toBeVisible();
  // the browser view saves to the browser's storage after a two-second pause (record 0039)
  await expect(page.locator("footer.statusbar").getByText("Guardado")).toBeVisible({ timeout: 10_000 });
});

test("bold with the Word shortcut, and undo", async ({ page }) => {
  await openDemo(page);
  await methods(page).click();
  await page.keyboard.type("pacientes", { delay: 15 });
  await methods(page).getByText("pacientes").dblclick();
  await page.keyboard.press(`${MOD}+n`); // «Word en español»: N for negrita
  await expect(methods(page).locator("strong")).toHaveText("pacientes");
  await page.keyboard.press(`${MOD}+z`);
  await expect(methods(page).locator("strong")).toHaveCount(0);
  await expect(methods(page)).toHaveText("pacientes");
});

test("cites with Ctrl+Shift+C and the citation is numbered", async ({ page }) => {
  const { editor } = await openDemo(page);
  const before = await editor.locator(".citation").count();
  await methods(page).click();
  await page.keyboard.type("Como se describió antes", { delay: 15 });
  await page.keyboard.press(`${MOD}+Shift+C`);
  const dialog = page.getByRole("dialog", { name: /cita/i });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("combobox").fill("Castro");
  await expect(dialog.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("Enter"); // add the highlighted reference
  await page.keyboard.press("Enter"); // empty search: insert the citation
  await expect(dialog).toBeHidden();
  await expect(editor.locator(".citation")).toHaveCount(before + 1);
  await expect(methods(page).locator(".citation")).toHaveText(/^\d+$/);
});

test("a click in empty keywords writes there, not in the next block (phase 1 test)", async ({ page }) => {
  const { editor } = await openDemo(page);
  const keywords = editor.locator(".keywords").first();
  // empty them: from the end, until no text is left
  // at the end of the last one
  const last = editor.locator(".keywords .keyword").last();
  const lastBox = (await last.boundingBox())!;
  await last.click({ position: { x: lastBox.width - 1, y: lastBox.height / 2 } });
  await page.keyboard.press(END);
  for (let i = 0; i < 150 && (await keywords.textContent({ timeout: 2000 })) !== ""; i++) await page.keyboard.press("Backspace");
  await expect(keywords).toHaveText("");
  const next = await editor.locator("h1", { hasText: /^Introducción$/ }).locator("xpath=following-sibling::p[1]").textContent();
  // a click in the room to the right of "Palabras clave:"
  const box = (await keywords.boundingBox())!;
  await editor.locator("h1", { hasText: /^Métodos$/ }).locator("xpath=following-sibling::p[1]").click();
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2);
  await page.keyboard.type("Miositis; Rituximab", { delay: 15 });
  // ";" starts the next keyword, and the space after it is not kept
  await expect(keywords.locator(".keyword")).toHaveText(["Miositis", "Rituximab"]);
  await expect(editor.locator("h1", { hasText: /^Introducción$/ }).locator("xpath=following-sibling::p[1]")).toHaveText(next!);
});

test("Ir in the warnings scrolls only the sheet and selects the pending marker (phase 1 test)", async ({ page }) => {
  await openDemo(page);
  const discussion = page.locator(".ProseMirror > h1", { hasText: /^Discusión$/ }).locator("xpath=following-sibling::p[1]");
  await discussion.click();
  await page.keyboard.press(END);
  await page.keyboard.type(" XX", { delay: 15 });
  await page.locator(".desk").evaluate((d) => { d.scrollTop = 0; });
  await page.locator(".checks li.check", { hasText: "XX" }).getByRole("button", { name: "Ir", exact: true }).click();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe("XX");
  // nothing but the desk has moved: the title bar is still at the top of the window
  expect(await page.locator(".titlebar").evaluate((t) => t.getBoundingClientRect().top)).toBe(0);
  expect(await page.evaluate(() => [...document.querySelectorAll("*")].filter((e) => e.scrollTop > 0 && !e.classList.contains("desk")).length)).toBe(0);
});

test("a table in the navigator: its menu; out of the text, a click opens its menu, never inserts it", async ({ page }) => {
  const { editor } = await openDemo(page);
  const nav = page.locator("nav.navigator");
  await nav.locator("button.nav-item", { hasText: "Características basales" }).click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Abrir en su pestaña" })).toBeVisible();
  await menu.getByRole("menuitem", { name: "Eliminar tabla del texto" }).click();
  await expect(editor.locator("figure.part-table")).toHaveCount(0);
  // now "not placed in the text": a click shows its menu and the text stays as it is
  const unplaced = nav.locator("li.nav-group", { hasText: "Sin colocar en el texto" }).locator("button.nav-item", { hasText: "Características basales" });
  await unplaced.click();
  await expect(page.getByRole("menuitem", { name: /Insertar en el texto/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Eliminar del proyecto/ })).toBeVisible();
  await expect(editor.locator("figure.part-table")).toHaveCount(0);
  await page.getByRole("menuitem", { name: /Insertar en el texto/ }).click();
  await expect(editor.locator("figure.part-table")).toHaveCount(1);
});

test("a table out of the text opens in its tab, is edited there and goes back with the change", async ({ page }) => {
  const { editor } = await openDemo(page);
  const nav = page.locator("nav.navigator");
  await nav.locator("button.nav-item", { hasText: "Características basales" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Eliminar tabla del texto" }).click();
  const unplaced = nav.locator("li.nav-group", { hasText: "Sin colocar en el texto" }).locator("button.nav-item", { hasText: "Características basales" });
  await unplaced.click();
  await page.getByRole("menuitem", { name: "Abrir en su pestaña" }).click();
  const tab = page.locator(".tab-body.table-tab:not([hidden])");
  await expect(tab.getByText(/no está en el texto/)).toBeVisible();
  const cell = tab.locator("td", { hasText: "Edad" }).locator("p").first();
  await cell.click();
  await page.keyboard.press(END);
  await page.keyboard.type(" (media)", { delay: 15 });
  await expect(cell).toContainText("(media)");
  // back into the text: its tab closes and the text has the change
  await unplaced.click();
  await page.getByRole("menuitem", { name: /Insertar en el texto/ }).click();
  await expect(editor.locator("figure.part-table")).toContainText("Edad, años (media)");
  await expect(page.locator(".tab-body.table-tab:not([hidden])")).toHaveCount(0);
});

test("the whole table selected: its menu acts on the table and types nothing over it", async ({ page }) => {
  const { editor } = await openDemo(page);
  const table = editor.locator("figure.part-table");
  await table.hover();
  await table.locator(".part-handle").click();
  await table.click({ button: "right", position: { x: 200, y: 60 } });
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Abrir en su pestaña" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Eliminar tabla del texto" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /Insertar cita|Marcar un pendiente/ })).toHaveCount(0);
  await menu.getByRole("menuitem", { name: "Abrir en su pestaña" }).click();
  await expect(page.locator(".table-tab-body")).toBeVisible();
});

test("Tab in the last cell of a table adds a row", async ({ page }) => {
  const { editor } = await openDemo(page);
  const table = editor.locator("figure.part-table table");
  const rows = await table.locator("tr").count();
  await table.locator("tr").last().locator("td, th").last().click();
  await page.keyboard.press(END);
  await page.keyboard.press("Tab");
  await expect(table.locator("tr")).toHaveCount(rows + 1);
  await page.keyboard.type("n = 12", { delay: 15 });
  await expect(table.locator("tr").last()).toContainText("n = 12");
});

test("a heading with Ctrl+2, and Backspace after a list adds no empty item (record 0085)", async ({ page }) => {
  const { editor, errors } = await openDemo(page);
  await methods(page).click();
  await page.keyboard.type("Pacientes", { delay: 15 });
  await page.keyboard.press(`${MOD}+2`);
  await expect(editor.locator("h2", { hasText: /^Pacientes$/ })).toBeVisible();
  await page.keyboard.press(`${MOD}+0`);
  await expect(editor.locator("p", { hasText: /^Pacientes$/ })).toBeVisible();
  // a list of two items, Enter twice to leave it, then Backspace: back at the end of the second item
  await page.keyboard.press(END);
  await page.keyboard.press("Enter");
  await page.keyboard.type("- uno", { delay: 15 });
  await page.keyboard.press("Enter");
  await page.keyboard.type("dos", { delay: 15 });
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  const list = editor.locator("ul", { hasText: "uno" });
  await expect(list.locator("li")).toHaveCount(2);
  await page.keyboard.press("Backspace");
  await expect(list.locator("li")).toHaveCount(2);
  await page.keyboard.type("s", { delay: 15 });
  await expect(list.locator("li").last()).toHaveText("doss");
  expect(errors).toEqual([]);
});

test("a comment on a word: the name the first time, the thread in Review, a reply and resolving it (record 0094)", async ({ page }) => {
  const { editor, errors } = await openDemo(page);
  await methods(page).click();
  await page.keyboard.type("Cohorte retrospectiva", { delay: 15 });
  await methods(page).getByText("Cohorte retrospectiva").dblclick();
  await page.keyboard.press(`${MOD}+Shift+m`);
  // the first time, the name the comments carry
  await page.getByPlaceholder("Nombre y apellidos").fill("Ana Prueba");
  await page.getByRole("button", { name: "Guardar y comentar" }).click();
  const box = page.getByPlaceholder("Escribe el comentario");
  await expect(box).toBeFocused();
  await page.keyboard.type("¿Cuántos centros?", { delay: 10 });
  await page.keyboard.press(`${MOD}+Enter`);
  const span = editor.locator("span.comment");
  await expect(span).toHaveCount(1);
  const thread = page.locator(".thread");
  await expect(thread).toContainText("¿Cuántos centros?");
  await expect(thread).toContainText("Ana Prueba");
  // a click on the commented text makes its thread the active one, with a reply box
  await span.click();
  await page.getByPlaceholder("Responder…").fill("Tres.");
  await page.getByRole("button", { name: "Responder", exact: true }).click();
  await expect(thread.locator(".replies")).toContainText("Tres.");
  // resolved: out of the list (and of the count) until "Show resolved"
  await thread.getByRole("button", { name: "Resolver" }).click();
  await expect(page.locator(".thread")).toHaveCount(0);
  await page.getByText("Mostrar 1 resuelto").click();
  await expect(page.locator(".thread.resolved")).toHaveCount(1);
  // saved with the file
  await expect(page.locator("footer.statusbar").getByText("Guardado")).toBeVisible({ timeout: 10_000 });
  expect(errors).toEqual([]);
});

test("a journal's profile is edited, kept on this computer and given to the article (record 0105)", async ({ page }) => {
  const { errors } = await openDemo(page);
  await page.getByRole("button", { name: "Revista", exact: true }).click();
  await page.locator(".journal-item", { hasText: "Reumatología Clínica" }).click();
  await page.getByRole("button", { name: "Usar en este artículo" }).click();
  await expect(page.locator("footer.statusbar")).toContainText(/\/ 3000 palabras/);
  // the words limit of original articles, changed and saved: the project's copy waits
  const original = page.locator(".jf-type").first();
  await original.locator("summary").click();
  const words = original.locator(".jf-row", { hasText: "Palabras del texto" }).locator("input");
  await words.fill("3500");
  await page.getByRole("button", { name: "Guardar en el programa" }).click();
  await expect(page.locator(".journal-banner.warn")).toContainText("anterior a tu perfil");
  await expect(page.locator("footer.statusbar")).toContainText(/\/ 3000 palabras/);
  await page.locator(".journal-banner.warn").getByRole("button", { name: "Actualizar la copia del proyecto" }).click();
  await expect(page.locator("footer.statusbar")).toContainText(/\/ 3500 palabras/);
  await expect(page.locator(".journal-banner.quiet")).toContainText("al día");
  expect(errors).toEqual([]);
});

test("a package for an LLM is made and its answer comes back to the form, to review datum by datum (record 0106)", async ({ page }) => {
  const { errors } = await openDemo(page);
  await page.getByRole("button", { name: "Revista", exact: true }).click();
  await page.getByRole("button", { name: "Nuevo perfil de revista" }).click();
  await page.getByLabel("Nombre de la revista").fill("Journal of Imaginary Rheumatology");
  await page.getByLabel("Enlace a su guía para autores").fill("https://example.org/authors");
  await page.getByRole("button", { name: "Crear", exact: true }).click();
  await page.getByRole("button", { name: "Paquete para un LLM…" }).click();
  await expect(page.locator(".journal-package")).toContainText("context/profile.json");
  await page.getByRole("button", { name: "Crear el paquete" }).click();
  await expect(page.getByText(/Paquete para un LLM creado/)).toBeVisible();
  // what an LLM might answer in a chat: the JSON in a code block, with a slip
  const profile = {
    schemaVersion: 1, id: "journal-of-imaginary-rheumatology",
    sources: [{ id: "guide", kind: "author-guide", url: "https://example.org/authors", accessed: "2026-11-28" }],
    journal: { title: { value: "Journal of Imaginary Rheumatology", source: "guide" }, publisher: { value: "Imaginary Press", source: "guide", quote: "Published by Imaginary Press." } },
    citationStyle: { value: { id: "http://www.zotero.org/styles/reumatologia-clinica-scidesk-prototype" }, source: "guide" },
    languages: { value: { manuscript: ["es"] }, source: "guide" },
    articleTypes: [{ articleType: "original", journalName: { en: "Original article" }, limits: { words: { value: 3500, source: "guide", quote: "Up to 3500 words." }, references: { value: "40 references", source: "guide" } } }],
  };
  const answer = "```json\n" + JSON.stringify({ format: "scidesk-llm-response", kind: "journal-profile", package: "11111111-1111-4111-8111-111111111111", profile, notes: ["Tables: not said."] }) + "\n```";
  await page.locator(".journal-actions input[type=file]").setInputFiles({ name: "respuesta.md", mimeType: "text/markdown", buffer: Buffer.from(answer) });
  await expect(page.locator(".journal-banner.to-review")).toContainText("2 datos vienen del LLM");
  await expect(page.locator(".journal-banner.answer")).toContainText("1 parte de la respuesta no se ha usado");
  const publisher = page.locator(".jf-row.pending", { hasText: "Editorial" });
  await expect(publisher.locator("input").first()).toHaveValue("Imaginary Press");
  await publisher.getByRole("button", { name: "Revisado" }).click();
  await expect(page.locator(".journal-banner.to-review")).toContainText("1 dato viene del LLM");
  expect(errors).toEqual([]);
});

test("the adaptation to a journal: a preview first, then the abstract in English it asks for (record 0107)", async ({ page }) => {
  const { editor, errors } = await openDemo(page);
  await page.getByRole("button", { name: "Revista", exact: true }).click();
  await page.locator(".journal-item", { hasText: "Reumatología Clínica" }).click();
  const adaptation = page.locator(".adaptation");
  // before using it: what it would mean, nothing changed yet
  await expect(adaptation.locator("summary")).toContainText("Si usas esta revista");
  await expect(adaptation.locator(".adaptation-applied")).toContainText("a doble espacio");
  await expect(adaptation.locator(".adaptation-tasks")).toContainText("Falta el resumen en inglés");
  await page.getByRole("button", { name: "Usar en este artículo" }).click();
  await expect(adaptation.locator("summary")).toContainText("Adaptación de");
  if (!(await adaptation.evaluate((d) => (d as HTMLDetailsElement).open))) await adaptation.locator("summary").click();
  await adaptation.getByRole("button", { name: "Añadir el resumen en inglés" }).click();
  // in the text, with the journal's headings (SciDesk's in English), and the task is gone
  await expect(editor.locator(".part-abstract h2", { hasText: "Background and objective" })).toBeVisible();
  await page.getByRole("button", { name: "Revista", exact: true }).click();
  if (!(await adaptation.evaluate((d) => (d as HTMLDetailsElement).open))) await adaptation.locator("summary").click();
  await expect(adaptation.locator(".adaptation-tasks")).not.toContainText("Falta el resumen en inglés");
  await expect(adaptation.locator(".adaptation-tasks")).toContainText("Faltan las palabras clave en inglés");
  expect(errors).toEqual([]);
});

test("a figure without the legend of its abbreviations gets it from the warning (record 0109)", async ({ page }) => {
  const { editor, errors } = await openDemo(page);
  const warning = page.locator(".checks li.check", { hasText: "figura 1: falta en su leyenda DAS28-VSG" });
  await expect(warning.locator(".abbr-line")).toContainText("DAS28-VSG: índice de actividad");
  await warning.getByRole("button", { name: "Añadir la leyenda" }).click();
  await expect(editor.locator(".part-figure .figureNote")).toContainText("DAS28-VSG: índice de actividad en 28 articulaciones");
  await expect(page.locator(".checks li.check", { hasText: "figura 1: falta" })).toHaveCount(0);
  // the list of the article's abbreviations
  await page.locator(".abbr-list summary").click();
  await expect(page.locator(".abbr-list")).toContainText("DAS28-VSG");
  expect(errors).toEqual([]);
});

test("a number glued to its unit is corrected, and a table number written by hand becomes a cross-reference (record 0110)", async ({ page }) => {
  const { errors } = await openDemo(page);
  await methods(page).click();
  await page.keyboard.type("Recibieron 15mg semanales; véase la tabla 1.", { delay: 10 });
  const unit = page.locator(".checks li.check", { hasText: "pegada a su unidad" });
  await unit.getByRole("button", { name: "Corregir" }).click();
  await expect.poll(() => methods(page).evaluate((e) => e.textContent)).toContain("15 mg");
  await expect(unit).toHaveCount(0);
  const byHand = page.locator(".checks li.check", { hasText: "«tabla 1» está escrito a mano" });
  await expect(byHand).toContainText("Características basales");
  await byHand.getByRole("button", { name: "Convertir en referencia cruzada" }).click();
  await expect(methods(page).locator(".xref")).toHaveText("1");
  await expect(byHand).toHaveCount(0);
  expect(errors).toEqual([]);
});
