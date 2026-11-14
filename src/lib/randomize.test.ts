import { describe, expect, it } from "vitest";
import traitPool from "../storyTypes/traits.json";
import { getSet, setsOf, setValues } from "./curatedSets";
import { newCharacter } from "./characters";
import { validate, normalize, pickOptionsFor, rankOptions } from "./fields";
import { moodFields, randomizeCharacter, randomizeMood, randomizeWorld, randomTraits, traitsIn, TRAIT_COUNT, TRAIT_OPPOSITES } from "./randomize";
import { characterFields, getStoryType, randomizeRules, settingFields, STORY_TYPES } from "./storyTypes";
import { ladderOf } from "./setting";

/** A fixed sequence of "random" numbers, repeating, so a test can name the outcome. */
const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};
/** A seeded generator, for tests that roll many times. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

const WITH_SETS = STORY_TYPES.filter((t) => setsOf(t.id).length > 0);

describe("which part each setting field is in (spec 8, decision 166)", () => {
  it.each(STORY_TYPES.map((t) => [t.id, t] as const))("%s: every field in at most one part, and only fields that exist", (_, type) => {
    const rules = randomizeRules(type);
    const keys = new Set(settingFields(type).map((f) => f.key));
    for (const key of [...rules.world, ...rules.mood]) expect(keys.has(key), key).toBe(true);
    expect(rules.world.filter((k) => rules.mood.includes(k))).toEqual([]);
    // Fields in neither part are never rolled.
    for (const never of ["language", "narration_detail", "point_of_view", "chapter_length", "story_length", "content_rating", "main_character_death"]) {
      expect([...rules.world, ...rules.mood], never).not.toContain(never);
    }
    expect(rules.mood).toContain("tone");
  });

  it.each(WITH_SETS.map((t) => [t.id, t] as const))("%s: every set covers every world field", (_, type) => {
    for (const set of setsOf(type.id)) {
      const covered = Object.keys(setValues(set, "English"));
      for (const key of randomizeRules(type).world) expect(covered, `${set.id} ${key}`).toContain(key);
    }
  });

  it("General has no world part: it has no curated sets (spec 4)", () => {
    expect(randomizeRules(getStoryType("general")).world).toEqual([]);
  });
});

describe("Randomize world (spec 8, decision 166)", () => {
  const type = getStoryType("cultivation");
  const set = getSet("cultivation")!;
  const start = { ...setValues(set, "English"), world_cruelty: 1, tone: ["Sad"], narration_detail: "Brief", language: "English" };

  it("fills the world fields and the background from another set, and keeps the mood and the story settings", () => {
    const rolled = randomizeWorld(type, start, set.id, "English", seq(0))!;
    expect(rolled.setId).not.toBe(set.id);
    const next = getSet("cultivation", rolled.setId)!;
    for (const key of randomizeRules(type).world) expect(rolled.values[key], key).toEqual(setValues(next, "English")[key]);
    expect(rolled.background).toBe(next.text.en.background);
    expect(rolled.values).toMatchObject({ world_cruelty: 1, tone: ["Sad"], narration_detail: "Brief", language: "English" });
  });

  it("gives the world in the novel's language", () => {
    const rolled = randomizeWorld(type, start, set.id, "简体中文 (Simplified Chinese)", seq(0))!;
    expect(rolled.background).toBe(getSet("cultivation", rolled.setId)!.text["zh-Hans"].background);
  });

  it("gives nothing for a type without sets", () => {
    expect(randomizeWorld(getStoryType("general"), {}, undefined, "English")).toBeUndefined();
  });
});

describe("Randomize mood (spec 8, decision 166)", () => {
  it.each(STORY_TYPES.map((t) => [t.id, t] as const))("%s: only allowed values, the world untouched, and never what is shown", (_, type) => {
    const fields = settingFields(type);
    const random = seeded(7);
    let values: Record<string, unknown> = { ...Object.fromEntries(fields.map((f) => [f.key, f.default ?? ""])), rank_ladder: ["kept"] };
    for (let i = 0; i < 30; i++) {
      const next = randomizeMood(type, values, random);
      expect(next.rank_ladder).toEqual(["kept"]);
      const mood = moodFields(type);
      expect(mood.some((f) => JSON.stringify(next[f.key]) !== JSON.stringify(values[f.key]))).toBe(true);
      for (const f of mood) {
        const v = next[f.key];
        if (f.type === "scale") expect(v).toBeGreaterThanOrEqual(f.min ?? 1);
        if (f.type === "scale") expect(v).toBeLessThanOrEqual(f.max ?? 5);
        if (f.type === "choice") expect(f.options).toContain(v);
        if (f.type === "multi") {
          expect((v as string[]).length).toBeGreaterThanOrEqual(1);
          expect((v as string[]).length).toBeLessThanOrEqual(f.max ?? 99);
          expect(new Set(v as string[]).size).toBe((v as string[]).length);
          for (const o of v as string[]) expect(f.options).toContain(o);
        }
      }
      values = next;
    }
  });

  it("General rolls the tone only", () => {
    expect(moodFields(getStoryType("general")).map((f) => f.key)).toEqual(["tone"]);
  });
});

describe("the trait pool (spec 7.1, decision 167)", () => {
  it("has about 40 different traits in each of the three novel languages, the same number in each", () => {
    const pool = traitPool as Record<string, string[]>;
    expect(Object.keys(pool).sort()).toEqual(["en", "zh-Hans", "zh-Hant"]);
    for (const [loc, traits] of Object.entries(pool)) {
      expect(traits.length, loc).toBeGreaterThanOrEqual(36);
      expect(traits.length, loc).toBe(pool.en.length);
      expect(new Set(traits).size, loc).toBe(traits.length);
      for (const trait of traits) expect(trait.trim(), loc).toBe(trait);
    }
  });

  it("gives the pool in the novel's language, and English for any other", () => {
    expect(traitsIn("繁體中文 (Traditional Chinese)")).toContain("倔強");
    expect(traitsIn("日本語")).toContain("Stubborn");
  });

  it("never rolls two traits that contradict each other, in any language (decision 172)", () => {
    const en = traitsIn("English");
    for (const [a, b] of TRAIT_OPPOSITES) {
      expect(en, a).toContain(a);
      expect(en, b).toContain(b);
      expect(a).not.toBe(b);
    }
    const random = seeded(11);
    for (const language of ["English", "简体中文 (Simplified Chinese)", "繁體中文 (Traditional Chinese)"]) {
      const pool = traitsIn(language);
      let current: string[] = [];
      for (let i = 0; i < 2000; i++) {
        current = randomTraits(language, current, random);
        expect(current).toHaveLength(TRAIT_COUNT);
        // Back to the English names, which the pairs are written with.
        const rolled = current.map((trait) => en[pool.indexOf(trait)]);
        for (const [a, b] of TRAIT_OPPOSITES) expect(rolled.includes(a) && rolled.includes(b), `${a} with ${b}`).toBe(false);
      }
    }
  });

  it("rolls three different traits, never the same three as before", () => {
    const random = seeded(3);
    let current: string[] = [];
    for (let i = 0; i < 50; i++) {
      const next = randomTraits("English", current, random);
      expect(next).toHaveLength(TRAIT_COUNT);
      expect(new Set(next).size).toBe(TRAIT_COUNT);
      for (const trait of next) expect(traitsIn("English")).toContain(trait);
      expect([...next].sort()).not.toEqual([...current].sort());
      current = next;
    }
  });
});

describe("Randomize character (spec 7.1, decision 167)", () => {
  it.each(STORY_TYPES.map((t) => [t.id, t] as const))("%s: a valid character with an age in range, every time", (_, type) => {
    const set = getSet(type.id);
    const setting = set ? setValues(set, "English") : {};
    const picks = pickOptionsFor(characterFields(type), setting);
    const random = seeded(11);
    for (const isMain of [true, false]) {
      const character = newCharacter(type, isMain);
      for (let i = 0; i < 25; i++) {
        const values = normalize(characterFields(type), randomizeCharacter({ type, character, language: "English", set, others: [], picks, random }));
        const [youngest, oldest] = type.randomize.age;
        expect(values.age).toBeGreaterThanOrEqual(Math.max(youngest, type.rules.minAge ?? 0));
        expect(values.age).toBeLessThanOrEqual(oldest);
        expect(["Male", "Female"]).toContain(values.gender);
        expect(values.personality_traits).toHaveLength(TRAIT_COUNT);
        // Every rolled value is one the form accepts (texts are left as they were, so required texts are not checked).
        const errors = validate(characterFields(type), values, {
          required: new Set(),
          hidden: new Set(),
          rankOptions: rankOptions(ladderOf(setting)),
          pickOptions: picks,
          minAge: type.rules.minAge,
        });
        expect(errors, JSON.stringify(values)).toEqual({});
        if (type.id === "fantasy") expect(values.class).not.toBe("Other");
      }
    }
  });

  it("is never under 18 in romance", () => {
    const type = getStoryType("romance");
    const values = randomizeCharacter({ type, character: newCharacter(type, false), language: "English", others: [], picks: {}, random: seq(0) });
    expect(values.age).toBe(20);
  });

  it("gives a name that fits the gender from the set's pool and that no other character has", () => {
    const type = getStoryType("cultivation");
    const set = getSet("cultivation")!;
    const others = set.text.en.names.female.slice(1).map((name) => ({ ...newCharacter(type, false), values: { name } }));
    // seq(0.9): Female; the pool's free names leave only the first female name.
    const values = randomizeCharacter({ type, character: newCharacter(type, false), language: "English", set, others, picks: {}, random: seq(0.9) });
    expect(values).toMatchObject({ gender: "Female", name: set.text.en.names.female[0] });
  });

  it("leaves the name, texts, lists, rank, orientation, relationship and status as they were", () => {
    const type = getStoryType("cultivation");
    const character = newCharacter(type, false);
    character.values = {
      ...character.values,
      name: "Typed",
      relationship: "rival",
      sexual_orientation: "Bisexual",
      goals_and_fears: "To find her brother.",
      techniques: ["Cloud Step"],
      cultivation_rank: "Qi Refining, Early",
      status: "Inactive",
    };
    // A type without a set: the name stays as typed.
    const values = randomizeCharacter({ type, character, language: "English", others: [], picks: {}, random: seeded(5) });
    expect(values).toMatchObject({
      name: "Typed",
      relationship: "rival",
      sexual_orientation: "Bisexual",
      goals_and_fears: "To find her brother.",
      techniques: ["Cloud Step"],
      cultivation_rank: "Qi Refining, Early",
      status: "Inactive",
    });
  });

  it("rolls a fantasy race only among the setting's races, and keeps it with none listed", () => {
    const type = getStoryType("fantasy");
    const character = { ...newCharacter(type, false), values: { ...newCharacter(type, false).values, race: "Kept" } };
    const random = seeded(2);
    for (let i = 0; i < 10; i++) {
      expect(["Elves", "Dwarves"]).toContain(
        randomizeCharacter({ type, character, language: "English", others: [], picks: { race: ["Elves", "Dwarves"] }, random }).race,
      );
    }
    expect(randomizeCharacter({ type, character, language: "English", others: [], picks: { race: [] }, random }).race).toBe("Kept");
  });

  it("gives traits in the novel's language", () => {
    const type = getStoryType("cultivation");
    const values = randomizeCharacter({ type, character: newCharacter(type, true), language: "简体中文 (Simplified Chinese)", others: [], picks: {}, random: seeded(9) });
    for (const trait of values.personality_traits as string[]) expect(traitsIn("简体中文 (Simplified Chinese)")).toContain(trait);
  });
});
