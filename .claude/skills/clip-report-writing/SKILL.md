---
name: clip-report-writing
description: House writing style and fact-checking workflow for the C.L.I.P. (Cognitive Learning Intelligence Platform) CSIT321 capstone final report and any other formal team document (executive summary, introduction, requirements, design, implementation, data pipeline, testing, ethics, critical appraisal, guides, team contributions, GitHub access section). Use this skill whenever someone asks to write, draft, rewrite, extend, shorten, proofread or "make sound better" any section or paragraph of the C.L.I.P. final report, final document, capstone report, test report or user guide, even if they only say "write my section" or "do 4.2" without naming the report.
---

# C.L.I.P. report writing

The final report is written by six people but marked as one document. These rules
make every section sound like one author and make every claim checkable against the
repository. They copy the style the team already used in the draft's student UI
sections (3.4, 4.3, 4.4, 5 and 8.2). When a rule here conflicts with what the
person asks for, do what the person asks.

## 1. Find the facts before writing

A marker can open the repository, so a sentence that the code does not support
costs more than a missing sentence.

1. Read the source of truth for the topic: `README.md`, `docs/*.md`,
   `docs/testing/`, `docs/evidence/`, `docs/security/`, the root `CYBER*` reports,
   and the code in `backend/app` and `frontend/src`. Use `git log` to find out
   when something changed and why.
2. Write down only what those files show. When a number, date, result or name
   is needed and you cannot find it, leave a visible placeholder such as
   `[TODO: add retrieval accuracy from evaluation run]`. Never invent a metric,
   a test result, a percentage or a user study.
3. Keep "tested in CI or with fixtures" separate from "shown in a real Teams
   meeting". If only the first is true, say so.

## 2. Voice and tone

- **Formal and third person.** Write "The system", "The team", "C.L.I.P.". No
  "I", "we", "you" or "our". The tutorial in 8.2 is the one exception: it speaks to
  the student as "you".
- **Present tense for what the system does** ("The backend stores…"). Past
  tense for what the team did during the project ("The team replaced…").
- **Short, plain sentences.** Aim for 15–25 words with one idea each. Prefer
  common words: "use" rather than "utilise", "shows" rather than "demonstrates".
- **Careful claims.** Describe what was shown, not what is hoped. Use phrases like
  "In the tested configuration…" and "This still requires evidence from…". Leave
  out marketing words such as "revolutionary", "seamless", "cutting-edge" and
  "robust" unless a sentence proves them.
- **British spelling**, as already used in the draft: behaviour, colour,
  organise, enrolment, licence (noun).
- **No notes to teammates.** Leave out lines like "Luna can map this…", "Record
  the tested release…" or "I contributed…". Put anything the team still has to do
  in a `[TODO: …]` placeholder so it is easy to find and delete.

## 2a. Habits that make the text read as human-written

These come from the team's chosen reference style (WillzWayn's
my-academic-writing skill). They have been adapted to a formal, third-person team
report, so jokes, "I believe" and long playful analogies stay out.

- **State, develop, interpret, connect.** When a section gives a result, a
  number or a design choice, add the sentence that says what it *means*. For
  example, "The chunk size therefore decides whether a question matches the slide
  it came from." Then link it to an earlier section ("as described in 3.1").
  Leaving out this interpretation step is the main reason technical text feels
  hollow.
- **Motivate each step by the gap before it.** First say what the earlier
  approach did, then what it could not do, then what the team changed and why.
  This applies to design changes, model choices and the critical appraisal.
- **Give a roadmap before a multi-step part.** Start with one sentence such as
  "The pipeline has five stages: extraction, chunking, embedding, retrieval and
  question generation." Then follow that order.
- **Use one short, concrete comparison for each hard idea** (for example,
  embeddings as coordinates where similar passages sit close together). Then say
  in one sentence where the comparison stops being true. Keep it to one or two
  sentences. This is a report, not a lesson.
- **Mix sentence lengths.** Use mostly medium explanatory sentences, with a short
  one to land the conclusion.
- **Repeat the clearest word.** If the thing is a "checkpoint", keep calling it a
  "checkpoint". Do not switch to "quiz", "assessment" and "question" for variety.
  Swapping synonyms for variety is an AI habit and confuses markers.
- **Use active voice where the actor matters** ("The backend rejects…", "The team
  chose…"). Passive voice is fine when the actor does not matter.
- **Be honest about scope.** Say plainly what was simplified, not tested or left
  out.

### AI clichés to remove

Do not use these. Replace each with a plain, specific statement:

- Words: delve, foster, garner, tapestry, underscore, interplay, intricate,
  pivotal, vibrant, renowned, showcase, holistic, synergy, leverage, robust,
  seamless, landscape, realm, embark, meticulous, empower, unlock, crucial,
  vital, cornerstone, "plays a key role", groundbreaking, cutting-edge,
  state-of-the-art, revolutionary, innovative, comprehensive.
- Structures:
  - "serves as" or "stands as" (write "is")
  - "not only… but also…"
  - "It is important to note that…" and "in order to"
  - sentences ending in "…, highlighting/ensuring/demonstrating the importance of X"
  - sentences starting with Additionally, Moreover, Furthermore, Notably,
    Overall or "In conclusion"
  - stacked hedges ("could potentially")
  - "a wide range of"
  - lists forced into threes
  - more than two em dashes per page
  - upbeat generic endings ("paves the way", "the future looks bright")

## 3. Structure

- Use the report's numbering exactly: `1.`, `1.1`, `1.2`, and so on. Keep the
  existing section titles. Under a numbered heading, short bold or plain
  sub-headings are fine (e.g. "Frontend implementation", "Tutoring and
  post-session review").
- Start each section with one or two sentences that say what it covers and why
  it matters. Then give the detail.
- Keep paragraphs to 3–6 sentences.
- **Use tables** for anything that compares or lists items with attributes:
  competitors, test cases (*Case and action | Expected and observed outcome |
  Result*), risks, schedule, team contributions and requirement traceability.
  Number test cases with a prefix and two digits (UI-01, ML-01, PIPE-01).
- After a test table, add an "Evidence mapping" line that names the test files
  or CI job behind each case.
- Use bullet lists sparingly. Explain reasoning in prose, and keep bullets for
  short, parallel items.

## 4. Citations

- IEEE-style numbers in square brackets at the end of the sentence or paragraph
  they support: `[3]` or `[3, 9]`.
- Every number must match an entry in section 9, References. To add a source,
  append it to the end of the list and do not renumber the existing entries.
  Repository sources take the form `[n] C.L.I.P. <short description>. Open source`.
  External sources (papers, product websites, standards) need author, title,
  publisher or website, year and URL.
- Cite the repository document or code path when describing implementation, and
  an external source when stating a fact about the world (competitor features,
  privacy law, model behaviour).

## 5. Length guide

These are targets, not limits. Ask if the marking guide says otherwise.

| Part | Rough length |
|---|---|
| Executive summary | 250–350 words, one page, no citations or tables |
| Each 1.x / 2.x / 3.x subsection | 150–400 words |
| Implementation subsections (4.x) | 300–700 words, may include one diagram or table |
| Critical appraisal (7) | 500–800 words |

**Executive summary pattern:** the problem, then what C.L.I.P. is, then how it works
(three layers, local AI, Teams), then the main results with real numbers, then the
main limitations, then what comes next. Write it last, from the finished sections.

**Critical appraisal pattern:** take the objectives from 1.2 one by one and say
met, partly met or not met, with evidence. Then cover the value of the work,
what went less well and why, lessons learned, and future work. Being honest about
weaknesses earns marks here. Do not blame individuals.

## 6. Output and hand-back

- Write the section in Markdown so it can be pasted into Word. When the person
  wants a file, save it under `docs/report/` (for example
  `docs/report/4.2-data-pipeline.md`) unless they ask for another place.
- Afterwards, tell the person in plain chat language:
  - what each part says, in one simple line each,
  - every `[TODO: …]` placeholder and what they need to fill in,
  - any claim you were unsure about.

  The person may not be a native report writer, so keep that summary simple.
  Do not repeat the whole section in chat.

## 7. Run the AI-cliché checker

Save the draft to a file and run the bundled checker:

```bash
python3 .claude/skills/clip-report-writing/check_ai_tells.py docs/report/<section>.md
```

- Fix every **error**, then run it again. Stop after three passes, and tell the
  person about anything that is still left.
- For each **warning**, decide in context. A FIRST_PERSON hit inside the 8.2
  tutorial, or "comprehensive" inside a product's official name, is fine.
- Do not just swap one AI word for another. Rewrite the sentence so it says
  something specific.

## 8. Final checklist

Before handing back, check that the section has:

- a pass from the checker (no errors)
- an interpretation sentence after each result or design choice

- no first person (except the 8.2 tutorial) and no notes to teammates
- every citation number in References, and every number or result traceable to a
  repository file
- placeholders instead of guesses
- the same section numbering and titles as the report
- British spelling throughout
