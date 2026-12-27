# Mini Clinical Data Platform

Turns raw patient records into a clean, private dataset that researchers can
count but never read. Built for the Dumroo Hackathon 2026, Problem 3.

## Setup

Needs Node.js 20 or later.

```
npm install
npm run pipeline -- --data <folder with the four CSV files>
```

This creates two folders:

- `output/research.duckdb`: the clean, private dataset. Written only if every privacy check passes.
- `private/`: the raw data and the file linking made-up IDs to real ones. **Never share this folder.**

## Tests

```
npm test
```

## Documents

- [Asking a question](docs/questions.md)
- [Design decisions](docs/decisions.md)
- [AI log](docs/ai-log.md)
