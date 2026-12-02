# Fix explains itself (#527)

Done (the reasons and the report). `fixReason` in tools/fix-command.ts reads Fix's own tests:
nobody well is hurt (naming members who are down), or no cleric well enough / no first-level place /
no cleric. `finishFix` keeps a report (casters, cures, each member's gain), cleared at the exploring
menu. The page dims Fix when it would do nothing and F shows the reason in #fix-report.

Not done: the optional healing-items Fix (off by default in the issue) and a "magic does not work
here" reason (no such test in Fix; the rest itself is the game's). Checks: `npm run verify:fix-report`.
