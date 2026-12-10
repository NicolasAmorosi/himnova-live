import { expect, test, type WorshipApp } from "./support/app";

/**
 * The Bible versions inside the installer: a Spanish profile starts with the RV1909 and the VBL, and any other is one
 * click away in Ajustes ▸ Biblia — no file, no internet. Once there are two languages, the Bible tab's picker lists
 * the versions under a heading per language.
 */

const toast = (app: WorshipApp, text: string) => app.control.getByRole("status").filter({ hasText: text });
const bibleTab = (app: WorshipApp) => app.control.getByRole("tabpanel", { name: "Biblia" });

async function openBibleSettings(app: WorshipApp) {
  await app.control.getByRole("button", { name: "Configuración" }).click();
  const settings = app.control.getByRole("dialog", { name: "Configuración" });
  await settings.getByRole("tab", { name: "Biblia" }).click();
  return settings;
}

test("a version included with the app is installed in Ajustes, listed under its language and projects its own text", async ({
  app,
}) => {
  const settings = await openBibleSettings(app);
  const installed = settings.getByRole("list", { name: "Versiones instaladas" });
  const included = settings.getByRole("list", { name: "Versiones incluidas" });
  await expect(installed.getByRole("list", { name: "Español" }).getByRole("group")).toHaveCount(2);
  await expect(installed.getByRole("group", { name: "Versión Biblia Libre" })).toContainText("CompartirIgual");
  // Every other bundled version, under its own language, with the credit its licence asks for.
  await expect(included.getByRole("list", { name: "Inglés" }).getByRole("group")).toHaveCount(3);
  await expect(included.getByRole("group", { name: "Bíblia Livre" })).toContainText("BLIVRE");

  await included.getByRole("group", { name: "King James Version" }).getByRole("button", { name: "Instalar" }).click();
  await expect(toast(app, "Se instaló King James Version")).toBeVisible();
  await expect(installed.getByRole("list", { name: "Inglés" }).getByRole("group", { name: "King James Version" })).toBeVisible();
  await expect(included.getByRole("group", { name: "King James Version" })).toHaveCount(0);
  await expect(included.getByRole("list", { name: "Inglés" }).getByRole("group")).toHaveCount(2);
  await settings.getByRole("button", { name: "Volver" }).click();

  await app.openResources("Biblia");
  await bibleTab(app).getByRole("combobox", { name: "Versión" }).click();
  const listbox = app.control.getByRole("listbox");
  // A heading per language, in the order the operator's list has them, and only the versions are options.
  await expect(listbox.getByRole("listitem")).toHaveCount(0);
  await expect(listbox).toHaveText(/^Español.*Reina-Valera 1909.*Versión Biblia Libre.*Inglés.*King James Version$/);
  await expect(listbox.getByRole("option")).toHaveText(["Reina-Valera 1909", "Versión Biblia Libre", "King James Version"]);
  await listbox.getByRole("option", { name: "King James Version" }).click();

  await bibleTab(app).getByRole("combobox", { name: "Libro" }).click();
  await app.control.getByRole("option", { name: "John", exact: true }).click();
  await bibleTab(app).getByRole("combobox", { name: "Capítulo" }).click();
  await app.control.getByRole("option", { name: "3", exact: true }).click();
  await bibleTab(app).getByRole("listitem").filter({ hasText: "For God so loved the world" }).click();
  await app.goLive();
  const projector = await app.projector();
  await expect(projector.getByText("For God so loved the world", { exact: false })).toBeVisible();
});

for (const { name, language, query } of [
  { name: "Ang Dating Biblia (1905)", language: "Filipino / Tagalog", query: "pagsinta ng Dios sa sanglibutan" },
  { name: "Ang Biblia (1917, Bugna)", language: "Cebuano / Bisaya", query: "gihigugma sa Dios ang kalibutan" },
]) {
  test(`${name} installs offline and supports text search, chapter navigation and projection`, async ({ app }) => {
    await app.control.context().setOffline(true);
    const settings = await openBibleSettings(app);
    const included = settings.getByRole("list", { name: "Versiones incluidas" }).getByRole("list", { name: language });
    const version = included.getByRole("group", { name });
    await expect(version).toContainText("Public domain");
    await version.getByRole("button", { name: "Instalar" }).click();
    await expect(toast(app, `Se instaló ${name}`)).toBeVisible();
    await settings.getByRole("button", { name: "Volver" }).click();

    await app.openResources("Biblia");
    const tab = bibleTab(app);
    await tab.getByRole("combobox", { name: "Versión" }).click();
    await app.control.getByRole("option", { name }).click();
    await tab.getByRole("group", { name: "Modo de búsqueda" }).getByRole("button", { name: "Texto", exact: true }).click();
    const search = tab.getByRole("textbox", { name: "Buscar texto…" });
    await search.fill(query);
    await search.press("Enter");
    await expect(tab.getByRole("listitem").filter({ hasText: "Juan 3:16" })).toContainText(query);
    await tab.getByRole("group", { name: "Modo de búsqueda" }).getByRole("button", { name: "Referencia", exact: true }).click();
    await app.openChapter("Juan 3");
    await tab.getByRole("listitem").filter({ hasText: query }).click();
    expect(app.hasProjector()).toBe(false);
    await app.goLive();
    const projector = await app.projector();
    await expect(projector.getByText(query, { exact: false })).toBeVisible();
    await app.control.keyboard.press("ArrowRight");
    await expect(projector.getByText("Juan 3:17", { exact: false })).toBeVisible();
  });
}
