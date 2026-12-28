# Design decisions

Numbers come from profiling the supplied dataset. "Agreed" and "Proposed" decisions are not built yet.

| # | Decision | Why | Status |
|---|---|---|---|
| 1 | TypeScript + Express + DuckDB, replacing the first Python draft of stage 1 | The heavy work is SQL inside DuckDB, so the language mostly connects the parts. In a test on the full data, Node loaded all four files in 9.8 s and returned the same answer as Python. One language covers pipeline, API and web page, and it is the one the author can best explain and change live. Python would win if we needed pandas, statistics or machine learning | Built |
| 2 | Load every column as text first | A bad value can then be rejected with a reason, instead of failing the load or turning into NULL | Built |
| 3 | Check DuckDB's row count against our own small CSV row counter | The loader should not be the only witness that nothing was lost; the run stops if a row is unexplained | Built |
| 4 | Ignore unknown extra columns | An unexpected column could contain identifying data | Built |
| 5 | Dates: keep the first 10 characters as written, no time zone conversion | The brief says to use calendar dates as written. Birth and diagnosis dates have no time; prescriptions and labs do | Built |
| 6 | Remove only rows identical in every column (1,249, all in observations) | 7,241 other groups share patient, time and test but have different values. Many are valid (several symptoms at once), and we cannot tell which of two results is right, so they are kept and counted | Built |
| 7 | Blank STOP means ongoing; blank UNITS is allowed for text results | Blanks have different meanings by column, so there is no blanket "fill or drop" rule | Built |
| 8 | STOP before START (70 prescriptions, 33 patients, 2 to 6 days apart): keep the row, set STOP to blank, flag `stop_invalid`, log the original | Dropping loses a real prescription; swapping invents a start date. The flag stops the blank being read as "ongoing". No patient's first record of a drug is affected, so no drug count changes | Built |
| 9 | Records after death (2,081 observations, 141 prescriptions): keep and flag `after_death`; report those over 60 days separately | 1,502 are causes of death (within 15 days), 525 are calculated yearly scores (336 of them over 60 days), and the other 54 plus all 141 prescriptions are exactly one day after. OHDSI's quality check also allows 60 days | Built |
| 10 | Unit spelling: `[iU]/L` becomes `U/L` | Same unit, two spellings | Built |
| 11 | Globulin labelled `g/L`: if the value is plausible as g/dL, fix the label; if plausible as g/L, divide by 10; otherwise reject. Log the original unit | 12,773 rows say g/L with values of 2.0 to 3.5, matching the 10 rows in g/dL (2.4 to 4.0). Checking the value first keeps the rule safe on another dataset | Built |
| 12 | Compute age at each event before shifting dates | A constant shift can cross a different number of leap days, moving a birthday by a day. 83,857 observations fall within a day of a birthday, so this is a real risk | Built |
| 13 | Random pseudonyms and date shifts, stored in a private mapping file outside the output (replaces an earlier plan to derive them with HMAC) | HIPAA's re-identification code rule says a code must not be derived from information about the person. The mapping file keeps IDs stable between runs | Built |
| 14 | Do not publish ECG waveforms (2,144 rows, 406 patients) | Studies re-identify people from ECG traces, and here every trace is unique. Counting does not need them | Built |
| 15 | eGFR labelled `mL/min` becomes `mL/min/{1.73_m2}` (14,640 rows) | This test code is defined per 1.73 m2 of body surface, and those rows say so in their description. Only the label was short | Built |
| 16 | A lab value in a unit we have no rule for is rejected, not guessed | A wrong conversion would silently change results | Built |
| 17 | HbA1c in mmol/mol is converted to %; an HbA1c outside 2 to 25% is rejected | 48 mmol/mol is a normal reading, but 48% is impossible | Built |
| 18 | Drug names are reduced to ingredients by text rules plus a short list of brand names | 28,065 metformin rows never say just "metformin". Combination drugs keep every ingredient, so they are found under each one | Built |
| 19 | The privacy stage lists the columns that may leave, not the ones to remove | A column added later stays private until someone decides otherwise | Built |
| 20 | Nothing is published unless every privacy check passes, and the old copy is deleted first | A failed run must not leak, or leave stale data looking current | Built |
| 21 | Researchers get a separate database file | The web server never opens the file holding real identities, so a bug there cannot expose them | Built |
| 22 | Ages of 90 and over are shown as 90, and those 525 patients' birth dates are withheld | HIPAA groups them because so few people are that old. The cost: questions about ages above 90 cannot be answered | Built |
| 23 | Shifts are 1 to 365 days, earlier or later, never 0 | Keeps dates roughly in the right period for research. The cost: the year is only hidden to within one year | Built |
| 24 | Questions are JSON blocks joined by all / any / none, not SQL or plain English | Raw SQL cannot be made safe to accept, and an AI could misread a question and return a wrong number that looks right. The cost: only questions the blocks can express | Built |
| 25 | An unknown field is an error, never ignored | Ignoring it would answer a different question without saying so | Built |
| 26 | Researcher input only ever becomes an SQL parameter | There is no text to inject SQL into | Built |
| 27 | We store age at a patient's last record, not their age today | An age tied to a real calendar date, next to a shifted birth date, would give away part of the shift | Built |
| 28 | Three extra privacy rules on top of refusing counts under 10, tested by attacking ourselves | With only the brief's rule, our attacker exposed 170 of 300 patients. See [privacy.md](privacy.md) | Built |
| 29 | A nearly repeated question gets the earlier count, marked approximate, instead of a refusal | A refusal only when the groups differ would itself reveal that they differ | Built |
| 30 | The live attack demo runs on a made-up town of 604 people | Attacking the research data live would need an unprotected way in, which is exactly what we are preventing | Built |
| 31 | The hackathon question is answered first when the server starts | Otherwise an earlier similar question could turn its exact answer into an approximate one | Built |
| 32 | The page repeats each question in plain English | A researcher can see a misunderstanding before trusting the number | Built |
| 33 | Withhold two quality-of-life scores, QALY and DALY (46,354 rows) | Added together they give a patient's exact age, even above 90, which would undo decision 22. We learned this from another team's public notes and confirmed it: 2,763 pairs gave an age above 90 | Built |
| 34 | Compare against the common fix, not only against the brief's rule | Beating only the weakest defence would prove little | Built |
| 35 | The demo shows exactly who each question matches, as figures in a crowd | It makes the attack easy to see. This is safe only because the town is made up: the research API never returns who matched | Built |
| 36 | One 3D scene (Three.js) sits behind every page, with a flat drawing as fallback | The searchlight shows the idea directly: an attack narrows the light to one person, and our protection never lets it land on fewer than ten. Pages only describe a view, so none of them depend on 3D | Built |
| 37 | The guard answers one question at a time, and people with the start event count as a group even if they match no condition | Two similar questions sent together could otherwise both get exact counts, and a few people left out by every condition would go unnoticed | Built |
| 38 | Random questions are answered twice, by SQL and by plain loops that share no code with it | Hand-picked tests missed a real bug in "first" and "latest". Random ones found it | Built |

## How the query engine was checked

Nine questions of different kinds were answered twice: by the engine on the private
data, and by plain Python on the raw CSV files. All nine counts matched. The tests
repeat the same idea with four made-up patients whose answers can be worked out by hand.

## Research question: how sensitive is the answer?

Two independent implementations (DuckDB SQL and plain Python) agree on **66**.

| Rule | Patients |
|---|---|
| As asked: above 5.7, on a later day | **66** |
| If same-day tests counted | 70 |
| If exactly 5.7 counted | 68 |

All 215 metformin patients were adults at first metformin (youngest 22) and have a
type 2 diabetes diagnosis, so the test date and threshold decide this answer.

## Real systems we compared against

- MIMIC-IV (hospital research database): random patient IDs, one date shift per patient, ages over 89 grouped. https://physionet.org/content/mimiciv/
- OHDSI Data Quality Dashboard: start/end order and after-death checks. https://ohdsi.github.io/DataQualityDashboard/
- OpenSAFELY: small counts hidden, then rounding, because overlapping queries can reveal people. https://docs.opensafely.org/outputs/sdc/
- HHS guidance on HIPAA de-identification. https://www.hhs.gov/hipaa/for-professionals/privacy/special-topics/de-identification/
