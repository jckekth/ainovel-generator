/**
 * "New story from this one" (spec 15, decision 165): the same world and people
 * in a different story.
 *
 * Copied: the story type, the novel's language, the curated set, setting.md,
 * the pinned notes and the chosen character files, as they are now.
 * Not copied: chapters, the draft, the "story so far", the used scenes and
 * pictures. The new story has no chapters and has not started, so everything
 * in it can still be changed. The old story is never touched.
 */
import { t } from "../i18n";
import { Character, listCharacters } from "./characters";
import { store } from "./storage";
import { createStory, deleteStory, Story, storyDir } from "./stories";

/** The story's own files that describe its world, copied as they are. */
const WORLD_FILES = ["setting.md", "notes.md"];

/** The characters to offer, and which start ticked: every one but the dead; the main character always goes along. */
export async function copyChoices(source: Story): Promise<{ character: Character; ticked: boolean; fixed: boolean }[]> {
  const { characters } = await listCharacters(source);
  return characters.map((character) => ({
    character,
    ticked: character.isMain || character.values.status !== "Dead",
    fixed: character.isMain,
  }));
}

/**
 * Makes the new story. `characterIds` are the ticked characters; the main
 * character is copied whether it is among them or not.
 */
export async function copyStory(source: Story, title: string, characterIds: string[]): Promise<Story> {
  if (!title.trim()) throw new Error(t("error.copyNoTitle"));
  const { characters } = await listCharacters(source);
  const wanted = new Set(characterIds);
  const taken = characters.filter((c) => c.isMain || wanted.has(c.id));

  const story = await createStory({ title, type: source.type, language: source.language, setId: source.setId });
  try {
    for (const file of WORLD_FILES) {
      const from = `${storyDir(source.id)}/${file}`;
      if (await store.exists(from)) await store.writeText(`${storyDir(story.id)}/${file}`, await store.readText(from));
    }
    for (const c of taken) {
      const file = `characters/${c.id}.md`;
      await store.writeText(`${storyDir(story.id)}/${file}`, await store.readText(`${storyDir(source.id)}/${file}`));
    }
  } catch (e) {
    // Half a copy would look like a story of its own: better none, and the reason.
    await deleteStory(story.id).catch(() => undefined);
    throw e;
  }
  return story;
}
