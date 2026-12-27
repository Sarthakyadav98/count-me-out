# Asking a question

A question is JSON. It has an optional `start` event and lists of blocks:

- `all`: the patient must match every block
- `any`: at least one block
- `none`: not a single block

A block can also be another group, so these can be nested.

## Blocks

| Block | Example |
|---|---|
| Patient | `{ "patient": { "sex": "F", "alive": true, "ageAtLastRecord": { "min": 60 } } }` |
| Diagnosis (SNOMED code) | `{ "diagnosis": "44054006" }` |
| Drug (generic name) | `{ "drug": "metformin" }` |
| Lab or measurement (LOINC code) | `{ "lab": "4548-4", "above": 5.7 }` |

Lab blocks also take `below`, or `is` for text results such as smoking status.

## Options for diagnosis, drug and lab blocks

| Option | Meaning |
|---|---|
| `record` | `any` (default), `first` or `latest`. The record is picked first, then tested |
| `atLeast` | On at least this many different days |
| `timing` | `before_start`, `same_day_as_start` or `after_start` |
| `withinDays` | At most this many days before or after the start |
| `ageAtRecord` | The patient's age on that day, `min` and/or `max` |

`ageAtStart` in a patient block, and `timing`, need a `start` event.

## The hackathon question

```json
{
  "start": { "drug": "metformin", "record": "first" },
  "all": [
    { "patient": { "ageAtStart": { "min": 18 } } },
    { "diagnosis": "44054006" },
    { "lab": "4548-4", "above": 5.7, "timing": "after_start" }
  ]
}
```

## Not supported, on purpose

- Listing patients: only counts are ever returned.
- Calendar dates, such as "in 2015": dates are shifted, so the answer would be wrong.
- Averages and other statistics: they leak in ways that need their own rules.
- Ages above 90: they are grouped.
