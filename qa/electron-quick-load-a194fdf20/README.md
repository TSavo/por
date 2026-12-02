# Packaged quick save and quick load (a194fdf20)

The staged Linux app (`npm run release:pack -- linux`, 0.1.0-rc.1) under Xvfb, headless, no sandbox:
`POR_PACKAGED_APP=dist/stage/linux/pool-of-radiance-0.1.0-rc.1/pool-of-radiance xvfb-run -a node tools/web/check-packaged-quick-load.mjs`.

- F5 quick saved at 4,12 S (walk-grishnak-inn slot H, imported through Settings).
- A turn, then F8: the native "Quick load: lose play since saving? Yes No" in the command row (packaged-quick-load-ask.png).
- Y: the app restarted its page and loaded the quick save by itself, back at 4,12 S (packaged-quick-loaded.png).
