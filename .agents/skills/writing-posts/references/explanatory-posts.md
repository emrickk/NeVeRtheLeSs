# Explanatory-post rulings

Read when writing a post that explains a process or an analysis. These are the owner's verdicts on one post, the Patagonia re-edit story (`what-premium-means`, 2026-12-13/14), which took five drafts. One post is a small sample: treat them as defaults for the genre. The current piece and later explicit choices take precedence.

## The five drafts

| Draft | What it was                                             | His verdict                                                                                                                                                                                                |
| ----- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | His prompts retold in order, first-against-last sliders | "you're just describing my prompt and what I do ... not actually describing what you did"; "so many different ... iterations, but I'm not understanding which is which"; "filling words"                   |
| 2     | Rewritten, still without curves or charts               | "You're just trying to finish the work and throw up a few photos before and after ... You're not actually doing an analysis"                                                                               |
| 3     | 15 charts built from the edit files and the pixels      | "Looks right", published. Then: "Have you read it yourself and think about the readability?"                                                                                                               |
| 4     | Chronological, 11 sections, 21 charts                   | "There's no TLDR, no summary, no anything. Just an extremely long article ... I don't want you to count the word number or like just rewrite paragraph to shorten this article ... Think about priorities" |
| 5     | Findings first, one main line, supporting data folded   | "It works", published                                                                                                                                                                                      |

## What draft 5 did

The structure was Claude's design; he accepted it as built.

- 先说结论 / The short version, directly under the opening slider: six numbered findings, then the three definitions the post arrives at. It fits about one phone screen.
- Headings state findings instead of naming stages: 那层灰，是我自己加的；脏，是同一个预设又发了一遍；太干净，是修过了头.
- Nine closed 细节：… / Details: … blocks hold 16 of the 21 charts, the tables, and the side stories. Nothing was deleted. The style is `.prose details.fold` in `src/styles/prose.css`.
- Stage names are fixed and shared by prose, charts, and viewers (我的版本、统一后、干净版、成片); photos have names (碎石路、牧场、塔台), not file numbers.
- The tower photo keeps the last word.

## Other rulings from the same post

- Title: "What Premium Means" got "It sounds cliche." From four offered he chose 和 Claude 修了十天图 / Ten Days of Editing with Claude, a plain statement of what happened.
- The readability defects were found only after he asked, by reading the live page at phone width: chart text at 5 to 7 px, "the chart above" references, file numbers where names belonged. The charts were rebuilt on a 360-wide viewBox with a minimum font size of 11.
- Draft 4 corrected two claims draft 3 had published wrong: where the green cast came from, and at which step the colour was lost. Both surfaced only when each step was reconciled against the data.
