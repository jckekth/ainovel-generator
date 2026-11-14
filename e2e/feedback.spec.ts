/**
 * Phase 9, group A: alpha feedback (spec 5.4, 9, 12.1; decisions 157–159, 161).
 * The mock AI's End Chapter answer proposes "condition: Wounded in the left arm"
 * for the main character and a new character "Elder Wu".
 */
import { expect, Page, test } from "@playwright/test";
import {
  blocks,
  closeGuide,
  createStory,
  MOCK_AI,
  openApp,
  openTab,
  panel,
  readyStory,
  saveSetting,
  setUpMockAi,
  startCharacter,
  waitForBlock,
} from "./helpers";

async function writeBlock(page: Page, direction: string, count: number) {
  await panel(page).getByLabel(count === 1 ? /Direction for the first block/ : "Your direction for the next block").fill(direction);
  await panel(page).getByRole("button", { name: count === 1 ? "Start chapter 1" : "Write next block" }).click();
  await waitForBlock(page, count);
}

async function endChapter(page: Page) {
  await panel(page).getByRole("button", { name: "End Chapter" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "End Chapter" }).click();
  await expect(panel(page).getByRole("heading", { name: "Chapter 1 has ended" })).toBeVisible();
}

const storyTitle = (page: Page) => page.getByRole("heading", { level: 1, name: "Azure Peaks" });

test("E2E-65: an open story stays open behind Settings and About, and Stories returns to it as it was (spec 12.1, decision 157)", async ({
  page,
}) => {
  await readyStory(page);
  await panel(page).getByLabel(/Direction for the first block/).fill("He knocks three times.");

  // Unsaved edits on another tab, which a closed story would lose.
  await openTab(page, "Setting");
  const world = () => panel(page).getByLabel(/Background summary of the world/);
  await world().fill("A world where the gate only opens at dawn.");

  for (const other of ["Settings", "About"]) {
    await page.getByRole("button", { name: other, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: other })).toBeVisible();
    await expect(storyTitle(page)).toBeHidden();
    // No question about unsaved edits: nothing is being left.
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("button", { name: "Stories", exact: true }).click();
    await expect(storyTitle(page)).toBeVisible();
    await expect(page.getByRole("tab", { name: "Setting" })).toHaveAttribute("aria-selected", "true");
    await expect(world()).toHaveValue("A world where the gate only opens at dawn.");
  }
  await openTab(page, "Novel");
  await expect(panel(page).getByLabel(/Direction for the first block/)).toHaveValue("He knocks three times.");

  // Stories, clicked while the story is showing, is leaving it: it asks about the unsaved edits first.
  await page.getByRole("button", { name: "Stories", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Discard changes" }).click();
  await expect(page.getByRole("button", { name: /^Open Azure Peaks/ })).toBeVisible();
  await expect(storyTitle(page)).toHaveCount(0);
});

test("E2E-66: a block started before opening Settings has finished when the user comes back (decision 157)", async ({ page }) => {
  // The slow key streams a block over about 15 seconds.
  test.setTimeout(90_000);
  await readyStory(page, "sk-test-stream-slow");
  await panel(page).getByRole("button", { name: "Start chapter 1" }).click();
  await expect(panel(page).getByRole("button", { name: "Stop" })).toBeVisible();

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  // Settings is not leaving, so nothing asks to discard the block.
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("button", { name: "Stories", exact: true }).click();
  await expect(panel(page).getByText("1 block")).toBeVisible({ timeout: 40_000 });
  await waitForBlock(page, 1);
  await expect(blocks(page)).toHaveCount(1);
});

test("E2E-67: Approve all answers every proposal in one click (spec 5.4, decision 158)", async ({ page }) => {
  await readyStory(page);
  await writeBlock(page, "He walks to the sect gate at dawn.", 1);
  await endChapter(page);

  await expect(panel(page).getByRole("button", { name: "Finish chapter" })).toBeDisabled();
  await panel(page).getByRole("button", { name: "Approve all" }).click();
  await expect(panel(page).locator(".proposal").getByText("Approved")).toHaveCount(2);
  // Nothing is left to answer, so the button goes and the chapter can be finished.
  await expect(panel(page).getByRole("button", { name: "Approve all" })).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "Finish chapter" })).toBeEnabled();

  await openTab(page, "Characters");
  await expect(panel(page).getByRole("button", { name: /Elder Wu/ })).toBeVisible();
});

test("E2E-68: a known provider offers its recommended model, another provider none (spec 9, decision 159)", async ({ page }) => {
  await openApp(page);
  const model = page.getByLabel("Model", { exact: true });
  const use = page.getByRole("button", { name: /^Use recommended: / });

  // A new install points at OpenAI.
  await expect(use).toHaveText("Use recommended: gpt-6-luna");
  await use.click();
  await expect(model).toHaveValue("gpt-6-luna");
  await expect(use).toBeDisabled();

  const url = page.getByLabel("Base URL", { exact: true });
  await url.fill("https://api.deepseek.com/v1");
  await expect(use).toHaveText("Use recommended: deepseek-flash");
  await expect(use).toBeEnabled();

  await url.fill(MOCK_AI);
  await expect(use).toHaveCount(0);

  // The setup guide names the same model for the provider in use.
  await page.getByRole("button", { name: "Reset", exact: true }).first().click();
  await page.getByRole("button", { name: "Setup guide" }).click();
  await expect(page.getByRole("dialog").getByText("On OpenAI, gpt-6-luna is a good one to start with.")).toBeVisible();
});

test.describe("notifications", () => {
  // A stand-in for the system: it records what would be shown, and lets the test say the window is behind another one.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const state = window as unknown as { notes: string[]; away: boolean; allow: NotificationPermission };
      state.notes = [];
      state.away = false;
      state.allow = "granted";
      class FakeNotification {
        static permission: NotificationPermission = "default";
        static async requestPermission() {
          FakeNotification.permission = state.allow;
          return state.allow;
        }
        onclick: (() => void) | null = null;
        constructor(_title: string, options?: NotificationOptions) {
          state.notes.push(options?.body ?? "");
        }
      }
      (window as unknown as { Notification: unknown }).Notification = FakeNotification;
      document.hasFocus = () => !state.away;
    });
  });

  const notes = (page: Page) => page.evaluate(() => (window as unknown as { notes: string[] }).notes);
  const setAway = (page: Page, away: boolean) =>
    page.evaluate((value) => {
      (window as unknown as { away: boolean }).away = value;
    }, away);
  const notifications = (page: Page) => page.getByRole("group", { name: "Notifications" });

  test("E2E-69: with notifications on, a finished block and a ready review each send one, only while the window is behind (spec 9, decision 161)", async ({
    page,
  }) => {
    await readyStory(page);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(notifications(page).getByRole("radio", { name: "Off" })).toBeChecked();
    await notifications(page).getByText("On", { exact: true }).click();
    await expect(notifications(page).getByRole("radio", { name: "On" })).toBeChecked();
    await page.getByRole("button", { name: "Stories", exact: true }).click();

    // In front: nothing is sent.
    await writeBlock(page, "He walks to the sect gate at dawn.", 1);
    expect(await notes(page)).toEqual([]);

    await setAway(page, true);
    await writeBlock(page, "He knocks three times.", 2);
    await expect.poll(() => notes(page)).toEqual(["Azure Peaks: the next block is written."]);

    await endChapter(page);
    await expect
      .poll(() => notes(page))
      .toEqual(["Azure Peaks: the next block is written.", "Azure Peaks: chapter 1 is ready to review."]);
  });

  test("E2E-70: notifications are off by default and send nothing; a refusal by the system leaves the switch off and says what to do", async ({
    page,
  }) => {
    await readyStory(page);
    await setAway(page, true);
    await writeBlock(page, "He walks to the sect gate at dawn.", 1);
    expect(await notes(page)).toEqual([]);

    await page.evaluate(() => {
      (window as unknown as { allow: string }).allow = "denied";
    });
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await notifications(page).getByText("On", { exact: true }).click();
    await expect(notifications(page).getByText(/does not let this app send notifications/)).toBeVisible();
    await expect(notifications(page).getByRole("radio", { name: "Off" })).toBeChecked();
  });
});

/**
 * Phase 9, group B (spec 5.1, 5.4, 6.3, 6.6, 9; decisions 160, 164, 168). The mock AI reports
 * 1,200 input and 300 output tokens per call, marks its second action "BEST:" and
 * recommends the second opening.
 */
const priceField = (page: Page, name: "Input" | "Output") =>
  page.getByRole("group", { name: /^Price per 1 million tokens/ }).getByLabel(name, { exact: true });

async function typePrices(page: Page, input: string, output: string) {
  await priceField(page, "Input").fill(input);
  await priceField(page, "Output").fill(output);
  await priceField(page, "Output").blur();
}

test("E2E-71: with both prices set, every token count shows its cost; with none, only tokens (spec 6.6, decision 160)", async ({ page }) => {
  await readyStory(page);
  await writeBlock(page, "He walks to the sect gate at dawn.", 1);
  const bar = panel(page).getByRole("region", { name: "Chapter progress" });
  // The mock's price is not known, so there is no cost anywhere.
  await expect(blocks(page).first()).toContainText("1,200 in · 300 out tokens");
  await expect(panel(page).getByText("$")).toHaveCount(0);

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByText(/^Price not known: copy it from your provider's price page/)).toBeVisible();
  await typePrices(page, "2", "10");
  await expect(page.getByText(/^Used to show what a story costs next to its tokens/)).toBeVisible();

  // The story was open all along: its blocks show the cost at once, at 2 and 10 dollars per million.
  await page.getByRole("button", { name: "Stories", exact: true }).click();
  await expect(blocks(page).first()).toContainText("1,200 in · 300 out tokens · ≈ $0.006");
  await expect(bar).toContainText("This chapter: 1,200 in · 300 out tokens · ≈ $0.006");

  // The chapter's total is its block plus the End Chapter call.
  await endChapter(page);
  await expect(panel(page).getByText("Tokens used: 2,400 in · 600 out tokens · ≈ $0.011")).toBeVisible();
  await panel(page).getByRole("button", { name: "Approve all" }).click();
  await panel(page).getByRole("button", { name: "Finish chapter" }).click();
  await panel(page).getByRole("navigation", { name: "Chapters" }).getByRole("button", { name: /Mock chapter 1/ }).click();
  await expect(panel(page).getByText("Tokens used: 2,400 in · 600 out tokens · ≈ $0.011")).toBeVisible();

  // One price missing: tokens only again.
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await typePrices(page, "2", "");
  await page.getByRole("button", { name: "Stories", exact: true }).click();
  await expect(panel(page).getByText("Tokens used: 2,400 in · 600 out tokens")).toBeVisible();
  await expect(panel(page).getByText("$")).toHaveCount(0);
});

test("E2E-72: a known model fills in its price, and a price the user typed is never replaced (spec 9, decision 160)", async ({ page }) => {
  await openApp(page);
  const use = page.getByRole("button", { name: /^Use recommended: / });
  await expect(priceField(page, "Input")).toHaveValue("");

  await use.click();
  await expect(priceField(page, "Input")).toHaveValue("0.1");
  await expect(priceField(page, "Output")).toHaveValue("0.5");

  // A model the table does not know has no price.
  const model = page.getByLabel("Model", { exact: true });
  await model.fill("some-new-model");
  await model.blur();
  await expect(priceField(page, "Input")).toHaveValue("");
  await expect(page.getByText(/^Price not known/)).toBeVisible();

  // A typed price stays through a change of provider and model.
  await typePrices(page, "3", "15");
  const url = page.getByLabel("Base URL", { exact: true });
  await url.fill("https://api.deepseek.com/v1");
  await url.blur();
  await use.click();
  await expect(model).toHaveValue("deepseek-flash");
  await expect(priceField(page, "Input")).toHaveValue("3");
  await expect(priceField(page, "Output")).toHaveValue("15");

  // Emptying both fields hands them back to the app, which fills in the known price.
  await typePrices(page, "", "");
  await expect(priceField(page, "Input")).toHaveValue("0.3");
  await expect(priceField(page, "Output")).toHaveValue("1.2");

  // What was saved is still there after a restart (no key and no stories yet, so the guide opens again).
  await page.reload();
  await closeGuide(page);
  await expect(priceField(page, "Input")).toHaveValue("0.3");
  await expect(priceField(page, "Output")).toHaveValue("1.2");
});

test("E2E-73: one suggested action and one chapter opening carry the Recommended label, and only the action is sent (spec 5.1, 6.3, decision 164)", async ({
  page,
}) => {
  await readyStory(page);
  await writeBlock(page, "He walks to the sect gate at dawn.", 1);

  const suggestions = panel(page).getByRole("group", { name: "Suggested next actions" }).getByRole("button");
  await expect(suggestions).toHaveCount(3);
  await expect(suggestions.filter({ hasText: "Recommended" })).toHaveCount(1);
  // The mock recommends its second action, so the label is not simply on the first.
  await expect(suggestions.nth(0)).not.toContainText("Recommended");
  await expect(suggestions.nth(1)).toContainText("Return to the sect before nightfall");
  await expect(suggestions.nth(1)).toContainText("Recommended");
  await expect(panel(page).getByText("BEST")).toHaveCount(0);

  // Picking it sends the action alone as the direction.
  await suggestions.nth(1).click();
  await waitForBlock(page, 2);
  await expect(blocks(page).nth(1)).toContainText("Return to the sect before nightfall");
  await expect(blocks(page).nth(1)).not.toContainText(/Recommended|BEST|Safety, but the trail goes cold/);

  await endChapter(page);
  await panel(page).getByRole("button", { name: "Approve all" }).click();
  await panel(page).getByRole("button", { name: "Finish chapter" }).click();
  const openings = panel(page).getByRole("group", { name: "Chapter openings" }).getByRole("button");
  await expect(openings).toHaveCount(2);
  await expect(openings.nth(0)).not.toContainText("Recommended");
  await expect(openings.nth(1)).toContainText("Go back down the mountain to the village");
  await expect(openings.nth(1)).toContainText("Recommended");
});

/**
 * Phase 9, group C: going back (spec 5.8; decisions 162, 163).
 */
const chapterNav = (page: Page) => panel(page).getByRole("navigation", { name: "Chapters" });

/** Ends the chapter in progress, approves every proposal and finishes it. */
async function finishChapter(page: Page, n: number) {
  await panel(page).getByRole("button", { name: "End Chapter" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "End Chapter" }).click();
  await expect(panel(page).getByRole("heading", { name: `Chapter ${n} has ended` })).toBeVisible();
  // A later chapter may propose one change (no Approve all) or none at all.
  const finish = panel(page).getByRole("button", { name: "Finish chapter" });
  const approveAll = panel(page).getByRole("button", { name: "Approve all" });
  const approve = panel(page).getByRole("button", { name: "Approve", exact: true });
  if (await approveAll.count()) await approveAll.click();
  else if (await approve.count()) await approve.click();
  await expect(finish).toBeEnabled();
  await finish.click();
  await expect(panel(page).getByRole("button", { name: `Start chapter ${n + 1}` })).toBeVisible();
}

/** Writes a block in a chapter after the first, whose Start button has another name. */
async function writeBlockOf(page: Page, chapter: number, direction: string, count: number) {
  await panel(page).getByLabel(count === 1 ? /Direction for the first block/ : "Your direction for the next block").fill(direction);
  await panel(page).getByRole("button", { name: count === 1 ? `Start chapter ${chapter}` : "Write next block" }).click();
  await waitForBlock(page, count);
}

test("E2E-74: Rewind to here drops the later blocks, keeps the tokens and brings the direction back (spec 5.8, decision 162)", async ({ page }) => {
  await readyStory(page);
  await writeBlock(page, "He walks to the sect gate at dawn.", 1);
  await writeBlock(page, "He knocks three times.", 2);
  await writeBlock(page, "He climbs the wall instead.", 3);
  const bar = panel(page).getByRole("region", { name: "Chapter progress" });
  await expect(bar).toContainText("This chapter: 3,600 in · 900 out tokens");

  // Every block but the latest can be gone back to.
  await expect(panel(page).getByRole("button", { name: /^Rewind to here/ })).toHaveCount(2);
  await panel(page).getByRole("button", { name: "Rewind to here: block 1" }).click();
  const dialog = page.getByRole("dialog", { name: "Rewind to block 1?" });
  await expect(dialog).toContainText("The 2 blocks after it will be deleted");
  // Going back in the dialog changes nothing.
  await dialog.getByRole("button", { name: "Go back" }).click();
  await expect(blocks(page)).toHaveCount(3);

  await panel(page).getByRole("button", { name: "Rewind to here: block 1" }).click();
  await dialog.getByRole("button", { name: "Rewind", exact: true }).click();
  await expect(blocks(page)).toHaveCount(1);
  await expect(blocks(page).first()).toContainText("Direction followed: He walks to the sect gate at dawn.");
  // The direction that led the wrong way is back in the box, and the tokens spent stay counted.
  await expect(panel(page).getByLabel("Your direction for the next block")).toHaveValue("He knocks three times.");
  await expect(bar).toContainText("This chapter: 3,600 in · 900 out tokens");
  // Block 1 is the latest again: it can be regenerated, and has nothing to rewind to.
  await expect(panel(page).getByRole("button", { name: "Regenerate block" })).toBeVisible();
  await expect(panel(page).getByRole("button", { name: /^Rewind to here/ })).toHaveCount(0);

  // The rewind is saved: the story reopens with one block.
  await page.reload();
  await page.getByRole("button", { name: /^Open Azure Peaks/ }).click();
  await expect(blocks(page)).toHaveCount(1);
});

test("E2E-75: Restart chapter drops every block and unlocks the setting (spec 5.8, 8.1)", async ({ page }) => {
  await readyStory(page);
  await writeBlock(page, "He walks to the sect gate at dawn.", 1);
  await writeBlock(page, "He knocks three times.", 2);
  await openTab(page, "Setting");
  await expect(panel(page).getByLabel(/Background summary of the world/)).toBeDisabled();
  await openTab(page, "Novel");

  await panel(page).getByRole("button", { name: "Restart chapter" }).click();
  const dialog = page.getByRole("dialog", { name: "Restart chapter 1?" });
  await expect(dialog).toContainText("Every block of this chapter will be deleted");
  await dialog.getByRole("button", { name: "Delete the blocks" }).click();

  await expect(panel(page).getByRole("button", { name: "Start chapter 1" })).toBeVisible();
  await expect(blocks(page)).toHaveCount(0);
  // Chapter 1 with no blocks is a story that has not started: the setting and its language are open again.
  await openTab(page, "Setting");
  await expect(panel(page).getByLabel(/Background summary of the world/)).toBeEnabled();
  await expect(panel(page).getByLabel(/Language of the novel/)).toBeEnabled();
});

test("E2E-76: Reopen chapter makes a finished chapter the draft again, deletes the later ones and undoes its character changes (spec 5.8, decision 163)", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await readyStory(page);
  await writeBlock(page, "He walks to the sect gate at dawn.", 1);
  await writeBlock(page, "He knocks three times.", 2);
  await finishChapter(page, 1);
  await writeBlockOf(page, 2, "He trains at dawn.", 1);
  await finishChapter(page, 2);
  await writeBlockOf(page, 3, "He leaves the mountain.", 1);
  // Chapter 1's review added Elder Wu.
  await openTab(page, "Characters");
  await expect(panel(page).getByRole("button", { name: /Elder Wu/ })).toBeVisible();
  await openTab(page, "Novel");

  await chapterNav(page).getByRole("button", { name: /Mock chapter 1/ }).click();
  await panel(page).getByRole("button", { name: "Reopen chapter" }).click();
  const dialog = page.getByRole("dialog", { name: "Reopen chapter 1?" });
  // The confirmation names everything that is lost.
  await expect(dialog).toContainText("The chapter after it will be deleted for good.");
  await expect(dialog).toContainText("The chapter you are writing now will be deleted too.");
  await expect(dialog).toContainText("characters added since are removed");
  await expect(dialog).toContainText("This cannot be undone.");
  await dialog.getByRole("button", { name: "Reopen chapter 1" }).click();

  // Chapter 1 is the chapter in progress again, with both of its blocks.
  await expect(panel(page).getByRole("heading", { level: 2, name: "Chapter 1" })).toBeVisible();
  await expect(blocks(page)).toHaveCount(2);
  await expect(blocks(page).nth(1)).toContainText("Direction followed: He knocks three times.");
  await expect(chapterNav(page).getByRole("button", { name: /Mock chapter/ })).toHaveCount(0);
  await expect(page.getByText("0 chapters")).toBeVisible();
  // The character the review added is gone, and the setting is locked as in any chapter in progress.
  await openTab(page, "Characters");
  await expect(panel(page).getByRole("button", { name: /Lin Feng/ })).toBeVisible();
  await expect(panel(page).getByRole("button", { name: /Elder Wu/ })).toHaveCount(0);
  await openTab(page, "Setting");
  await expect(panel(page).getByLabel(/Background summary of the world/)).toBeDisabled();

  // From here the user rewinds to the turning point and takes another way.
  await openTab(page, "Novel");
  await panel(page).getByRole("button", { name: "Rewind to here: block 1" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Rewind", exact: true }).click();
  await writeBlock(page, "He walks away from the gate.", 2);
  await expect(blocks(page).nth(1)).toContainText("Direction followed: He walks away from the gate.");
  await finishChapter(page, 1);
});

/** The story's folder in the browser preview's storage, and a way to change its files as an older app would have left them. */
async function storyFiles(page: Page, change: (id: string) => { remove?: string[]; write?: Record<string, string> }) {
  const id = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => /^ang-file:stories\/[^/]+\/story\.json$/.test(k));
    return key!.split("/")[1];
  });
  const { remove = [], write = {} } = change(id);
  await page.evaluate(
    ({ remove, write }) => {
      for (const key of Object.keys(localStorage)) {
        if (remove.some((path) => key === `ang-file:${path}` || key.startsWith(`ang-file:${path}/`))) localStorage.removeItem(key);
      }
      for (const [path, text] of Object.entries(write)) localStorage.setItem(`ang-file:${path}`, text);
    },
    { remove, write },
  );
}

test("E2E-77: a chapter finished before phase 9 has no Reopen button and says why (spec 5.8)", async ({ page }) => {
  await readyStory(page);
  await writeBlock(page, "He walks to the sect gate at dawn.", 1);
  await finishChapter(page, 1);
  await storyFiles(page, (id) => ({ remove: [`stories/${id}/chapters/001/before`, `stories/${id}/chapters/001/blocks.json`] }));

  await chapterNav(page).getByRole("button", { name: /Mock chapter 1/ }).click();
  await expect(panel(page).getByText(/^This chapter was finished before chapters could be reopened/)).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "Reopen chapter" })).toHaveCount(0);
});

test("E2E-78: a reopen that stopped part-way is finished when the story is opened again (spec 5.8)", async ({ page }) => {
  await readyStory(page);
  await writeBlock(page, "He walks to the sect gate at dawn.", 1);
  await finishChapter(page, 1);
  // As if the app had closed right after the user confirmed.
  await storyFiles(page, (id) => ({ write: { [`stories/${id}/reopen.json`]: JSON.stringify({ chapter: 1 }) } }));

  await page.reload();
  await page.getByRole("button", { name: /^Open Azure Peaks/ }).click();
  await expect(panel(page).getByRole("heading", { level: 2, name: "Chapter 1" })).toBeVisible();
  await expect(blocks(page)).toHaveCount(1);
  await expect(chapterNav(page).getByRole("button", { name: /Mock chapter/ })).toHaveCount(0);
});

/**
 * Phase 9, group D: Randomize in parts and a new story from an existing one
 * (spec 7.1, 8, 15; decisions 165–167). The mock AI's "Write the rest to match"
 * answer fills every field it is asked for and echoes the traits it was sent.
 */
test("E2E-79: Randomize mood changes the tone and difficulty only; Randomize world changes the world only (spec 8, decision 166)", async ({ page }) => {
  await openApp(page);
  await createStory(page, "Two Dice");
  await openTab(page, "Setting");
  const background = panel(page).getByLabel(/Background summary of the world/);
  const sects = panel(page).getByLabel(/Major sects and factions/);
  const mood = async () =>
    page.evaluate(() => {
      const panel = document.querySelector('[role="tabpanel"]:not([hidden])')!;
      const checked = [...panel.querySelectorAll<HTMLInputElement>("input:checked")].map((i) => i.closest("fieldset")?.querySelector("legend")?.textContent + "=" + (i.parentElement?.textContent ?? ""));
      const ranges = [...panel.querySelectorAll<HTMLInputElement>("input[type=range]")].map((i) => i.value);
      return JSON.stringify([checked, ranges]);
    });

  const world = await background.inputValue();
  const sectsBefore = await sects.inputValue();
  let before = await mood();
  for (let i = 0; i < 5; i++) {
    await panel(page).getByRole("button", { name: "Randomize mood" }).click();
    await expect.poll(mood).not.toBe(before);
    before = await mood();
    await expect(background).toHaveValue(world);
    await expect(sects).toHaveValue(sectsBefore);
  }

  const moodNow = await mood();
  await panel(page).getByRole("button", { name: "Randomize world" }).click();
  await expect(background).not.toHaveValue(world);
  await expect(sects).not.toHaveValue(sectsBefore);
  expect(await mood()).toBe(moodNow);

  await panel(page).getByRole("button", { name: "Save setting" }).click();
  await expect(panel(page).getByText("Setting saved.")).toBeVisible();
});

test("E2E-80: Randomize character gives a different character each time, and Write the rest to match fills the texts from the rolled values (spec 7.1, decision 167)", async ({
  page,
}) => {
  await openApp(page);
  // A key of its own, so the request read back below is this test's and not one from a test running beside it.
  await setUpMockAi(page, "sk-test-valid~write-rest");
  await createStory(page, "Many Faces");
  await saveSetting(page);
  await startCharacter(page, true);
  const form = panel(page);
  const name = form.getByLabel(/^Name/);
  const traits = form.getByLabel(/^Personality traits/);
  const goals = form.getByLabel(/^Goals and fears/);
  const typedGoals = "Typed by hand.";
  await goals.fill(typedGoals);

  // Ten rolls give ten different characters; texts stay as typed.
  const seen = new Set<string>();
  for (let i = 0; i < 10; i++) {
    await form.getByRole("button", { name: "Randomize character" }).click();
    seen.add(`${await name.inputValue()}|${await traits.inputValue()}|${await form.getByLabel(/^Age/).inputValue()}`);
  }
  expect(seen.size).toBe(10);
  await expect(goals).toHaveValue(typedGoals);
  expect((await traits.inputValue()).split("\n").filter(Boolean)).toHaveLength(3);

  // The dice on traits alone changes only the traits.
  const nameNow = await name.inputValue();
  const traitsNow = await traits.inputValue();
  await form.getByRole("button", { name: "Random traits" }).click();
  await expect(traits).not.toHaveValue(traitsNow);
  await expect(name).toHaveValue(nameNow);

  // The AI writes the texts around the rolled traits; nothing is saved until the user saves.
  const rolled = (await traits.inputValue()).split("\n").filter(Boolean).join(", ");
  await form.getByRole("button", { name: "Write the rest to match" }).click();
  await expect(form.getByText(/^Written to match\. Check the texts, then save the character\. Tokens used: 1,200 in · 300 out tokens/)).toBeVisible();
  await expect(goals).toHaveValue(new RegExp(`^Mock goals and fears \\d+, shaped by: ${rolled}$`));
  await expect(form.getByLabel(/^Special ability/)).toHaveValue(/^Mock special ability/);
  await expect(form.getByLabel("Background summary")).toHaveValue(new RegExp(`A life shaped by being ${rolled}\\.$`));
  // The prompt carried the hand-typed text as something to write differently from.
  const sent = await (await page.request.get(`${MOCK_AI}/_last-request`, { headers: { Authorization: "Bearer sk-test-valid~write-rest" } })).json();
  expect(sent.messages[1].content).toContain(`- goals_and_fears: ${typedGoals}`);

  await form.getByRole("button", { name: "Create character" }).click();
  await expect(form.getByRole("button", { name: /Main character/ })).toBeVisible();
});

test("E2E-81: New story from this one copies the setting and the ticked characters, with no chapters, and leaves the old story as it was (spec 15, decision 165)", async ({
  page,
}) => {
  await readyStory(page);
  await writeBlock(page, "He walks to the sect gate at dawn.", 1);
  await finishChapter(page, 1);
  await openTab(page, "Setting");
  const world = await panel(page).getByLabel(/Background summary of the world/).inputValue();

  // Back to the shelf, then the book's menu.
  await page.getByRole("button", { name: "Stories", exact: true }).click();
  await page.getByRole("button", { name: "More for Azure Peaks", exact: true }).click();
  await page.getByRole("menuitem", { name: "New story from this one" }).click();
  const dialog = page.getByRole("dialog", { name: "New story from Azure Peaks" });
  await expect(dialog.getByRole("checkbox", { name: /Lin Feng/ })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: /Lin Feng/ })).toBeDisabled();
  // Elder Wu, added in chapter 1's review, is ticked; untick him.
  await dialog.getByRole("checkbox", { name: /Elder Wu/ }).uncheck();
  await expect(dialog.getByRole("button", { name: "Create story" })).toBeDisabled();
  await dialog.getByLabel("Title of the new story").fill("Azure Peaks Again");
  await dialog.getByRole("button", { name: "Create story" }).click();

  // The new story opens, with the same world, only Lin Feng, and no chapters.
  await expect(page.getByRole("heading", { level: 1, name: "Azure Peaks Again" })).toBeVisible();
  await expect(page.getByText("0 chapters")).toBeVisible();
  await openTab(page, "Setting");
  await expect(panel(page).getByLabel(/Background summary of the world/)).toHaveValue(world);
  await expect(panel(page).getByLabel("Language of the novel")).toBeEnabled();
  await openTab(page, "Characters");
  await expect(panel(page).getByRole("button", { name: /Lin Feng/ })).toBeVisible();
  await expect(panel(page).getByRole("button", { name: /Elder Wu/ })).toHaveCount(0);
  await openTab(page, "Novel");
  await expect(panel(page).getByRole("button", { name: "Start chapter 1" })).toBeVisible();

  // The old story is as it was.
  await page.getByRole("button", { name: "Stories", exact: true }).click();
  await page.getByRole("button", { name: /^Open Azure Peaks \(/ }).click();
  await expect(page.getByText("1 chapter", { exact: true })).toBeVisible();
  await openTab(page, "Characters");
  await expect(panel(page).getByRole("button", { name: /Elder Wu/ })).toBeVisible();
});

/**
 * Fixes from hands-on testing of phase 9 (decision 172).
 */
test("E2E-82: Regenerate block leaves the direction box as it is, so a direction a rewind brought back is not lost (spec 5.2, decision 172)", async ({
  page,
}) => {
  await readyStory(page);
  await writeBlock(page, "He walks to the sect gate at dawn.", 1);
  await writeBlock(page, "He knocks three times.", 2);
  await panel(page).getByRole("button", { name: "Rewind to here: block 1" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Rewind", exact: true }).click();
  const direction = panel(page).getByLabel("Your direction for the next block");
  await expect(direction).toHaveValue("He knocks three times.");

  const first = await blocks(page).first().innerText();
  await panel(page).getByRole("button", { name: "Regenerate block" }).click();
  // The mock numbers its blocks, so a new version has another text.
  await expect.poll(() => blocks(page).first().innerText()).not.toBe(first);
  await expect(panel(page).getByRole("button", { name: "Stop" })).toHaveCount(0);
  await expect(blocks(page)).toHaveCount(1);
  await expect(direction).toHaveValue("He knocks three times.");

  // Sending it still empties the box.
  await panel(page).getByRole("button", { name: "Write next block" }).click();
  await waitForBlock(page, 2);
  await expect(direction).toHaveValue("");
});

test("E2E-83: a mistyped price is called that, a comma is a decimal point, and the End Chapter question names Reopen (spec 9, decision 172)", async ({
  page,
}) => {
  await readyStory(page);
  await writeBlock(page, "He walks to the sect gate at dawn.", 1);

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await typePrices(page, "abc", "10");
  await expect(page.getByText(/^That is not a price./)).toBeVisible();
  await expect(page.getByText(/^Price not known/)).toHaveCount(0);

  await typePrices(page, "0,5", "10");
  await expect(page.getByText(/^That is not a price./)).toHaveCount(0);
  await expect(priceField(page, "Input")).toHaveValue("0.5");
  await expect(page.getByText(/^Used to show what a story costs next to its tokens/)).toBeVisible();

  // 1,200 in at 0.5 and 300 out at 10 dollars per million: $0.0036, rounded up.
  await page.getByRole("button", { name: "Stories", exact: true }).click();
  await expect(blocks(page).first()).toContainText("1,200 in · 300 out tokens · ≈ $0.004");

  await panel(page).getByRole("button", { name: "End Chapter" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("To change the chapter later you have to reopen it");
  await expect(dialog).not.toContainText("can no longer be changed");
});
