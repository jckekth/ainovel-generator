import { afterEach, describe, expect, it, vi } from "vitest";
import { readyStory, sentMessages, stubAi } from "../test/fixtures";
import { AiError, AiStopped } from "./ai";
import { buildCharacterTextPrompt, parseCharacterText, writeCharacterText, writtenFields } from "./characterText";
import { newCharacter } from "./characters";
import { loadSetting } from "./setting";
import { getStoryType } from "./storyTypes";

afterEach(() => {
  vi.unstubAllGlobals();
});

const cultivation = getStoryType("cultivation");

describe("which fields the AI writes (spec 7.1, decision 167)", () => {
  it("writes the shared text fields and the type's own, in form order", () => {
    expect(writtenFields(cultivation, true).map((f) => f.key)).toEqual(["goals_and_fears", "speech_style", "appearance", "special_ability"]);
    expect(writtenFields(getStoryType("romance"), false).map((f) => f.key)).toEqual([
      "goals_and_fears",
      "speech_style",
      "appearance",
      "occupation",
      "hair_colour",
      "appearance_notes",
    ]);
    expect(writtenFields(getStoryType("general"), false).map((f) => f.key)).toContain("abilities_notes");
  });
});

describe("the prompt (spec 7.1, decision 167)", () => {
  async function prompt(patch: Record<string, unknown> = {}, background = "") {
    const story = await readyStory();
    const setting = await loadSetting(story);
    const character = newCharacter(cultivation, false);
    character.values = { ...character.values, name: "Su Mei", gender: "Female", age: 23, personality_traits: ["Sly", "Witty", "Loyal"], ...patch };
    character.background = background;
    return buildCharacterTextPrompt({ type: cultivation, language: "English", setting, character });
  }

  it("sends the setting, and the rolled values as fixed facts; the fields it writes are not among them", async () => {
    const [system, user] = await prompt();
    expect(system.content).toContain(`{"fields": {"goals_and_fears": "...", "speech_style": "...", "appearance": "...", "special_ability": "..."}, "background": "..."}`);
    expect(system.content).toContain("not the main character");
    expect(user.content).toContain("## Setting\n");
    expect(user.content).toContain("- personality_traits: Sly, Witty, Loyal");
    expect(user.content).toContain("- age: 23");
    expect(user.content).not.toContain("- goals_and_fears:");
    expect(user.content).not.toContain("## Texts to replace");
  });

  it("sends the texts in the form as what to write differently, so asking again gives something else", async () => {
    const [system, user] = await prompt({ speech_style: "Curt and formal." }, "Raised by wolves.");
    expect(system.content).toContain("Write something clearly different from them");
    expect(user.content).toContain("## Texts to replace with something different\n- speech_style: Curt and formal.\n- background: Raised by wolves.");
  });

  it("sends choices in the novel's language (decision 84)", async () => {
    const story = await readyStory({ language: "简体中文 (Simplified Chinese)" });
    const character = { ...newCharacter(cultivation, false), values: { ...newCharacter(cultivation, false).values, gender: "Female" } };
    const [system, user] = buildCharacterTextPrompt({ type: cultivation, language: "简体中文 (Simplified Chinese)", setting: await loadSetting(story), character });
    expect(system.content).toContain("in 简体中文 (Simplified Chinese)");
    expect(user.content).toContain("- gender: 女");
  });
});

describe("reading the answer", () => {
  const written = writtenFields(cultivation, false);

  it("takes the fields that were asked for, as text, and the background", () => {
    const answer = parseCharacterText(
      'Here: {"fields": {"goals_and_fears": " To rise. ", "speech_style": 7, "name": "Hacked", "appearance": ""}, "background": "Born in the mist."}',
      written,
    );
    expect(answer).toEqual({ values: { goals_and_fears: "To rise." }, background: "Born in the mist." });
  });

  it("refuses an answer that is not JSON, or has nothing usable, in plain words", () => {
    for (const raw of ["no json here", "{ broken", '{"fields": {}, "background": ""}', '{"fields": ["x"]}']) {
      expect(() => parseCharacterText(raw, written), raw).toThrow(AiError);
      expect(() => parseCharacterText(raw, written), raw).toThrow("The AI's answer could not be read. Try again.");
    }
  });
});

describe("writeCharacterText", () => {
  it("makes one call with the character as the form holds it, and returns the texts and the tokens", async () => {
    const fetch = stubAi(() => JSON.stringify({ fields: { goals_and_fears: "To find her brother." }, background: "Born in the mist." }));
    const story = await readyStory();
    const character = { ...newCharacter(cultivation, false), values: { ...newCharacter(cultivation, false).values, personality_traits: ["Calm"] } };
    const answer = await writeCharacterText(story, character);
    expect(answer).toMatchObject({ values: { goals_and_fears: "To find her brother." }, background: "Born in the mist.", tokens: { estimated: true } });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(sentMessages(fetch, 0)[0].content).toMatch(/^You are filling in a character sheet/);
    expect(sentMessages(fetch, 0)[1].content).toContain("- personality_traits: Calm");
  });

  it("can be stopped", async () => {
    stubAi(() => "{}");
    const story = await readyStory();
    const controller = new AbortController();
    controller.abort();
    await expect(writeCharacterText(story, newCharacter(cultivation, false), controller.signal)).rejects.toThrow(AiStopped);
  });
});
