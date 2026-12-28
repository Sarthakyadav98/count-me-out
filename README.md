<img src="web/public/logo.svg" alt="" width="72" />

# Count Me Out: a mini clinical data platform

Turns raw patient records into a clean, private dataset that researchers can
count but never read. Built for the Dumroo Hackathon 2026, Problem 3.

![Our attack page: one person singled out from a crowd of 604](docs/images/attack.png)

**The answer to the research question is 66 patients.**

Refusing small counts is not enough to keep people private. We attacked our own system in
five ways, measured how many patients were exposed, and built a defence that holds up
better than the common one. See [Attacking our own system](docs/privacy.md).

## Setup

Needs Node.js 20 or later.

```
npm install
npm run pipeline -- --data <folder with the four CSV files>
```

Then start the website and open http://localhost:3000:

```
npm start
```

For a public website, `npm run demo` uses 604 made-up patients instead of the research data. Its Proof
page shows the saved totals of our real run, from `docs/results`.

| Page | What it is for |
|---|---|
| Story | How it works, in six short scenes. Start here |
| Attack | Try to discover a made-up person's illness, against three kinds of protection |
| Ask | Count patients in the research data |
| Proof | Every row, every rule and every check |

The pipeline creates two folders:

- `output/research.duckdb`: the clean, private dataset. Written only if every privacy check passes.
- `private/`: the raw data and the file linking made-up IDs to real ones. **Never share this folder.**

## Attack it yourself

```
npm run attack -- --targets 50
```

Or attack made-up people live on the Attack page.

Tries five ways of uncovering one person's diagnosis, against three defences: only refusing
counts under 10, also refusing similar questions, and our rules. See [Attacking our own system](docs/privacy.md).

## Tests

```
npm test
```

269 tests. They cover every cleaning rule at its limits, a leak from each identity column, the five
attacks, and 300 random questions answered a second time without SQL. We also planted six bugs in
the code to check the tests: all six were caught.

## Documents

- [Proposal, one page](docs/proposal.pdf)
- [Asking a question](docs/questions.md)
- [Design decisions](docs/decisions.md)
- [AI log](docs/ai-log.md)
