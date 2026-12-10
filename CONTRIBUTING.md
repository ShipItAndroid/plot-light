# Contributing to Plotlight

Thanks for helping. Small, focused pull requests are easiest to review.

## Plant data

`data/plants/plants.json` holds the plant list. Each plant needs:

- `sunMinHours` (and `sunMaxHours` for plants that scorch), `soils`, `drainage`, `heightM`, `windTolerant`
- perennials: `zoneMin` and `zoneMax` (USDA)
- frost-tender annuals: `daysToHarvest`
- `source`: a page that backs the values, such as a university extension or botanic garden page

Change a value only with a source in the pull request. `npm test` checks the list for missing fields.

## Code

- `npm test` must pass. Add a test for any change to sun, climate or plant matching.
- Run `npm run e2e` after changing the app (see README).
- Keep every word a person reads plain and short. Every screen needs its loading, empty and error states.
- No tracking, no accounts, no ads. The app must keep working with only a browser.

## Licensing

By contributing you agree your code is licensed under Apache-2.0 and plant data under CC BY-SA 4.0.
