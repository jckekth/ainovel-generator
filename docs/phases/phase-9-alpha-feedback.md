# Phase 9: Alpha feedback (v0.4)

**Status:** Built, not verified (planned with the user on 2026-11-11; groups A to D built the same day)
**Spec sections:** 3, 4, 5.1, 5.2, 5.4, 5.8, 6.3, 6.6, 7.1, 8, 9, 12.1, 12.2, 15 (decisions 156–170)

## Goal

Act on what the alpha testers asked for: undo story text at any depth, less clicking and guessing, a visible price, and Randomize in parts.

## Tasks

Smallest and safest first, so each group can be built and checked by itself.

**Group A: small fixes**

- [x] An open story stays open behind Settings and About; Stories returns to it as it was, and a second click on Stories goes to the bookshelf (spec 9, 12.1, decision 157)
- [x] "Approve all" in the End Chapter review; new characters that fail the form's checks are left for the user (spec 5.4, decision 158)
- [x] `src/models.config.ts`: a recommended model and known prices for OpenAI, DeepSeek and OpenRouter, checked against each provider's price page; "Use recommended" next to the Model field and in the setup guide (spec 9, decision 159). Checked on 2026-11-11 for OpenAI (`gpt-6-luna`) and DeepSeek (`deepseek-flash`, at its peak-hour price). Still to confirm by the author: OpenRouter's id `deepseek/deepseek-v4-flash` against its live model list, and whether these are the models to recommend
- [x] Notifications setting, off by default; Tauri notification plugin with its permission, the browser's notifications in the preview; sent only while the window is not in front (spec 9, decision 161)

**Group B: price and recommended choice**

- [x] Two price fields in Settings, filled from the model table or OpenRouter's model list, never replacing a typed price (spec 9, decision 160)
- [x] "≈ $…" next to the tokens under each block, in the action bar, the review and the chapter reader; nothing when a price is missing (spec 6.6)
- [x] The `BEST: ` mark in the block format (decision 168), read, removed and saved as `recommended`; a Recommended label on that action (spec 5.1, 6.3, decision 164)
- [x] `recommended_opening` in the End Chapter answer and a Recommended label on that opening (spec 5.4)

**Group C: going back**

- [x] "Rewind to here" on every block but the latest: drops the later blocks and their pictures, keeps the tokens, puts the first dropped direction in the direction box (spec 5.8, decision 162)
- [x] "Restart chapter" in the action bar: back to the Start chapter screen, the setting unlocks (spec 5.8)
- [x] End Chapter saves `before/` at step 1 and `blocks.json` at step 4, also for the epilogue (spec 3, 5.4, decision 163)
- [x] "Reopen chapter" in the chapter reader: restores from `before/`, deletes that chapter and the later ones, restores the draft and its pictures, repairs the chapter count and the ending; `reopen.json` finishes a reopen that stopped part-way (spec 5.8)
- [x] Chapters without `blocks.json` or `before/` show no button and the line that explains why

**Group D: Randomize in parts and copying a story**

- [x] Story type files say which setting fields are World and which are Mood and difficulty; "Randomize world" and "Randomize mood" replace Randomize (spec 4, 8, decision 166)
- [x] `src/storyTypes/traits.json`: about 40 traits in English, 简体中文 and 繁體中文; an age range per story type
- [x] Dice for traits and "Randomize character" on every character form (spec 7.1, decision 167)
- [x] "Write the rest to match": one AI call for the text fields, with Stop, tokens and plain-words errors (spec 7.1)
- [x] "New story from this one" in the book's menu, with the character tick list (spec 12.2, 15, decision 165)

**For every group**

- [x] All new texts in the three UI languages (spec 11)
- [x] Mock AI server: a `BEST:` action, `recommended_opening`, and an answer for "Write the rest to match"
- [x] Unit and E2E tests (docs/testing.md, phase 9)
- [ ] `docs/tech/` and `docs/design-overview.md` brought up to date once the phase is built

**Found in hands-on testing, 2026-11-13 (decision 172)**

- [x] Regenerate keeps what is in the direction box (spec 5.2)
- [x] Price fields: a comma as the decimal point, and "That is not a price" for other text (spec 9)
- [x] The End Chapter confirmation points to Reopen chapter and no longer says the chapter cannot be changed
- [x] A roll of traits never holds two opposites (spec 7.1)
- [x] Found with a real provider on 2026-11-14: the recommended action was always the first; the app now moves a first-place mark (spec 6.3, decision 173)

## Acceptance checks

- [ ] From inside a story, opening Settings and clicking Stories shows the same story on the same tab with typed text still there; a block started before the switch has finished.
- [ ] Approve all answers every valid proposal in one click, and the character files show the new values.
- [ ] With a listed provider, "Use recommended" fills in a model that Test connection accepts, and the price fields fill in.
- [ ] After a chapter with a real provider, the cost shown is within about 20% of the provider's bill for it, and never under it.
- [ ] With notifications on and the app behind another window, a finished block and a ready review each send one notification; none comes while the app is in front or with the setting off.
- [ ] One action under each block is labelled Recommended, and over a chapter it is not always the first.
- [ ] Rewinding to block 2 of a five-block chapter leaves two blocks, block 2 can be regenerated, and the chapter's tokens have not gone down.
- [ ] Reopening chapter 3 of a five-chapter story leaves two finished chapters and chapter 3 as the draft with all its blocks; a character first accepted in chapter 4's review is gone, and one changed in chapter 3's review has its old value.
- [ ] After reopening, the next block's prompt (AI call log) carries the summary and scenes list as they were before chapter 3.
- [ ] A chapter finished before phase 9 has no Reopen button and says why.
- [ ] Randomize mood changes the tone and difficulty fields and leaves the world background as it was; Randomize world does the opposite.
- [ ] Ten clicks on Randomize character give ten visibly different characters; "Write the rest to match" then gives texts that fit the rolled traits and the world.
- [ ] A new story made from an existing one opens with the same setting and the ticked characters, no chapters, and the old story is unchanged.

## How to check

With the mock AI (`npm run mock-ai`) and `npm run dev`: groups A, C and D can be checked end to end; the price check uses the mock's fixed usage report (1,200 input and 300 output tokens) against typed prices.

With a real provider in the real app: the price against the bill, how the Recommended label moves over a chapter, the variety of "Write the rest to match", and notifications, which need the installed app or `npm run tauri dev` from an ordinary terminal.
