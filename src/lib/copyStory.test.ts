import { afterEach, describe, expect, it, vi } from "vitest";
import { BLOCK, END_CHAPTER, readyStory, stubAi } from "../test/fixtures";
import { listChapters, readStorySummary, readUsedScenes } from "./chapters";
import { listCharacters, newCharacter, saveCharacter } from "./characters";
import { copyChoices, copyStory } from "./copyStory";
import { loadDraft } from "./draft";
import { approveAll, endChapter, finishChapter } from "./endChapter";
import { writeBlock } from "./novel";
import { hasStarted, loadNotes, loadSetting, saveNotes, saveSetting } from "./setting";
import { store } from "./storage";
import { getStory, listStories, Story, storyDir } from "./stories";
import { getStoryType } from "./storyTypes";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A story with a finished chapter, notes, an edited setting, a friend and a dead rival. */
async function livedInStory(): Promise<Story> {
  stubAi((kind) => (kind === "end-chapter" ? JSON.stringify(END_CHAPTER) : BLOCK));
  let story = await readyStory();
  const setting = await loadSetting(story);
  story = await saveSetting(story, { ...setting, background: "A world worth keeping." });
  await saveNotes(story.id, ["The gate opens at dawn."]);
  const type = getStoryType(story.type);
  await saveCharacter(story, { ...newCharacter(type, false), values: { ...newCharacter(type, false).values, name: "Su Mei" } });
  await saveCharacter(story, {
    ...newCharacter(type, false),
    values: { ...newCharacter(type, false).values, name: "Old Rival", status: "Dead" },
  });
  const draft = await writeBlock({ story, draft: await loadDraft(story), direction: "Go." });
  await endChapter(story, draft);
  await approveAll(await getStory(story.id), 1);
  return finishChapter(await getStory(story.id), 1);
}

describe("New story from this one (spec 15, decision 165)", () => {
  it("offers every character, the dead ones unticked and the main character fixed", async () => {
    const story = await livedInStory();
    const choices = await copyChoices(story);
    const byName = Object.fromEntries(choices.map((c) => [String(c.character.values.name), c]));
    expect(Object.values(byName).filter((c) => c.fixed).map((c) => c.character.isMain)).toEqual([true]);
    expect(byName["Su Mei"]).toMatchObject({ ticked: true, fixed: false });
    expect(byName["Old Rival"]).toMatchObject({ ticked: false, fixed: false });
    // The character the review added comes along by default too.
    expect(byName["Elder Wu"]).toMatchObject({ ticked: true });
  });

  it("copies the type, language, set, setting, notes and the ticked characters as they are now; no chapters or summaries", async () => {
    const source = await livedInStory();
    const before = await store.readText(`${storyDir(source.id)}/setting.md`);
    const { characters } = await listCharacters(source);
    const mei = characters.find((c) => c.values.name === "Su Mei")!;
    const main = characters.find((c) => c.isMain)!;

    const copy = await copyStory(source, "  A New Tale  ", [mei.id]);
    expect(copy).toMatchObject({ title: "A New Tale", type: source.type, language: source.language, setId: source.setId, chapterCount: 0, status: "active" });
    expect(copy.id).not.toBe(source.id);
    expect(await store.readText(`${storyDir(copy.id)}/setting.md`)).toBe(before);
    expect((await loadSetting(copy)).background).toBe("A world worth keeping.");
    expect(await loadNotes(copy.id)).toEqual(["The gate opens at dawn."]);

    const copied = (await listCharacters(copy)).characters;
    expect(copied.map((c) => c.values.name).sort()).toEqual([main.values.name, "Su Mei"].sort());
    // As they are now: the main character carries the chapter's approved change.
    expect(copied.find((c) => c.isMain)?.values.condition).toBe("Wounded");

    expect(await listChapters(copy.id)).toEqual([]);
    expect(await readStorySummary(copy.id)).toBe("");
    expect(await readUsedScenes(copy.id)).toEqual([]);
    expect(await store.exists(`${storyDir(copy.id)}/draft`)).toBe(false);
    expect(await hasStarted(copy)).toBe(false);
  });

  it("always takes the main character, even when it was not ticked", async () => {
    const source = await livedInStory();
    const copy = await copyStory(source, "Alone", []);
    expect((await listCharacters(copy)).characters.map((c) => c.isMain)).toEqual([true]);
  });

  it("never changes the old story", async () => {
    const source = await livedInStory();
    const snapshot = async () =>
      Object.fromEntries(
        await Promise.all(
          Object.keys(localStorage)
            .filter((k) => k.startsWith(`ang-file:${storyDir(source.id)}/`))
            .map(async (k) => [k, localStorage.getItem(k)] as const),
        ),
      );
    const before = await snapshot();
    await copyStory(source, "Copy", (await listCharacters(source)).characters.map((c) => c.id));
    expect(await snapshot()).toEqual(before);
  });

  it("needs a title, and leaves no half-made story when a copy fails", async () => {
    const source = await livedInStory();
    await expect(copyStory(source, "  ", [])).rejects.toThrow("Give the new story a title.");
    const count = (await listStories()).length;

    const read = store.readText.bind(store);
    vi.spyOn(store, "readText").mockImplementation(async (path) => {
      if (path.endsWith("notes.md")) throw new Error("The disk is busy.");
      return read(path);
    });
    await expect(copyStory(source, "Broken", [])).rejects.toThrow("The disk is busy.");
    vi.restoreAllMocks();
    expect((await listStories()).length).toBe(count);
  });
});
