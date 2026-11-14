import { afterEach, describe, expect, it, vi } from "vitest";
import { BLOCK, END_CHAPTER, readyStory, stubAi } from "../test/fixtures";
import { chapterDir, listChapters, loadStoryContext, readStorySummary, readUsedScenes } from "./chapters";
import { listCharacters, newCharacter, saveCharacter } from "./characters";
import { Draft, draftPath, emptyDraft, loadDraft, saveDraft } from "./draft";
import { acceptEpilogue, approveAll, endChapter, endStory, finishChapter, loadNovelState } from "./endChapter";
import { chapterCanReopen, finishReopen, reopenChapter, restartChapter, rewindChapter } from "./goBack";
import { writeBlock } from "./novel";
import { blockPicturePath } from "./pictures";
import { hasStarted, isSettingLocked, loadNotes, loadSetting, saveNotes, saveSetting } from "./setting";
import { store } from "./storage";
import { getStory, Story, storyDir } from "./stories";
import { getStoryType } from "./storyTypes";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/**
 * An AI whose End Chapter answer differs per call, so a restored summary and
 * scenes list can be told from a later one.
 */
function stubStoryAi() {
  let ended = 0;
  return stubAi((kind) => {
    if (kind === "epilogue") return "Years later, the bell still rang.";
    if (kind !== "end-chapter") return BLOCK;
    ended += 1;
    return JSON.stringify({
      ...END_CHAPTER,
      title: `Title ${ended}`,
      story_summary: `The story after ${ended} chapters.`,
      scenes: Array.from({ length: ended }, (_, i) => `Scene of chapter ${i + 1}`),
    });
  });
}

async function writeBlocks(story: Story, count: number) {
  let draft = await loadDraft(story);
  for (let i = 0; i < count; i++) draft = await writeBlock({ story, draft, direction: `Step ${i}` });
  return draft;
}

/** Writes a chapter of `blocks` blocks, ends it, approves every proposal and finishes it. */
async function writeChapter(story: Story, blocks = 2): Promise<Story> {
  const draft = await writeBlocks(story, blocks);
  await endChapter(story, draft);
  await approveAll(await getStory(story.id), draft.chapter);
  return finishChapter(await getStory(story.id), draft.chapter);
}

/** Everything a reopen must put back, as plain data to compare. */
async function storyFiles(story: Story) {
  const { characters } = await listCharacters(story);
  return {
    setting: await loadSetting(story),
    characters: characters.map((c) => ({ id: c.id, isMain: c.isMain, values: c.values, background: c.background })),
    summary: await readStorySummary(story.id),
    scenes: await readUsedScenes(story.id),
  };
}

const reopenMark = (story: Story) => `${storyDir(story.id)}/reopen.json`;
const directions = (draft: Draft) => draft.blocks.map((b) => b.direction);

describe("rewind inside the chapter in progress (spec 5.8, decision 162)", () => {
  it("drops the blocks after the chosen one, keeps the chapter's tokens, and hands back the first dropped direction", async () => {
    stubStoryAi();
    const story = await readyStory();
    const draft = await writeBlocks(story, 4);
    const spent = draft.tokens;

    const result = await rewindChapter(story, draft, 1);
    expect(directions(result.draft)).toEqual(["Step 0", "Step 1"]);
    expect(result.direction).toBe("Step 2");
    // The tokens of the dropped blocks were spent (spec 6.6).
    expect(result.draft.tokens).toEqual(spent);
    expect(spent?.input).toBeGreaterThan(0);
    expect(await loadDraft(story)).toEqual(result.draft);
    expect(await isSettingLocked(story.id)).toBe(true);

    // The block it went back to is the latest again: it can be regenerated, and the chapter written on.
    const regenerated = await writeBlock({ story, draft: result.draft, regenerate: { hint: "" } });
    expect(regenerated.blocks.at(-1)?.versions).toHaveLength(2);
    expect(directions(await writeBlock({ story, draft: regenerated, direction: "Another way" }))).toEqual(["Step 0", "Step 1", "Another way"]);
  });

  it("refuses the latest block, a place that is not a block, and the epilogue", async () => {
    stubStoryAi();
    const story = await readyStory();
    const draft = await writeBlocks(story, 2);
    for (const index of [1, 2, -1, 0.5]) {
      await expect(rewindChapter(story, draft, index), String(index)).rejects.toThrow("There is no earlier block there to rewind to.");
    }
    await expect(rewindChapter(story, { ...draft, epilogue: true }, 0)).rejects.toThrow("The epilogue is one block");
    expect(directions(await loadDraft(story))).toEqual(["Step 0", "Step 1"]);
  });

  it("refuses a page that shows an older chapter than the one on disk, and a chapter that has ended (decision 91)", async () => {
    stubStoryAi();
    const story = await readyStory();
    const older = await writeBlocks(story, 2);
    const newer = await writeBlock({ story, draft: older, direction: "Step 2" });
    await expect(rewindChapter(story, older, 0)).rejects.toThrow("This chapter has changed since this page was opened.");
    await expect(restartChapter(story, older)).rejects.toThrow("This chapter has changed since this page was opened.");
    expect((await loadDraft(story)).blocks).toHaveLength(3);

    await endChapter(story, newer);
    await expect(rewindChapter(story, newer, 0)).rejects.toThrow("Chapter 1 has ended");
    await expect(restartChapter(story, newer)).rejects.toThrow("Chapter 1 has ended");
  });

  it("deletes the pictures of the dropped blocks, every version's, and keeps the others", async () => {
    stubStoryAi();
    const story = await readyStory();
    let draft = await writeBlocks(story, 2);
    draft = await writeBlock({ story, draft, regenerate: { hint: "" } });
    const kept = blockPicturePath(story.id, draft.blocks[0].versions[0]);
    const dropped = draft.blocks[1].versions.map((v) => blockPicturePath(story.id, v));
    for (const path of [kept, ...dropped]) await store.writeBytes(path, new Uint8Array([1, 2, 3]));

    await rewindChapter(story, draft, 0);
    expect(await store.exists(kept)).toBe(true);
    for (const path of dropped) expect(await store.exists(path), path).toBe(false);
  });

  it("forgets an ending marked for a death that the rewind removed", async () => {
    stubStoryAi();
    const story = await readyStory();
    const draft = await writeBlocks(story, 2);
    await saveDraft(story.id, { ...draft, ending: "death" });
    const { draft: next } = await rewindChapter(story, { ...draft, ending: "death" }, 0);
    expect("ending" in next).toBe(false);
    expect("ending" in (await loadDraft(story))).toBe(false);
  });
});

describe("restart the chapter (spec 5.8, decision 162)", () => {
  it("drops every block, keeps the tokens, and unlocks the setting; chapter 1 is not started again", async () => {
    stubStoryAi();
    const story = await readyStory();
    const draft = await writeBlocks(story, 3);
    expect(await hasStarted(story)).toBe(true);

    const next = await restartChapter(story, draft);
    expect(next).toEqual({ chapter: 1, blocks: [], tokens: draft.tokens });
    expect(await loadDraft(story)).toEqual(next);
    expect(await isSettingLocked(story.id)).toBe(false);
    // Spec 8: the language and Randomize world are offered again.
    expect(await hasStarted(await getStory(story.id))).toBe(false);
    expect(await loadNovelState(await getStory(story.id))).toEqual({ kind: "writing", draft: next });

    // The chapter can be written again, and the tokens go on counting from where they were.
    const again = await writeBlock({ story, draft: next, direction: "A new start" });
    expect(directions(again)).toEqual(["A new start"]);
    expect(again.tokens!.input).toBeGreaterThan(draft.tokens!.input);
  });

  it("a later chapter stays started after a restart", async () => {
    stubStoryAi();
    const story = await writeChapter(await readyStory());
    const draft = await writeBlocks(story, 2);
    await restartChapter(story, draft);
    expect(await hasStarted(await getStory(story.id))).toBe(true);
    expect((await listChapters(story.id)).map((c) => c.number)).toEqual([1]);
  });
});

describe("what End Chapter saves for a reopen (spec 3, 5.4, decision 163)", () => {
  it("copies the story's files to before/ when End Chapter starts, before the review changes them", async () => {
    stubStoryAi();
    const story = await readyStory();
    const before = await storyFiles(story);
    const draft = await writeBlocks(story, 2);
    await endChapter(story, draft);

    const dir = `${chapterDir(story.id, 1)}/before`;
    expect(await store.exists(`${dir}/before.json`)).toBe(true);
    expect(await store.readText(`${dir}/setting.md`)).toBe(await store.readText(`${storyDir(story.id)}/setting.md`));
    expect((await store.list(`${dir}/characters`)).map((e) => e.name)).toEqual([`${before.characters[0].id}.md`]);
    // Chapter 1 had no summary or scenes yet, so there is none to copy.
    expect(await store.exists(`${dir}/summary.md`)).toBe(false);
    expect(await store.exists(`${dir}/scenes.md`)).toBe(false);
    // Not reopenable until it is finished: its blocks are still the draft.
    expect(await chapterCanReopen(story.id, 1)).toBe(false);

    // Approving changes the character files, not the copy.
    const copy = await store.readText(`${dir}/characters/${before.characters[0].id}.md`);
    await approveAll(await getStory(story.id), 1);
    expect(await store.readText(`${dir}/characters/${before.characters[0].id}.md`)).toBe(copy);
    expect((await storyFiles(story)).characters).not.toEqual(before.characters);
  });

  it("saves the blocks with their chosen versions and the chapter's tokens when the chapter is finished", async () => {
    stubStoryAi();
    const story = await readyStory();
    let draft = await writeBlocks(story, 2);
    draft = await writeBlock({ story, draft, regenerate: { hint: "shorter" } });
    await endChapter(story, draft);
    await approveAll(await getStory(story.id), 1);
    await finishChapter(await getStory(story.id), 1);

    const saved = JSON.parse(await store.readText(`${chapterDir(story.id, 1)}/blocks.json`)) as Draft;
    expect(saved.chapter).toBe(1);
    expect(directions(saved)).toEqual(["Step 0", "Step 1"]);
    expect(saved.blocks.map((b) => [b.versions.length, b.chosen])).toEqual([
      [1, 0],
      [1, 0],
    ]);
    expect(saved.blocks[1].versions[0].hint).toBe("shorter");
    expect(saved.tokens).toEqual(draft.tokens);
    expect(await chapterCanReopen(story.id, 1)).toBe(true);
  });

  it("a second chapter's copy holds the summary and scenes as the first left them", async () => {
    stubStoryAi();
    const story = await writeChapter(await writeChapter(await readyStory()));
    const dir = `${chapterDir(story.id, 2)}/before`;
    expect((await store.readText(`${dir}/summary.md`)).trim()).toBe("The story after 1 chapters.");
    expect(await store.readText(`${dir}/scenes.md`)).toBe("- Scene of chapter 1\n");
    expect(await readStorySummary(story.id)).toBe("The story after 2 chapters.");
  });
});

describe("reopen a finished chapter (spec 5.8, decision 163)", () => {
  /** Three finished chapters and a fourth in progress. Returns the files as they were when chapter 2 ended. */
  async function longStory() {
    stubStoryAi();
    let story = await writeChapter(await readyStory());
    await saveNotes(story.id, ["Pinned before chapter 2."]);
    // Typed by hand during chapter 2: part of the story as chapter 2's End Chapter found it.
    const setting = await loadSetting(story);
    story = await saveSetting(story, { ...setting, background: "A world changed between chapters 1 and 2." });
    const draft = await writeBlocks(story, 3);
    const atEnd = await storyFiles(story);
    await endChapter(story, draft);
    await approveAll(await getStory(story.id), 2);
    story = await finishChapter(await getStory(story.id), 2);

    // After chapter 2: a character added by hand, a note, and another chapter.
    const type = getStoryType(story.type);
    const mei = newCharacter(type, false);
    await saveCharacter(story, { ...mei, values: { ...mei.values, name: "Su Mei" } });
    await saveNotes(story.id, ["Pinned after chapter 2."]);
    story = await writeChapter(story);
    await writeBlocks(story, 1);
    return { story: await getStory(story.id), atEnd };
  }

  it("puts the story's files back, makes the chapter the draft again and deletes it and the later chapters", async () => {
    const { story, atEnd } = await longStory();
    expect(story.chapterCount).toBe(3);
    expect((await storyFiles(story)).characters.some((c) => c.values.name === "Su Mei")).toBe(true);

    const reopened = await reopenChapter(story, 2);
    expect(reopened).toMatchObject({ chapterCount: 1, status: "active" });
    expect("ending" in reopened).toBe(false);
    expect((await listChapters(story.id)).map((c) => c.number)).toEqual([1]);
    expect(await store.exists(chapterDir(story.id, 2))).toBe(false);
    expect(await store.exists(chapterDir(story.id, 3))).toBe(false);

    // The setting, characters, summary and scenes are as chapter 2's End Chapter found them.
    expect(await storyFiles(reopened)).toEqual(atEnd);
    expect(atEnd.summary).toBe("The story after 1 chapters.");
    expect(atEnd.scenes).toEqual(["Scene of chapter 1"]);
    expect(atEnd.setting.background).toBe("A world changed between chapters 1 and 2.");
    // Pinned notes are the user's alone and stay as they are now.
    expect(await loadNotes(story.id)).toEqual(["Pinned after chapter 2."]);

    // Chapter 2 is the chapter in progress, with all three of its blocks; chapter 4's block is gone.
    const draft = await loadDraft(reopened);
    expect(draft.chapter).toBe(2);
    expect(directions(draft)).toEqual(["Step 0", "Step 1", "Step 2"]);
    expect(await loadNovelState(reopened)).toEqual({ kind: "writing", draft });
    expect(await store.exists(reopenMark(story))).toBe(false);

    // The next block is written with the story as it was: one chapter behind it.
    const context = await loadStoryContext(story.id, 2);
    expect(context.chapterSummaries).toHaveLength(1);
    expect(context.storySummary).toBe("The story after 1 chapters.");

    // From here the user can rewind to a turning point and end the chapter again.
    const { draft: rewound } = await rewindChapter(reopened, draft, 0);
    const again = await writeBlock({ story: reopened, draft: rewound, direction: "A different turn" });
    await endChapter(reopened, again);
    expect((await listChapters(story.id)).map((c) => c.number)).toEqual([1, 2]);
  });

  it("reopening chapter 1 leaves no summary and no scenes, as before the story began", async () => {
    stubStoryAi();
    const story = await writeChapter(await writeChapter(await readyStory()));
    const reopened = await reopenChapter(story, 1);
    expect(reopened.chapterCount).toBe(0);
    expect(await listChapters(story.id)).toEqual([]);
    expect(await readStorySummary(story.id)).toBe("");
    expect(await readUsedScenes(story.id)).toEqual([]);
    expect(await store.exists(`${storyDir(story.id)}/summary.md`)).toBe(false);
    // Only the main character is left: the one End Chapter proposed is gone again.
    expect((await storyFiles(reopened)).characters.map((c) => c.isMain)).toEqual([true]);
    expect((await loadDraft(reopened)).chapter).toBe(1);
  });

  it("refuses a chapter finished before phase 9, and changes nothing; a later chapter can still be reopened", async () => {
    stubStoryAi();
    const story = await writeChapter(await writeChapter(await readyStory()));
    // As a chapter ended by an older version of the app: no before/ and no blocks.json.
    await store.remove(`${chapterDir(story.id, 1)}/before`);
    await store.remove(`${chapterDir(story.id, 1)}/blocks.json`);
    const untouched = await storyFiles(story);

    expect(await chapterCanReopen(story.id, 1)).toBe(false);
    await expect(reopenChapter(story, 1)).rejects.toThrow("Chapter 1 cannot be reopened: it was finished before that was possible.");
    expect(await storyFiles(story)).toEqual(untouched);
    expect((await listChapters(story.id)).map((c) => c.number)).toEqual([1, 2]);
    expect(await store.exists(reopenMark(story))).toBe(false);

    expect(await chapterCanReopen(story.id, 2)).toBe(true);
    expect((await reopenChapter(story, 2)).chapterCount).toBe(1);
  });

  it("a before/ copy that never got its mark is not restored from", async () => {
    stubStoryAi();
    const story = await writeChapter(await readyStory());
    await store.remove(`${chapterDir(story.id, 1)}/before/before.json`);
    expect(await chapterCanReopen(story.id, 1)).toBe(false);
    await expect(reopenChapter(story, 1)).rejects.toThrow("cannot be reopened");
  });

  it("brings the Rich pictures back under the blocks they belong to", async () => {
    stubStoryAi();
    const story = await readyStory();
    const draft = await writeBlocks(story, 2);
    // Only the second block has a picture.
    const picture = blockPicturePath(story.id, draft.blocks[1].versions[0]);
    await store.writeBytes(picture, new Uint8Array([7, 8, 9]));
    await endChapter(story, draft);
    await approveAll(await getStory(story.id), 1);
    await finishChapter(await getStory(story.id), 1);
    expect(await store.exists(picture)).toBe(false);

    await reopenChapter(await getStory(story.id), 1);
    expect([...(await store.readBytes(picture))]).toEqual([7, 8, 9]);
    const first = blockPicturePath(story.id, (await loadDraft(story)).blocks[0].versions[0]);
    expect(await store.exists(first)).toBe(false);
  });

  it("reopens a completed story: the epilogue goes back to the epilogue step, an earlier chapter clears the ending", async () => {
    stubStoryAi();
    let story = await writeChapter(await readyStory());
    story = await endStory(story, emptyDraft(story));
    const epilogue = await writeBlock({ story, draft: emptyDraft(story), direction: "" });
    story = await acceptEpilogue(story, epilogue);
    expect(story).toMatchObject({ status: "completed", chapterCount: 2, ending: "choice" });
    expect(await chapterCanReopen(story.id, 2)).toBe(true);

    // The epilogue: back to the epilogue step, with its text as the draft.
    story = await reopenChapter(story, 2);
    expect(story).toMatchObject({ status: "active", chapterCount: 1, ending: "choice" });
    const draft = await loadDraft(story);
    expect(draft).toMatchObject({ chapter: 2, epilogue: true });
    expect(draft.blocks).toHaveLength(1);
    expect((await listChapters(story.id)).map((c) => c.number)).toEqual([1]);

    // Accept it again, then reopen chapter 1: the story is simply in progress, with no ending.
    story = await acceptEpilogue(story, draft);
    expect(story.status).toBe("completed");
    story = await reopenChapter(story, 1);
    expect(story).toMatchObject({ status: "active", chapterCount: 0 });
    expect("ending" in story).toBe(false);
    expect("epilogue" in (await loadDraft(story))).toBe(false);
    expect(await listChapters(story.id)).toEqual([]);
  });
});

describe("a reopen that stopped part-way is finished when the story opens (spec 5.8)", () => {
  async function twoChapters() {
    stubStoryAi();
    const story = await writeChapter(await writeChapter(await readyStory()));
    return story;
  }

  it("does nothing when no reopen was started", async () => {
    const story = await twoChapters();
    expect(await finishReopen(story.id)).toBeNull();
    expect((await getStory(story.id)).chapterCount).toBe(2);
  });

  it("finishes one that had only just begun", async () => {
    const story = await twoChapters();
    await store.writeText(reopenMark(story), JSON.stringify({ chapter: 2 }));
    const finished = await finishReopen(story.id);
    expect(finished?.chapterCount).toBe(1);
    expect((await listChapters(story.id)).map((c) => c.number)).toEqual([1]);
    expect((await loadDraft(finished!)).chapter).toBe(2);
    expect(await readStorySummary(story.id)).toBe("The story after 1 chapters.");
    expect(await store.exists(reopenMark(story))).toBe(false);
  });

  it("finishes one that failed while deleting the old chapters, without restoring a second time", async () => {
    const story = await twoChapters();
    const remove = store.remove.bind(store);
    const failing = vi.spyOn(store, "remove").mockImplementation(async (path) => {
      if (path === chapterDir(story.id, 2)) throw new Error("The folder is in use.");
      return remove(path);
    });
    await expect(reopenChapter(story, 2)).rejects.toThrow("The folder is in use.");
    failing.mockRestore();

    // The story's files and the draft are back; only the old chapter folder is left.
    expect(JSON.parse(await store.readText(reopenMark(story)))).toEqual({ chapter: 2, restored: true });
    expect((await getStory(story.id)).chapterCount).toBe(1);
    expect(await store.exists(chapterDir(story.id, 2))).toBe(true);

    // Whatever changed since must not be put back again from a folder that may be half deleted.
    await store.writeText(`${storyDir(story.id)}/summary.md`, "Edited after the failure.\n");
    const finished = await finishReopen(story.id);
    expect(finished?.chapterCount).toBe(1);
    expect(await store.exists(chapterDir(story.id, 2))).toBe(false);
    expect(await readStorySummary(story.id)).toBe("Edited after the failure.");
    expect(await store.exists(reopenMark(story))).toBe(false);
    expect((await loadNovelState(finished!)).kind).toBe("writing");
  });

  it("finishes one that failed while restoring, from the start", async () => {
    const story = await twoChapters();
    const write = store.writeText.bind(store);
    const failing = vi.spyOn(store, "writeText").mockImplementation(async (path, content) => {
      if (path === draftPath(story.id)) throw new Error("The disk is full.");
      return write(path, content);
    });
    await expect(reopenChapter(story, 2)).rejects.toThrow("The disk is full.");
    failing.mockRestore();
    expect(JSON.parse(await store.readText(reopenMark(story)))).toEqual({ chapter: 2 });
    // Nothing was deleted, so the copies it restores from are whole.
    expect(await chapterCanReopen(story.id, 2)).toBe(true);

    const finished = await finishReopen(story.id);
    expect(finished?.chapterCount).toBe(1);
    expect((await loadDraft(finished!)).blocks).toHaveLength(2);
    expect((await listChapters(story.id)).map((c) => c.number)).toEqual([1]);
  });

  it("drops a mark it cannot act on, and leaves the story as it is", async () => {
    const story = await twoChapters();
    for (const mark of ["{ not json", JSON.stringify({ chapter: "two" }), JSON.stringify({ chapter: 7 })]) {
      await store.writeText(reopenMark(story), mark);
      expect(await finishReopen(story.id), mark).toBeNull();
      expect(await store.exists(reopenMark(story)), mark).toBe(false);
      expect((await listChapters(story.id)).map((c) => c.number)).toEqual([1, 2]);
    }
  });
});
