# Contributing

Thanks for your interest in contributing.

## Setup

```bash
git clone https://github.com/surya-stardust/babel-plugin-analytics-hash.git
cd babel-plugin-analytics-hash
npm install
```

## Running tests

```bash
npm test
```

Tests require `@babel/core` and `@babel/preset-react` (listed in devDependencies).

## Making changes

1. Fork the repo and create a branch from `main`.
2. Make your changes in `src/`.
3. Add or update tests in `test/run.js` if behaviour changed.
4. Run `npm test` and make sure everything passes.
5. Open a PR with a clear description of what changed and why.

## Code style

- No external runtime dependencies. The plugin should only depend on `@babel/core` (peer).
- Keep comments concise and useful. Explain *why*, not *what*.
- Prefer early returns over deep nesting.

## Reporting issues

Open an issue on GitHub. Include:
- Your Babel / bundler versions
- Minimal reproduction (a small JSX snippet + config that shows the problem)
- Expected vs actual behaviour
