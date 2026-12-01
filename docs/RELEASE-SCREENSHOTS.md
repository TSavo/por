# Release screenshot collection

These captures are committed with the enhancement work in [PR #394](https://github.com/TSavo/por/pull/394). The accompanying QA reports identify the source build and test conditions. Owner-provided captures will be linked here and on the related issues or PRs as they arrive.

## Current candidates

| Feature | Capture | Tracking |
| --- | --- | --- |
| Remembered spell plans | [Expanded native pane](../qa/enhanced-controls-a555c8cbe/spell-plan-expanded.png), [collapsed control](../qa/enhanced-controls-a555c8cbe/spell-plan-collapsed.png) | [#385](https://github.com/TSavo/por/issues/385), [PR #389](https://github.com/TSavo/por/pull/389) |
| Spell information and targeting | [Spell Info](../qa/spell-information/info.png), [native target preview](../qa/spell-information/aim.png) | [#386](https://github.com/TSavo/por/issues/386), [PR #391](https://github.com/TSavo/por/pull/391) |
| Bestiary and purchased lore | [Journal bestiary](../qa/enhanced-controls-9591ca89d/bestiary.png) | [#387](https://github.com/TSavo/por/issues/387), [PR #392](https://github.com/TSavo/por/pull/392) |
| Melee and missile weapons | [Fire controls](../qa/electron-qol-163fa21e9/fire.png), [native ranged Aim](../qa/electron-qol-163fa21e9/fire-aim.png) | [#388](https://github.com/TSavo/por/issues/388), [PR #390](https://github.com/TSavo/por/pull/390) |

## Installed Electron captures

The [final a7ec465 control captures](../qa/electron-controls-a7ec465b7/README.md) include the shipped styling, focused F10, plan scrolling and spell surfaces hidden behind the Journal. The runtime report includes exact served JS and CSS hashes.

The [163fa21e9 capture set](../qa/electron-qol-163fa21e9/README.md) includes the spell plan, lower spell levels, Info, journal, Fire and restored preferences after a full app restart. Its runtime report records the exact package source.

## Before and after reference

The [earlier floating plan](../qa/electron-qol-3b88882dc/spell-plan.png) and [integrated native-pane plan](../qa/enhanced-controls-a555c8cbe/spell-plan-expanded.png) preserve the visual change for review.

Final release-note selections will be made from this collection and the owner's additional captures. Feature idea attribution is maintained in [the credits](FEATURE-CREDITS.md) and [the changelog](../CHANGELOG.md).

## Phlan restoration artwork (#401)

| Evidence | Image | Tracking |
| --- | --- | --- |
| Actual Chrome gameplay, shipped data | [Poisoned river with native event text](../qa/restoration-art/touchup-gameplay/river-barren.png) | [#401](https://github.com/TSavo/por/issues/401), [PR #503](https://github.com/TSavo/por/pull/503), [PR #504](https://github.com/TSavo/por/pull/504) |
| Artwork preview, not a gameplay capture | [Cleared Slums at 768px whole-map scale](../qa/restoration-art/slums-review-768.png) | [#401](https://github.com/TSavo/por/issues/401), [PR #504](https://github.com/TSavo/por/pull/504) |
| Before/after art plates and river pair | [Restoration art review](../qa/restoration-art/README.md) | [PR #500](https://github.com/TSavo/por/pull/500), [PR #504](https://github.com/TSavo/por/pull/504) |

The review includes generation prompts, final asset hashes and the scope of gameplay verification.
Use the gameplay capture for interface claims; use the plate images for artwork comparisons.
