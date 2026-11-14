/**
 * Going back (spec 5.8, decisions 162, 163): three ways to undo story text.
 *
 *   rewindChapter    drops the blocks after one block of the chapter in progress
 *   restartChapter   drops every block of the chapter in progress
 *   reopenChapter    makes a finished chapter the chapter in progress again, and
 *                    deletes the chapters after it
 *
 * Reopening needs two things End Chapter saves for it, in the chapter's folder:
 *
 *   before/        setting.md, characters/, the story's summary.md and scenes.md
 *                  as they were when End Chapter started, and before.json, written
 *                  last, which says the copy is complete
 *   blocks.json    the draft's blocks with their chosen versions, saved when the
 *                  chapter was finished
 *
 * A chapter finished before these existed cannot be reopened.
 *
 * Reopening changes many files, so it keeps stories/<id>/reopen.json from start
 * to end. Every step can be run again, and opening the story finishes a reopen
 * that stopped part-way (finishReopen).
 */
import { t } from "../i18n";
import { chapterDir, chapterEnded, chaptersDir } from "./chapters";
import { chosenVersion, Draft, draftPath, loadDraft, saveDraft } from "./draft";
import { removeBlockPictures, restoreBlockPictures } from "./pictures";
import { readJson, store, writeJson } from "./storage";
import { getStory, Story, storyDir } from "./stories";

// ---------- inside the chapter in progress ----------

/** Refuses a change from a page that no longer shows the chapter as it is on disk (decision 91). */
async function checkCurrent(story: Story, draft: Draft): Promise<void> {
  if (draft.epilogue) throw new Error(t("error.epilogueNoRewind"));
  if (await chapterEnded(story.id, draft.chapter)) {
    throw new Error(t("error.chapterEnded", { n: String(draft.chapter) }));
  }
  const onDisk = await loadDraft(story);
  if (onDisk.chapter !== draft.chapter || onDisk.blocks.length !== draft.blocks.length) {
    throw new Error(t("error.draftChanged"));
  }
}

/** The draft without the blocks from `keep` on. The tokens stay: they were spent (spec 6.6). */
function cut(draft: Draft, keep: number): Draft {
  const next: Draft = { ...draft, blocks: draft.blocks.slice(0, keep) };
  // An ending marked for a death that is now gone must not come back at End Chapter.
  delete next.ending;
  return next;
}

/**
 * Rewinds the chapter in progress to the block at `index`, which becomes the
 * latest one. Returns the new draft and the direction of the first dropped
 * block, for the direction box.
 */
export async function rewindChapter(story: Story, draft: Draft, index: number): Promise<{ draft: Draft; direction: string }> {
  if (!Number.isInteger(index) || index < 0 || index >= draft.blocks.length - 1) {
    throw new Error(t("error.noBlockToRewind"));
  }
  await checkCurrent(story, draft);
  const dropped = draft.blocks.slice(index + 1);
  const next = cut(draft, index + 1);
  await saveDraft(story.id, next);
  await removeBlockPictures(story.id, dropped);
  return { draft: next, direction: dropped[0].direction };
}

/** Drops every block of the chapter in progress. With none left, the setting unlocks (spec 8.1). */
export async function restartChapter(story: Story, draft: Draft): Promise<Draft> {
  await checkCurrent(story, draft);
  const next = cut(draft, 0);
  await saveDraft(story.id, next);
  await removeBlockPictures(story.id, draft.blocks);
  return next;
}

// ---------- what End Chapter saves for a later reopen ----------

const beforeDir = (storyId: string, n: number) => `${chapterDir(storyId, n)}/before`;
const beforeMark = (storyId: string, n: number) => `${beforeDir(storyId, n)}/before.json`;
const blocksPath = (storyId: string, n: number) => `${chapterDir(storyId, n)}/blocks.json`;
const charactersDir = (storyId: string) => `${storyDir(storyId)}/characters`;

/** The story's own files a chapter's review and summary can change. Pinned notes are the user's alone and never restored. */
const STATE_FILES = ["setting.md", "summary.md", "scenes.md"];

async function copyText(from: string, to: string): Promise<void> {
  await store.writeText(to, await store.readText(from));
}

/**
 * Copies the setting, the characters, the "story so far" and the used scenes
 * into the chapter's before/ folder. Called when End Chapter starts, before the
 * chapter's text is saved and before the AI call can change anything.
 */
export async function saveBefore(storyId: string, n: number): Promise<void> {
  const dir = beforeDir(storyId, n);
  await store.remove(dir);
  for (const file of STATE_FILES) {
    const from = `${storyDir(storyId)}/${file}`;
    if (await store.exists(from)) await copyText(from, `${dir}/${file}`);
  }
  for (const entry of await store.list(charactersDir(storyId))) {
    if (entry.isDirectory || !entry.name.endsWith(".md")) continue;
    await copyText(`${charactersDir(storyId)}/${entry.name}`, `${dir}/characters/${entry.name}`);
  }
  // Written last: a copy that stopped half-way has no mark and is never restored from.
  await writeJson(beforeMark(storyId, n), { chapter: n, savedAt: new Date().toISOString() });
}

/** Saves the finished chapter's blocks, each with its chosen version only, before the draft is cleared. */
export async function saveChapterBlocks(storyId: string, draft: Draft): Promise<void> {
  const blocks = draft.blocks.map((b) => ({ direction: b.direction, versions: [chosenVersion(b)], chosen: 0 }));
  const saved: Draft = { chapter: draft.chapter, blocks };
  if (draft.epilogue) saved.epilogue = true;
  if (draft.tokens) saved.tokens = draft.tokens;
  await writeJson(blocksPath(storyId, draft.chapter), saved);
}

/** True when the chapter has what reopening needs; false for a chapter finished before phase 9. */
export async function chapterCanReopen(storyId: string, n: number): Promise<boolean> {
  return (await store.exists(beforeMark(storyId, n))) && (await store.exists(blocksPath(storyId, n)));
}

// ---------- reopening a finished chapter ----------

interface ReopenMark {
  chapter: number;
  /** Set once the story's files and the draft are back; from then on only the old chapters are left to delete. */
  restored?: boolean;
}

const reopenPath = (storyId: string) => `${storyDir(storyId)}/reopen.json`;

/** Puts the setting, characters, summary and scenes back as before/ has them; what was added since is removed. */
async function restoreBefore(storyId: string, n: number): Promise<void> {
  const dir = beforeDir(storyId, n);
  for (const file of STATE_FILES) {
    const to = `${storyDir(storyId)}/${file}`;
    if (await store.exists(`${dir}/${file}`)) await copyText(`${dir}/${file}`, to);
    else await store.remove(to);
  }
  await store.remove(charactersDir(storyId));
  for (const entry of await store.list(`${dir}/characters`)) {
    if (entry.isDirectory) continue;
    await copyText(`${dir}/characters/${entry.name}`, `${charactersDir(storyId)}/${entry.name}`);
  }
}

/** Makes the chapter's saved blocks the draft again, with their Rich pictures. Returns whether it is the epilogue. */
async function restoreDraft(storyId: string, n: number): Promise<boolean> {
  const saved = await readJson<Draft>(blocksPath(storyId, n));
  // Whatever chapter was in progress is dropped with its pictures.
  await store.remove(`${storyDir(storyId)}/draft`);
  await store.writeText(draftPath(storyId), JSON.stringify({ ...saved, chapter: n }, null, 2));
  await restoreBlockPictures(storyId, n, saved);
  return saved.epilogue === true;
}

/**
 * Reopens chapter `n` (spec 5.8): the story's files go back to how they were
 * when the chapter ended, the chapter becomes the draft again, and it and every
 * later chapter are deleted. Returns the story as it is afterwards.
 */
export async function reopenChapter(story: Story, n: number): Promise<Story> {
  if (!(await chapterCanReopen(story.id, n))) throw new Error(t("error.cannotReopen", { n: String(n) }));
  await writeJson(reopenPath(story.id), { chapter: n } satisfies ReopenMark);
  return (await finishReopen(story.id)) ?? getStory(story.id);
}

/**
 * Finishes a reopen that reopen.json says was started. Called by reopenChapter,
 * and when a story is opened, in case the app closed or a file write failed
 * part-way. Returns the story afterwards, or null when there was nothing to finish.
 */
export async function finishReopen(storyId: string): Promise<Story | null> {
  if (!(await store.exists(reopenPath(storyId)))) return null;
  let mark: ReopenMark;
  try {
    mark = await readJson<ReopenMark>(reopenPath(storyId));
  } catch {
    // An unreadable mark says nothing safe to act on.
    await store.remove(reopenPath(storyId));
    return null;
  }
  const n = mark.chapter;
  if (!Number.isInteger(n) || n < 1) {
    await store.remove(reopenPath(storyId));
    return null;
  }

  if (!mark.restored) {
    // Nothing has been deleted yet, so the chapter's saved copies are whole. If they
    // are not there at all, the reopen never really started: leave the story as it is.
    if (!(await chapterCanReopen(storyId, n))) {
      await store.remove(reopenPath(storyId));
      return null;
    }
    await restoreBefore(storyId, n);
    const epilogue = await restoreDraft(storyId, n);
    const story = { ...(await getStory(storyId)), chapterCount: n - 1, updatedAt: new Date().toISOString() };
    story.status = "active";
    // Reopening the epilogue goes back to the epilogue step, so the ending stays; any other chapter has none yet.
    if (!epilogue) delete story.ending;
    await writeJson(`${storyDir(storyId)}/story.json`, story);
    await writeJson(reopenPath(storyId), { chapter: n, restored: true } satisfies ReopenMark);
  }

  // The latest chapter goes first, and the reopened one last.
  const old = (await store.list(chaptersDir(storyId)))
    .map((entry) => ({ entry, number: Number(entry.name) }))
    .filter(({ entry, number }) => entry.isDirectory && Number.isInteger(number) && number >= n)
    .sort((a, b) => b.number - a.number);
  for (const { entry } of old) await store.remove(`${chaptersDir(storyId)}/${entry.name}`);
  await store.remove(reopenPath(storyId));
  return getStory(storyId);
}
