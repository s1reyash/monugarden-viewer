# Contributing to the MonuGarden Viewer

Families walk this garden on their phones, often on a hard day. So the bar is simple: it has to be easy and calm to use, and it has to work on a cheap phone.

## Ways to help (easiest first)

1. **Test it on your phone.** Open it, walk around, and report anything that's slow, hard to tap or confusing. Include the phone model and browser.
2. **Report a bug.** Use the *Bug report* form, and include a screenshot and the link you were on (`?d=` tells us the display).
3. **Fix something.** Pick an issue labeled `good first issue`, comment that you're taking it, and send a pull request.

Questions go in [Discussions](../../discussions).

## Run and test

```
python3 -m http.server 8080        # open http://localhost:8080/
node --test tests/*.test.mjs       # Node 22, nothing to install
```

## Before you send a pull request

- **One fix per pull request.** Small ones get merged fast.
- **Keep the logic pure where it already is.** `tour.js`, `photo.js`, `cruz.js` and `upright.js` don't use three.js or the page, so the tests can drive them. Put new logic there and test it.
- **Phones first.** Tap targets stay at 44 x 44 px or bigger, and anything that moves respects "reduce motion".
- **No new outside requests.** No CDNs, trackers or analytics. Everything loads from this folder.
- **No build step.** It stays plain modules that a static server can run.
- **Art:** don't add models or pictures you don't have the rights to. New garden art that should ship here needs a maintainer's OK first (see [ASSETS.md](ASSETS.md)).

## How changes get in

A maintainer reviews every pull request, usually within a day or two. The goal is to merge, so if something needs work, we'll say exactly what.

**One-time sign-off:** on your first pull request, a bot asks you to sign the [Contributor License Agreement](CLA.md) by posting one comment. You keep the copyright in your work. The viewer is released under the [Functional Source License](LICENSE), and each version becomes Apache 2.0 after two years.
