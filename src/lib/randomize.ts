/**
 * The dice (spec 7.1, 8; decisions 166, 167).
 *
 * The app does the rolling, so every roll differs: an AI asked for "a random
 * character" gives nearly the same one each time. What needs words that fit
 * the world is written by the AI around the rolled values (characterText.ts).
 *
 * Setting page:
 *   randomizeWorld   the world fields and the background from another curated set
 *   randomizeMood    the tone and difficulty fields, from each field's own options
 * Character form:
 *   randomTraits         three traits from the shared pool
 *   randomizeCharacter   gender, name, age, traits and the type's plain choices
 *
 * Every function takes `random` so tests can fix the outcome.
 */
import traitPool from "../storyTypes/traits.json";
import { Character, characterName } from "./characters";
import { CuratedSet, randomName, randomSet, setBackground, setValues, textLocale } from "./curatedSets";
import { FieldDef, Values } from "./fields";
import { characterFields, randomizeRules, settingFields, StoryType } from "./storyTypes";

type Random = () => number;

const pick = <T>(list: T[], random: Random): T => list[Math.floor(random() * list.length)];
const whole = (min: number, max: number, random: Random) => min + Math.floor(random() * (max - min + 1));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** How often a roll is tried again when it came out as what is already shown. */
const TRIES = 20;

// ---------- the Setting page ----------

/**
 * Another world of the same type, never the one shown: the world background and
 * the fields that describe the world. The mood fields and everything a set does
 * not cover keep their values. Undefined when the type has no curated sets.
 */
export function randomizeWorld(
  type: StoryType,
  values: Values,
  currentSetId: string | undefined,
  language: string,
  random: Random = Math.random,
): { values: Values; background: string; setId: string } | undefined {
  const next = randomSet(type.id, currentSetId, random);
  if (!next) return undefined;
  const world = new Set(randomizeRules(type).world);
  const fromSet = Object.fromEntries(Object.entries(setValues(next, language)).filter(([key]) => world.has(key)));
  return { values: { ...values, ...fromSet }, background: setBackground(next, language), setId: next.id };
}

/** One field's value picked from its own options: a choice, one or two of a multi, a whole number on a scale. */
function rollField(field: FieldDef, random: Random, options = field.options ?? []): unknown {
  const usable = options.filter((o) => o !== field.otherOption);
  if (field.type === "scale") return whole(field.min ?? 1, field.max ?? 5, random);
  if (field.type === "multi") {
    const first = pick(usable, random);
    const rest = usable.filter((o) => o !== first);
    const most = Math.min(field.max ?? usable.length, usable.length);
    return most > 1 && rest.length > 0 && random() < 0.5 ? [first, pick(rest, random)] : [first];
  }
  return usable.length ? pick(usable, random) : undefined;
}

/** The mood fields of this type that the form has. */
export function moodFields(type: StoryType): FieldDef[] {
  const mood = new Set(randomizeRules(type).mood);
  return settingFields(type).filter((f) => mood.has(f.key));
}

/**
 * The tone and difficulty fields, rolled from each field's own options, with
 * no curated set involved. The result always differs from what is shown.
 */
export function randomizeMood(type: StoryType, values: Values, random: Random = Math.random): Values {
  const fields = moodFields(type);
  let rolled: Values = {};
  for (let i = 0; i < TRIES; i++) {
    rolled = Object.fromEntries(fields.map((f) => [f.key, rollField(f, random)]).filter(([, v]) => v !== undefined));
    if (Object.entries(rolled).some(([key, v]) => !same(v, values[key]))) break;
  }
  return { ...values, ...rolled };
}

// ---------- the character form ----------

/** How many traits a roll gives. */
export const TRAIT_COUNT = 3;

const POOL = traitPool as Record<string, string[]>;

/** The trait pool in the novel's language; English for a language outside the three. */
export function traitsIn(language: string): string[] {
  return POOL[textLocale(language)] ?? POOL.en;
}

/**
 * Traits that do not go together in one roll (decision 172): "Brave, Timid" reads
 * as a mistake. Written with the English names; the three pools are in the same
 * order, so a pair holds in every language.
 */
export const TRAIT_OPPOSITES: [string, string][] = [
  ["Patient", "Quick to anger"],
  ["Patient", "Reckless"],
  ["Patient", "Restless"],
  ["Calm", "Quick to anger"],
  ["Calm", "Restless"],
  ["Calm", "Reckless"],
  ["Cautious", "Reckless"],
  ["Watchful", "Reckless"],
  ["Timid", "Reckless"],
  ["Brave", "Timid"],
  ["Generous", "Greedy"],
  ["Honest", "Sly"],
  ["Gentle", "Ruthless"],
  ["Gentle", "Cold"],
  ["Kind", "Ruthless"],
  ["Cheerful", "Gloomy"],
  ["Lazy", "Hard-working"],
  ["Lazy", "Ambitious"],
  ["Trusting", "Suspicious"],
  ["Proud", "Humble"],
  ["Vain", "Humble"],
  ["Forgiving", "Vengeful"],
  ["Dreamy", "Practical"],
];

/** For each place in the pool, the places of the traits it does not go with. */
const CLASHES: Set<number>[] = POOL.en.map((trait) => {
  const others = TRAIT_OPPOSITES.flatMap(([a, b]) => (a === trait ? [b] : b === trait ? [a] : []));
  return new Set(others.map((other) => POOL.en.indexOf(other)));
});

/** Three different traits from the pool that go together, never the same three as before. */
export function randomTraits(language: string, current: unknown, random: Random = Math.random): string[] {
  const pool = traitsIn(language);
  const before = Array.isArray(current) ? [...current].sort() : [];
  let rolled: string[] = [];
  for (let i = 0; i < TRIES; i++) {
    // Places in the pool still open: a picked trait closes its own and those of its opposites.
    let left = pool.map((_, place) => place);
    rolled = [];
    while (rolled.length < TRAIT_COUNT && left.length > 0) {
      const place = pick(left, random);
      rolled.push(pool[place]);
      left = left.filter((other) => other !== place && !CLASHES[place]?.has(other));
    }
    if (!same([...rolled].sort(), before)) break;
  }
  return rolled;
}

export interface RollCharacter {
  type: StoryType;
  character: Character;
  /** The novel's language, for the name pool and the traits. */
  language: string;
  /** The story's curated set, for its name pool; none in a type without sets. */
  set?: CuratedSet;
  /** The story's other characters, whose names are not given again. */
  others: Character[];
  /** What the setting offers the pick fields, by field key (fantasy race). */
  picks: Record<string, string[]>;
  random?: Random;
}

/**
 * "Randomize character": gender, a name that fits it, an age inside the type's
 * range, three traits, and every field the type marks as rolled. Text fields,
 * lists, ranks, the sexual orientation, the relationship fields and the status
 * keep their values.
 */
export function randomizeCharacter(input: RollCharacter): Values {
  const { type, character, language, set, others, picks } = input;
  const random = input.random ?? Math.random;
  const rules = randomizeRules(type);
  const values: Values = { ...character.values };

  values.gender = pick(["Male", "Female"], random);
  if (set) {
    const name = randomName(set, language, values.gender, others.map(characterName), String(values.name ?? ""), random);
    if (name) values.name = name;
  }
  const [youngest, oldest] = rules.age;
  values.age = whole(Math.max(youngest, type.rules.minAge ?? youngest), oldest, random);
  values.personality_traits = randomTraits(language, values.personality_traits, random);

  const rolled = new Set(rules.roll);
  for (const field of characterFields(type)) {
    if (!rolled.has(field.key) || (character.isMain && field.hideForMain)) continue;
    // A pick field rolls among what the setting lists now; with nothing listed it stays as it is.
    const value = field.type === "pick" ? rollField(field, random, picks[field.key] ?? []) : rollField(field, random);
    if (value !== undefined) values[field.key] = value;
  }
  return values;
}
