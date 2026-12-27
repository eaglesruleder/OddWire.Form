# OotA - Chapter 2: Into Darkness

`5etools.json` lists the monsters and encounter tables fetched from 5etools at install; `db/` holds only the hand-written `terrain-or-creature` table. After changing them or the form, rebundle from the client directory:

```sh
node tools/bundle-form.mjs src/mods/5etools/forms/oota-session2
```

Form Manager discovers the adjacent `oota-session2.zip` through the 5etools package glob. Use **Install** or **Refresh** to load the form and its bundled instance.
