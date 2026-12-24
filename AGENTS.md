# Agent instructions

Element Sand is a falling-sand toy: Vite + TypeScript + Canvas `ImageData`, with no runtime dependencies.

## Shipping changes

- **Always push all completed changes directly to the `main` branch.** Do not leave finished work on a feature branch or uncommitted.
- **Changes must build cleanly.** Before pushing, run `npm test` and `npm run build`; both must pass without errors.
- **Every push to `main` deploys automatically to GitHub Pages** through `.github/workflows/deploy.yml`. After pushing, confirm the run succeeded (`gh run watch`) and that https://krugou.github.io/element-sand/ loads. If the deployment fails, fix it straight away.
- Keep `base: './'` in `vite.config.ts`; absolute asset paths break under the Pages sub-path.

## Code map

- `src/simulation.ts`: grid and element rules. No DOM access, so tests can run it in Node.
- `src/renderer.ts`: colour lookup table, `Uint32Array` pixel buffer and fire glow.
- `src/main.ts`: toolbar, pointer and keyboard input, fixed 60 Hz loop.
- `tests/simulation.test.ts`: behaviour tests for the element rules.

## Conventions

- Keep the step and render loops free of allocations; they touch every cell every frame.
- When adding an element, update its rules, its colours, the toolbar list and the tests.
- Use only erasable TypeScript syntax (no `enum`), because Node runs the tests directly.
