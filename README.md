# kcal 🍽️

A small, local calorie journal. Log each day's meals either **ingredient by ingredient**
(weights or pieces; the app works out the calories) or as a **single total** for meals
you didn't cook yourself.

## Run it

```bash
python3 server.py
```

It opens http://localhost:8642. On macOS you can also double-click `kcal.command`.

You only need Python 3. Nothing to install.

### As a Mac app

```bash
./tools/build-mac-app.sh
```

This builds `kcal.app`, a native macOS app with its own window (no browser involved),
using the icon from `assets/icon.png`, and installs it in `/Applications`. Open it from
Finder, Launchpad, Spotlight or the Dock.

The app runs the server quietly in the background and stops it when you quit (⌘Q or
closing the window). If a server is already running, for example from `kcal.command`,
the app uses it and leaves it running. *File* → *Show Data Folder* opens `data/`.
Server logs go to `~/Library/Logs/kcal.log`.

Building needs Apple's command line tools (`xcode-select --install`). The app's source
is `tools/mac/kcal.swift`. If you move this project folder, run the build script again.
To change the icon, edit `assets/icon.svg`, re-export it as a 1024×1024 PNG to
`assets/icon.png`, then rebuild.

## Where your data lives

Everything is stored in `data/kcal.json` on this computer. The server also keeps one
backup per day in `data/backups/`. You can export or import the whole journal from
the `⋯` menu.

If you open `static/index.html` without the server, the app still works, but it saves
to browser storage only.

## Features

- **Journal**: a plate-shaped ring that fills by meal type, a daily goal, a "kcal left"
  counter, and a Monday-to-Sunday week chart. Click a bar to jump to that day.
- **Two ways to log**:
  - *I cooked it*: pick ingredients from the pantry and enter an amount. For ingredients
    with a portion you can switch between weight and pieces (15 almonds ⇄ 18 g, 1 slice
    of bread, 1 tbsp of oil); the amount converts so the calories stay the same.
  - *Eaten out*: type the total. Meals you've eaten out before can be refilled with one click.
- **Protein**: every ingredient has a protein value (per 100 g/ml or per piece, like its calories),
  so each meal and day shows the grams of protein eaten next to the calories. Eaten-out meals take an
  optional protein number. With your weight entered, the journal shows a daily aim of 1.6 g per kg.
  Ingredients without a value show "protein: not set" in the Pantry, and totals that miss one are
  marked with "+".
- **Exercise**: log calories burned (🔥 button, or `E`). They're added to that day's budget:
  *goal − eaten + burned*. Pick an activity and enter a duration and your weight to get an
  estimate (MET × kg × hours), or type the number from your watch.
- **Body**: enter your sex, age, height, weight and daily activity to get your resting and
  maintenance calories (Mifflin–St Jeor). kcal then estimates how much fat your logged days add
  up to (maintenance + exercise − eaten, at about 7,700 kcal per kg), with a chart of each day's
  deficit or surplus over the last 7 days, 30 days or all time. Days with no meals logged are
  skipped, and today counts once it's over.
  - *Plan your pace*: choose "1 kg every x days" to see the daily deficit (7,700 ÷ x), how much
    to eat, and when you'd reach an optional goal weight. One click sets it as your daily goal.
    It warns you below about 1,200 kcal (women) / 1,500 kcal (men) a day, or faster than ~1% of
    your weight a week.
  - Updating your weight keeps a history of weigh-ins.
- **Pantry**: about 65 common ingredients to start, each with an icon. You can add your own
  (choose from about 140 food icons or paste any emoji), with protein and an optional portion like
  "1 piece = 1.2 g", and edit or delete any of them.
  Past meals keep the values they were logged with.
- **Saved meals**: star any meal (★ Save in the meal form, or on its card in the journal) to keep
  a reusable copy. Saved meals appear as one-click chips when you log a meal, and in the Pantry,
  where you can edit them, create new ones, remove them or *Log today*. Changing a meal you
  logged from a saved meal only changes that day; the toast offers *Update saved meal too* if you
  want the change kept. Editing an ingredient updates every saved meal that uses it.
- Reuse recent meals, "log again today", undo after deleting, light and dark themes.
- Shortcuts: `N` new meal · `E` exercise · `←` `→` change day · `T` today.
