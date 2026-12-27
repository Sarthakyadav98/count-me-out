# Build plan

Each step is one or more small commits, with tests, and leaves the project working.

1. Ingest: load four files, account for every row
2. Clean: dates, units, drug names, duplicates, unknown patients
3. Privatise: random IDs, date shifting, drop identifying columns, scan for leaks
4. Query engine: patient, diagnosis, drug and lab blocks joined by all / any / none
5. API: Express, input checks, refuse counts under 10, block near-identical groups
6. Proof report: row accounting, rule counts, answer before and after shifting
7. Web page: React + Tailwind question builder, attack lab, proof report
8. Delivery: README, one-page document, demo video, submission
