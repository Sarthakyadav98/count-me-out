# AI log

Tool: Claude.

| When | Used for | What it got wrong | What we changed or rejected |
|---|---|---|---|
| 27 Dec, data profiling | Writing SQL to profile duplicates, units and dates, and to get a baseline answer | The first cohort query crashed: it converted lab values to numbers before filtering to HbA1c, and hit the text value "Cloudy urine (finding)" | Convert safely, and keep a separate numeric column in the clean table |
| 27 Dec, stage 1 | Drafting the ingestion code and its tests, first in Python | It chose Python before asking what the author knew best | Rewrote it in TypeScript, so one language covers everything and the author can change it live |
| 27 Dec, privacy design | Planning fake patient IDs | It planned to compute them from the real IDs. HIPAA's re-identification code rule says a code must not be derived from the person's information | Random IDs in a private mapping file |
| 28 Dec, stage 2 | Drafting the cleaning rules, drug names and tests | It compared results before converting units, so one reading written in two units was flagged as a conflict | A test for globulin caught it; results are now compared after conversion |
| 28 Dec, stage 3 | Drafting the privacy stage, its checks and tests | Its first date check looked at the output to decide which records to compare, so a test missing from the output would have passed unnoticed | The withheld list now decides, and a separate check counts that no record is lost. Tests plant real names and an SSN to prove the leak check fails when it should |
| 28 Dec, query engine | Designing the question format, the SQL builder and tests | It first planned to offer each patient's age at the end of the dataset. Next to a shifted birth date, that would have narrowed down the shift | Uses age at the patient's own last record instead |
| 28 Dec, privacy guard | Writing the guard, four attacks and the measurements | Its first measurement showed 0 for every attack, because all targets shared one question history and protected each other by luck | Each target now gets a clean history. That revealed one patient still exposed, which we report |
| 28 Dec, API and web page | Writing the API, demo town, page and tests | With only two rules, its live demo still exposed people through exact weights, and it had marked that test as skipped | Added a third rule and removed the skip. We then traced the one patient still exposed on the real data, and explain why in privacy.md |
| 28 Dec, looking at public entries | Comparing our approach with other teams' public repositories. No code was copied | It had missed that two published scores add up to a patient's exact age. Another team's notes (LUMEN, by UroojAslamm) pointed this out | Checked it on our data, then withheld both scores. We also added a fifth attack and a comparison with the common fix |
