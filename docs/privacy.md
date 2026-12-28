# Attacking our own system

The brief asks us to refuse counts under 10, and to explain how we would handle several
queries that together reveal one person. We built that second part, then measured it.

## The problem

Refusing small counts is not enough. An attacker who knows a few facts about someone
can ask for a large group, then the same group without that person:

1. How many patients are there? 3,539
2. How many do not match the person's description? 3,538, so exactly one person does
3. Ask both again for patients with diabetes. If the counts differ by 1, they have it

Every count is far above 10, so nothing is refused.

## Our three extra rules

1. **Small groups.** The blocks in a question divide patients into groups. If any group
   has 1 to 9 people, the question is refused, however large its count. The rule looks at
   how specific the question is, so the refusal is the same whether or not the person has
   the secret.
2. **Nearly the same patients.** If the matching patients differ by fewer than 10 people
   from an earlier answer, that earlier count is repeated and marked approximate. A
   difference of 0 is treated like 1 to 9, so nobody can tell them apart.
3. **Nearly equal limits.** "Weight above 71.2" and "weight above 71.4" may have only one
   person between them. If a condition is that close to one already used for the same test,
   drug or diagnosis, the question is refused.

## Results

300 patients, chosen at random. The attacker knows each one's sex, race, ethnicity, age,
whether they are alive, two diagnoses and latest weight, and wants to know whether they
have type 2 diabetes. Each patient starts with a clean question history, which favours
the attacker. "Exposed" means the attack proved it had found one person and got the
answer right.

| Attack | Only refusing under 10 | With our rules |
|---|---|---|
| Subtract | 170 of 300 | 0 |
| Subtract, disguised | 170 of 300 | 0 |
| Three-way split | 170 of 300 | 0 |
| Exact measurement | 20 of 300 | **1** |

Run them yourself: `npm run attack -- --targets 50`. The sample follows the random IDs, so
each new installation attacks different patients and the numbers will vary a little.

## What still gets through

**Exact measurement, in one case.** The attacker compares counts just below and just above
someone's exact weight. Rule 3 stops this when few people share that weight. In the one case
that got through, 13 people weighed exactly 86.6 kg, so the limits looked safely apart. But
the other 12 were men, and splitting by sex left one woman. Checking every pair of
conditions would close this, at the cost of refusing many more ordinary questions.

**Restarting the server.** Rules 2 and 3 remember earlier questions in memory only, so a
restart clears them. A real deployment would store them.

**Groups of 10 or more.** If all 12 people matching a description lack a disease, an
attacker learns that about each of them.

**The guard costs something.** Very specific questions are refused, and a question close
to an earlier one gets an approximate count or a refusal.

**It is not a mathematical guarantee.** These are four attacks, not every attack. The
strongest known protection is differential privacy: adding random noise and limiting how
much one person can ask. We left it out because the brief needs an exact answer.
