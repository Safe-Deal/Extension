---
name: verify-review-summary
description: Formally check that the Safe Deal Reviews panel shows only its own product's review summary, across tabs, navigation, overlapping requests and failures. Use before and after changing reviews-worker.ts, ReviewSummaryState.ts, Reviews.tsx, the review cache, or the Pegasus store sync, and when a shopper sees the wrong reviews, a stuck spinner or a review error that will not go away.
---

# Verify the review summary

The service worker keeps one `ReviewSummaryState`, with an entry per product, and broadcasts it to every tab. This skill checks what each tab's Reviews panel ends up showing. Run it from anywhere in the repo:

```bash
node .claude/skills/verify-review-summary/check.mjs
```

It exits 0 when every result is as recorded below. The first run downloads a pinned TLC and Java runtime into `.tmp/verify-review-summary/tools`. It needs macOS or Linux and `node_modules`.

## The rules

"Settled" means no request and no store update is still on its way.

| Rule          | In plain words                                                             | Harm when it breaks                                 |
| ------------- | -------------------------------------------------------------------------- | --------------------------------------------------- |
| `OwnReviews`  | A panel never shows another product's reviews, not even for a moment.      | A shopper buys X because of Y's reviews.            |
| `OwnError`    | A settled panel shows an error only if its product's latest answer failed. | One failure hides good summaries on later products. |
| `GetsAnswer`  | A settled panel shows reviews or an error, not a spinner or nothing.       | The shopper waits forever.                          |
| `CacheHonest` | The cache never answers a product with another product's reviews.          | Wrong reviews for as long as the entry is cached.   |

All four hold, so there are no known findings. If a change breaks one, never weaken the rule to silence it.

## History

Until 2026-12-26 the store held one `reviewData`, `isLoading` and `error` for all tabs. That broke `OwnReviews` (two tabs, and leaving a product before its summary arrived) and `OwnError` (one failure stayed on screen for later products). All three were seen in the built extension on real AliExpress items. The `variant-shared-store-*` runs keep that design as broken variants.

## Does my change touch this?

Sync commit: `d4e8671`

The model was last confirmed to describe the code at that commit. The check prints `REVIEW` when a file below differs from it, including uncommitted edits.

| File                                                                      | What the model takes from it                                                             | In the model                  | Replayed |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------- | -------- |
| `src/e-commerce/reviews/reviews-worker.ts`                                | `reviewsSummaryWorker` up to its first `await`, or to the end on a cache hit             | `Start`                       | yes      |
|                                                                           | The same function after the reviews service answers or throws                            | `Finish`                      | yes      |
|                                                                           | Both failure paths: an error returned by the service, and one thrown                     | `Finish`                      | yes      |
|                                                                           | `cachingKey`, which is also the store key, and what is cached                            | `Key`, `cache`                | yes      |
| `src/store/ReviewSummaryState.ts`                                         | One entry per product: loading, ready or failed                                          | `store`, `Slot`               | yes      |
| `src/e-commerce/client/components/product/components/Reviews/Reviews.tsx` | Request on mount, and reading only its own product's entry                               | `OpenPage`, `Reopen`, `Shown` | yes      |
| `src/utils/pegasus/store/src/initPegasusStoreBackend.ts`                  | One patch per key that a `set` changes                                                   | `Broadcast`                   | yes      |
| `src/utils/pegasus/store/src/strategies/shallowDiff/diff.ts`              | A new entry object counts as a change                                                    | `Broadcast`                   | yes      |
| `src/utils/pegasus/store/src/strategies/shallowDiff/patch.ts`             | A patch overwrites one key                                                               | `Set`                         | yes      |
| `src/utils/pegasus/store/src/PegasusStore.ts`                             | A page starts from a snapshot, then applies patches                                      | `OpenPage`, `Deliver`         | yes      |
| `src/utils/pegasus/store-zustand/src/initPegasusZustandStoreBackend.ts`   | The worker's store is the source                                                         | `store`                       | yes      |
| `src/utils/pegasus/store-zustand/src/pegasusZustandStoreReady.ts`         | Each page keeps its own copy                                                             | `view`                        | yes      |
| `src/utils/cashing/memoryCache.ts`                                        | A stored summary is returned as is                                                       | `cache`                       | yes      |
| `src/utils/pegasus/transport/background.ts`                               | `routeEvent` sends to every connected tab, in order                                      | `Broadcast`, `wire`           | no       |
| `src/utils/pegasus/transport/src/BroadcastEventRuntime.ts`                | Hands each patch to the page's listener, in order                                        | `Deliver`, `wire`             | no       |
| `src/e-commerce/client/components/toolbar/FloatingToolbar.tsx`            | The panel stays mounted until collapsed, also while its browser tab is in the background | `Reopen`                      | no       |

The check cannot see a change in a "no" row. Read the code against the model yourself.

## How it works

- `ReviewSummary.tla` models the design. TLC tries every order of steps in each scope listed in `check.mjs`.
- `replay.test.tsx` takes every behaviour TLC finds in a small scope and performs it on the real worker, store sync and `Reviews` component. A behaviour with a failure runs twice, once with a returned error and once with a thrown one. After each step it compares what every panel shows and how many patches were sent. It replaces only the message transport and the reviews services.

TLC never reads the TypeScript, so the replay is what notices a code change.

## Read the result

| Line                         | Meaning                                                                                                       | Do                                                                                                  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `HOLDS`, `CAUGHT`, `MATCHES` | As expected. `CAUGHT` lines are deliberately broken designs, there to prove that the rules can fail.          | Nothing                                                                                             |
| `FINDING`                    | A bug listed in `KNOWN_FINDINGS` is still there. The list is empty today.                                     | Report it as open, not as a pass                                                                    |
| `DIFFERS`                    | The real code no longer does what the model says. The steps, the model's screen and the code's screen follow. | See below                                                                                           |
| `BROKEN`                     | A rule that held is now broken in the model.                                                                  | See below                                                                                           |
| `CHANGED`                    | A known finding or broken variant no longer breaks.                                                           | If you fixed the bug, update the check. Otherwise the model lost the ability to fail, so restore it |
| `REVIEW`                     | Covered code changed since the sync commit.                                                                   | Compare it with the model, then move the sync commit                                                |
| `ERROR`                      | A tool failed.                                                                                                | Read the named output file                                                                          |

**`DIFFERS`: bug or intended change?** Read the last step. If a shopper should not see the `code:` line, the change is a bug, so fix the code. If the new behavior is intended, update the model until the replay matches, then see whether the rules still hold.

**Read every model result with the pstack `statechart` skill**, whether it is a finding, a new break or a pass. Read its `SKILL.md` and follow it, because it runs only when typed. Each run's spec and config are in `.tmp/verify-review-summary/runs/<name>/`. The TLC jar and Java runtime that this check installed are in `.tmp/verify-review-summary/tools/`, in case it asks for them. For `FINDING` and `BROKEN` it gives the shortest path to the break in plain words. For a pass it draws how the panels move between states, but only in the small scopes, `one-at-a-time` and `failures`. `everything` is too large to draw.

**`BROKEN`: bug or modeling error?** Take the shortest path and perform it on the real code, as `replay.test.tsx` does or in the browser with `verify-safe-deal`. If the code does not do it, the model is wrong.

## Update it after an intended change

1. Change the matching action in `ReviewSummary.tla`. Keep what is one uninterrupted step in the code as one step in the model: a worker step runs from one `await` to the next.
2. Run the check until the replay prints `MATCHES`. Until then the model does not describe the code.
3. If you find a bug you will not fix yet, add it to `KNOWN_FINDINGS` in `check.mjs` with the rule it breaks in `breaks`, take that rule out of the affected `HOLDS` runs, and describe it here.
4. If you add a rule, add a broken variant too, and see it fail.
5. Update the coverage table. Move the sync commit only after you have confirmed that the model describes the code at the new commit, including the "no" rows.

## What a pass does not cover

- **Bounds.** Two products, two tabs, at most three panel openings per run. The replay uses two openings, and each tab applies its patches at once.
- **Before things settle.** `OwnError` and `GetsAnswer` only judge a settled panel. A newly opened page can briefly show its product's earlier result before the spinner appears.
- **Store size.** Entries are never removed, so the store grows with each product until the service worker stops.
- **Worker restarts.** The panel asks the restarted worker once, then shows an error. The model has no restarts, so check this with the `reviews-worker-restart` journey of `verify-safe-deal`.
- **Left out.** Cache expiry and eviction, the "Try again" button and unavailable reviews, two panels on one page, a page that changes product without loading again, and lost messages.
- **Other stores.** `SupplierState`, `ShutafState`, `AntiScamState` and others also share state between tabs and are not checked here.
- **Content.** It checks whose reviews are shown, not whether the summary is right.
