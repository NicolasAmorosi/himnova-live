import { LATEST_WHATS_NEW } from "../../src/shared/whats-new";
import { parseLyrics } from "../../src/shared/song-text";
import { expect, relaunch, test } from "./support/app";

test.use({ chromiumArgs: ["--whats-new"], appLocale: "en" });

test("a legacy profile keeps its data and sees ALIVE release notes once", async ({ app: first }) => {
  let app = first;
  await expect(app.control.getByRole("dialog", { name: "What's new" })).toHaveCount(0);
  const legacy = process.env["WORSHIP_E2E_LEGACY_EXECUTABLE"];
  const legacyVersion = process.env["WORSHIP_E2E_LEGACY_VERSION"] ?? "2.16.0";
  const legacySeen = legacyVersion === "2.16.0" ? "2.16" : `alive:${legacyVersion}`;
  if (legacy) {
    await app.invoke("settings:set", { "ui.whatsNewSeen": legacySeen });
    await app.quit();
    const current = process.env["WORSHIP_E2E_EXECUTABLE"];
    try {
      process.env["WORSHIP_E2E_EXECUTABLE"] = legacy;
      app = await relaunch(first);
      expect(await app.electron.evaluate(({ app }) => app.getVersion())).toBe(legacyVersion);
    } finally {
      if (current) process.env["WORSHIP_E2E_EXECUTABLE"] = current;
      else delete process.env["WORSHIP_E2E_EXECUTABLE"];
    }
  }
  const song = await app.invoke<{ id: number }>("song:create", {
    title: "Previously imported song", number: null, authors: null, copyright: null, ccliNumber: null, notes: null,
    sections: parseLyrics("[Verse 1]\nA line from the saved profile", "en").sections, order: [], themeId: null,
  });
  const bible = await app.invoke<{ id: number }>("bible:installBundled", { code: "adb1905" });
  await app.invoke("settings:set", { "ui.whatsNewSeen": legacySeen, "welcome.pending": false, "welcome.firstStepsOpen": false });
  await app.quit();

  const updated = await relaunch(app);
  const release = updated.control.getByRole("dialog", { name: /^What.s new$/i });
  await expect(release.getByRole("heading", { name: "ALIVE Presenter v1.0.1" })).toBeVisible();
  await expect(release.getByText(/double-click a row in Preview to send it live/)).toBeVisible();
  await expect(release.getByText(/Transparent countdowns/)).toBeVisible();
  await release.getByRole("button", { name: "Done", exact: true }).click();
  await expect(release).toBeHidden();
  expect(await updated.invoke("settings:get")).toMatchObject({
    "ui.whatsNewSeen": LATEST_WHATS_NEW, "welcome.pending": false, "welcome.firstStepsOpen": false,
  });
  expect(await updated.invoke("song:list")).toEqual(expect.arrayContaining([expect.objectContaining({ id: song.id, title: "Previously imported song" })]));
  expect(await updated.invoke("bible:versions")).toEqual(expect.arrayContaining([expect.objectContaining({ id: bible.id })]));

  await updated.quit();
  const reopened = await relaunch(updated);
  await reopened.control.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = reopened.control.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("tab", { name: "About", exact: true }).click();
  await expect(settings.getByText("1.0.1", { exact: true })).toBeVisible();
  await expect(settings.getByText("Based on Himnova Live v2.16.0", { exact: true })).toBeVisible();
  await expect(settings.getByText("Nicolas Amorosi", { exact: true })).toBeVisible();
  await expect(settings.getByText("GPL-3.0-or-later", { exact: true })).toBeVisible();
  await settings.getByRole("button", { name: "Open guide", exact: true }).click();
  const guide = reopened.control.getByRole("dialog", { name: "ALIVE Presenter guide" });
  for (const title of ["Songs and lyrics", "Images, video and slides", "Bible", "Countdowns", "Displays and backups"]) {
    await guide.getByRole("tab", { name: title, exact: true }).click();
    await expect(guide.getByRole("heading", { name: title, exact: true })).toBeVisible();
  }
  await guide.getByRole("button", { name: "Close guide", exact: true }).click();
  await expect(guide).toBeHidden();
  await expect(settings).toBeVisible();
  await settings.getByRole("button", { name: "See what's new", exact: true }).click();
  await expect(reopened.control.getByRole("heading", { name: "ALIVE Presenter v1.0.1" })).toBeVisible();
});
