# OddWire.Form Client

React 19 + TypeScript + Vite client for the OddWire.Form dynamic form runtime.

## Runtime Shape

The client owns the product behaviour:
- `BrowserRouter` routes `/`, `/form/:formId/:instanceId?`, and `/settings`
- `ContextsProvider` initialises form, instance, and lookup stores
- form definitions are JSON control trees
- instances are sparse `param`-keyed overlays
- `ControlList` walks a control scope and groups adjacent tabs
- `ControlItem` resolves a form control with the instance overlay and dispatches by `type`
- lookup-backed radio/dropdown controls read from the aggregated lookup DB
- looper controls render row-scoped child instances from a template control list
- settings manage global lookup tables, bundled form installs, and monster imports

All persistence is browser-local through `localforage`. The server does not provide form APIs.

## Source Map

- `src/App.tsx` - routes and context provider
- `src/_context/` - stores, types, seed data
- `src/form/FormPage.tsx` - load/render/save active form instance
- `src/landing/` - form and instance picker
- `src/settings/` - DB Manager and Form Manager
- `src/_components/layout/` - strip shell
- `src/_components/controllist/` - renderer, lookup resolver, controls
- `src/mods/5etools/` - monster and spell data mappers/importers
- `public/style/` - global keyword CSS

## Commands

```powershell
npm run dev
npm run build
npm run lint
```

`npm run build` runs `tsc -b` and then `vite build`. `npm run verify:package` packs the library and runs the integration tests and build in the isolated consumer fixture under `tests/consumer/`.

## Embedded package

`npm run build:package` creates the installable library in `dist-package/`; `npm pack` runs that
build automatically and produces the artifact a host installs. React and ReactDOM are peer
dependencies, so an embedding application keeps ownership of its one React tree.

The package is `ControlForm` and everything below it. It has no router, browser storage, settings or
bundled forms: the host manages its own form, table, model and instance definitions and passes them in.

```tsx
import { useState } from 'react';
import { ControlForm, type FormInstance } from 'oddwire.form.client';
import 'oddwire.form.client/styles.css';

import { form, db, models, savedCharacter } from './myForms';

export function Character()
{
    const [character, setCharacter] = useState<FormInstance>(savedCharacter);

    return <ControlForm form={form} instance={character} onChange={setCharacter} db={db} models={models} />;
}
```

| Prop | Purpose |
|---|---|
| `form` | The form definition |
| `instance` | The current values; replace it to show other values |
| `onChange` | Receives the whole edited instance, for the host to keep and pass back. Leave it out for a read-only form |
| `db` | Lookup tables by name, for `dbOptions` |
| `models` | Model definitions by id, for `model` controls |
| `images` | Where captured images are stored. Without it, images still show but the upload and draw buttons are hidden |
| `readonly` | Read-only even with `onChange` |
| `prependRootTabs`, `defaultRootTab` | Host content as extra tabs, when the form has root tabs |

Form ZIPs, `5etools.json`, updates, autosave and PDF export belong to the web app and are not in the package.
Import `oddwire.form.client/styles.css` once in the host application; it includes Bootstrap.
`npm run verify:package` fails if web app code gets into the package.

## Form package lookup tables

A form ZIP can include `db/Difficulty.json` alongside `form.json`:

```json
{ "schema": [{ "type": "text", "param": "id" }, { "type": "text", "param": "name" }],
  "rows": [{ "id": "easy", "name": "Easy" }] }
```

A control can use `"dbOptions": { "table": "Difficulty", "valueParam": "id", "labelParam": "name" }`. The filename supplies the table name. Installing or refreshing the package replaces the form's entire local table scope. A local table replaces a same-named global table by default.

To inherit and override individual global rows, use `"mergeMode": "overlay"` and declare a `"primaryKey"` on the overlay or its global base. For example, `db/Example.json` can contain:

```json
{
  "mergeMode": "overlay",
  "primaryKey": "id",
  "rows": [{ "id": "sample", "name": "Local label" }]
}
```

Omit `schema` to inherit global columns. Missing row fields inherit, and explicit values such as `null` and `""` replace global values. The merged table is visible only in the consuming form.

To convert an existing JSON table, create a map such as `difficulty-map.json`:

```json
{
  "rows": "/tables/0/rows",
  "fields": {
    "id": "/0",
    "name": "/1"
  }
}
```

Run this from the client directory. The output file must be new, and its parent directory must already exist.

```sh
node tools/map-lookup-table.mjs source.json difficulty-map.json db/Difficulty.json
```

`rows` is a JSON Pointer into the source document. Use `""` if the document itself is the row array.
Each key in `fields` becomes a FormDB column, and its pointer starts at the current row.
For object rows, use paths such as `/code` or `/details/name` instead of numeric indices.
The mapper generates text schema columns, preserves the original JSON values (including arrays and objects),
and reports missing fields with the row number. It leaves source markup as supplied. Put the result under
`db/` in the form ZIP.

## Form package values and images

Set `"packageFormat": 2` in `manifest.json`. A direct `values/<param>.txt`, `.json`, `.png`, or `.jpg`
assigns a compatible control default by param. Saved instance values keep precedence. Put reusable pictures under
`images/` and reference them in an authored image value with `{ "src": "portraits/token.png" }`.
The source is relative to `images/`. Form defaults, packaged models, image fields in lookup rows, and bundled
instances can share one stored image. Keep the source files with the package for portability.

An unmarked package keeps the legacy `images/<param>` assignment. Update a legacy package by moving those
implicit defaults to `values/` before setting format 2.
