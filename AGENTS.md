# Repository Guidelines

## Project Structure & Module Organization
- `server/` holds the Node.js backend (Express, Socket.io, services, database, and API routes).
- `client/` contains the browser app (HTML, `client/js/`, and `client/css/`).
- `shared/` is for shared logic/constants used across client and server.
- `scripts/` includes database and data utilities like `init-database.js`, `seed-database.js`, and `build-dictionary.js`.
- `data/` stores local data artifacts; `schema.sql` is the PostgreSQL schema reference.

## Build, Test, and Development Commands
- `npm install` installs dependencies.
- `npm run dev` runs the server in watch mode (`node --watch server/index.js`).
- `npm start` runs the server without watch mode.
- `node scripts/init-database.js` initializes the PostgreSQL schema.
- `npm run seed` seeds the database with initial data.
- `npm run build-dictionary` builds the word dictionary used by the app.
- `npm test` currently exits with an error placeholder; no test runner is wired yet.

## Coding Style & Naming Conventions
- JavaScript uses 2-space indentation and semicolons (follow the existing patterns in `server/` and `client/js/`).
- Prefer `camelCase` for variables/functions, `PascalCase` for classes, and `UPPER_SNAKE_CASE` for constants.
- There is no configured linter or formatter; keep changes consistent with nearby code.

## Testing Guidelines
- No test framework is configured yet. If you add tests, document the runner and add a working `npm test`.
- Suggested naming: place tests alongside code or in a `tests/` directory with `.test.js` suffix.

## Commit & Pull Request Guidelines
- Git history only shows “Initial commit”; no established convention exists yet.
- Use clear, imperative commit subjects (e.g., “Fix session recovery flow”).
- PRs should include a short summary, linked issues, and any schema or migration notes.
- Include screenshots or screen recordings for UI changes in `client/`.

## Security & Configuration Tips
- Environment configuration lives in `.env`; keep secrets out of commits.
- PostgreSQL and Redis must be available for a full run; verify connection settings before starting.
