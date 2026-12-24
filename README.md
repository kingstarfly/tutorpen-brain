# TutorPen Brain

A little clarity for maths working. Take a photo of a practice page; TutorPen
Brain circles the first line that goes wrong, asks one question, checks every
number, and writes a fresh try with a proven answer.

Build Break Iteration 2. Partner map: [hackathon.md](hackathon.md).

## Run it

```sh
pnpm install
CONVEX_AGENT_MODE=anonymous npx convex dev   # local backend, no account
pnpm dev                                     # http://localhost:5173
```

Press **Judge Demo**. It works with no keys. To turn partners on, set any of
these on the Convex deployment (`npx convex env set NAME value`), never in Git:

| Variable              | Enables                                                        |
| --------------------- | -------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`   | Live reading of uploaded photos                                |
| `DAYTONA_API_KEY`     | SymPy verification in a Daytona sandbox                        |
| `SUPERMEMORY_API_KEY` | Long-term misconception memory                                 |
| `FIRECRAWL_API_KEY`   | Live MOE/SEAB grounding (`keyless` uses Firecrawl's free tier) |
| `BUDGET_MICRO_USD`    | Model spend cap (default 3000000 = US$3)                       |

## Check it

```sh
pnpm check && pnpm format:check && pnpm test && pnpm test:e2e
pnpm samples   # regenerate the fictional sample pages and their hashes
```
