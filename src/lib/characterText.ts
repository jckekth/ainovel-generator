/**
 * "Write the rest to match" (spec 7.1, decision 167): one AI call that writes a
 * character's text fields around the values the form already holds.
 *
 * The app rolls what can be picked from a list (randomize.ts) and passes it here
 * as fixed facts; the AI only writes what needs words that fit the world. The
 * texts now in the form go along as what not to repeat, so asking again gives
 * something else.
 *
 * The answer fills the form only: nothing is saved until the user saves the character.
 */
import { novelLocale, t } from "../i18n";
import { AiError, ChatMessage } from "./ai";
import { Character, hiddenKeys } from "./characters";
import { FieldDef, headerFromValues, localizeChoices, Values } from "./fields";
import { formatMarkDoc } from "./markdoc";
import { loadAiConfig, loggedCall } from "./novel";
import { loadSetting, SettingDoc } from "./setting";
import { Story } from "./stories";
import { characterFields, getStoryType, randomizeRules, settingFields, StoryType } from "./storyTypes";
import { Tokens } from "./tokens";

/** The character fields the AI writes, in form order. */
export function writtenFields(type: StoryType, isMain: boolean): FieldDef[] {
  const write = new Set(randomizeRules(type).write);
  const hidden = hiddenKeys(characterFields(type), isMain);
  return characterFields(type).filter((f) => write.has(f.key) && !hidden.has(f.key));
}

const isEmpty = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

export interface CharacterTextInput {
  type: StoryType;
  language: string;
  setting: SettingDoc;
  character: Character;
}

export function buildCharacterTextPrompt(input: CharacterTextInput): ChatMessage[] {
  const { type, language, setting, character } = input;
  const locale = novelLocale(language) ?? "en";
  const fields = characterFields(type);
  const written = writtenFields(type, character.isMain);
  const writtenKeys = new Set(written.map((f) => f.key));

  // The setting, as every block gets it: choices in the novel's language (decision 84).
  const world = formatMarkDoc({
    header: headerFromValues(settingFields(type), localizeChoices(settingFields(type), setting.values, locale), new Set(), setting.extra),
    body: setting.background,
  }).trim();

  // What is already decided: every filled field the AI does not write.
  const hidden = hiddenKeys(fields, character.isMain);
  const facts = localizeChoices(fields, character.values, locale);
  const fixed = fields
    .filter((f) => !writtenKeys.has(f.key) && !hidden.has(f.key) && !isEmpty(facts[f.key]))
    .map((f) => `- ${f.key}: ${Array.isArray(facts[f.key]) ? (facts[f.key] as unknown[]).join(", ") : String(facts[f.key])}`);

  const before = [
    ...written.filter((f) => !isEmpty(character.values[f.key])).map((f) => `- ${f.key}: ${String(character.values[f.key])}`),
    ...(character.background.trim() ? [`- background: ${character.background.trim()}`] : []),
  ];

  const shape = `{"fields": {${written.map((f) => `"${f.key}": "..."`).join(", ")}}, "background": "..."}`;
  const system = [
    `You are filling in a character sheet for an interactive ${type.name.toLowerCase()} novel. The user has decided some things about the character; write the rest so that it fits them and fits the world. Answer with one JSON object and nothing else, in this shape:`,
    shape,
    [
      `- Write every value in ${language}, as a native ${language} speaker would.`,
      ...written.map((f) => `- ${f.key}: ${f.label}${f.type === "longtext" ? ", two or three sentences" : ", a short phrase"}.`),
      "- background: the character's background summary, about 80 to 120 words: where they come from and what made them who they are.",
      `- This is ${character.isMain ? "the main character of the story" : "a character in the story, not the main character"}.`,
      "- Treat the decided facts as fixed: the personality traits, the age and the rest must show in what you write. Do not contradict them and do not restate them as a list.",
      "- Use only places, groups, ranks and powers that exist in the setting.",
      before.length ? "- The sheet already has texts, listed below. Write something clearly different from them: another past, another voice, another look." : "",
    ]
      .filter(Boolean)
      .join("\n"),
  ].join("\n\n");

  const user = [
    `## Setting\n${world}`,
    `## Decided facts\n${fixed.length ? fixed.join("\n") : "(None yet. Choose what fits the setting.)"}`,
    before.length ? `## Texts to replace with something different\n${before.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

export interface CharacterText {
  /** The written fields the answer filled, by field key. */
  values: Values;
  /** The background summary, or "" when the answer had none. */
  background: string;
}

const UNREADABLE = () => t("error.characterTextUnreadable");

/** Reads the answer: only the fields that were asked for, and only text. */
export function parseCharacterText(raw: string, written: FieldDef[]): CharacterText {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) throw new AiError(UNREADABLE());
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    throw new AiError(UNREADABLE());
  }
  const given = obj.fields && typeof obj.fields === "object" && !Array.isArray(obj.fields) ? (obj.fields as Record<string, unknown>) : {};
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const values: Values = {};
  for (const f of written) {
    if (text(given[f.key])) values[f.key] = text(given[f.key]);
  }
  const background = text(obj.background);
  if (Object.keys(values).length === 0 && !background) throw new AiError(UNREADABLE());
  return { values, background };
}

/** Makes the call for the character as the form holds it now. Returns what to put into the form, and the tokens used. */
export async function writeCharacterText(
  story: Story,
  character: Character,
  signal?: AbortSignal,
): Promise<CharacterText & { tokens: Tokens }> {
  const type = getStoryType(story.type);
  const setting = await loadSetting(story);
  const language = String(setting.values.language || story.language);
  const { settings, config } = await loadAiConfig();
  const written = writtenFields(type, character.isMain);
  const { value, tokens } = await loggedCall({
    storyId: story.id,
    kind: "character-text",
    settings,
    config,
    messages: buildCharacterTextPrompt({ type, language, setting, character }),
    signal,
    facts: { Character: String(character.values.name ?? "").trim() || "(unnamed)", "Main character": character.isMain ? "yes" : "no" },
    read: (raw) => {
      const answer = parseCharacterText(raw, written);
      return { value: answer, facts: { "Fields written": Object.keys(answer.values).join(", ") || "(none)", Background: answer.background ? "yes" : "no" } };
    },
  });
  return { ...value, tokens };
}
