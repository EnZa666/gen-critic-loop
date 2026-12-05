# gen-critic-loop

`gen-critic-loop` is a TypeScript CLI harness that repeatedly sends a generation or rewriting task through a **Generator** agent and a **Critic** agent.

The Generator creates or rewrites content from raw source material. The Critic returns a structured verdict and, when the content fails, remediation directives. Those directives are passed back to the Generator on the next round.

The project is domain-neutral. It can work with any text-generation task by supplying a target context, source material, and a matching pair of agents. The repository includes a product-copy example and a bundled example agent configuration.

## How It Works

1. Read the target, source material, and agent configuration.
2. Initialize `session-state.md`.
3. Run the configured Generator agent with:
   - `target_role`
   - `raw_experience`
   - `remediation_context`
4. Send the generated text to the configured Critic agent.
5. Validate the Critic response against `CriticVerdictSchema`.
6. If `validationPassed` is `true`, save the generated draft and stop.
7. Otherwise, feed the Critic's remediation directives into the Generator and repeat.
8. Stop after five rounds if the Critic never passes.

The Critic verdict contains:

- `validationPassed`: whether the draft satisfies the task
- `score`: a score from `0` to `100`
- `remediationDirectives`: instructions for the next generation round

A failed verdict must contain at least one remediation directive.

## Setup

Requirements:

- Node.js 18 or newer
- A running OpenAI-compatible LLM gateway
- The sibling `../llm-gateway` package referenced in `package.json`

Install dependencies:

```bash
npm install
```

Create the local environment file:

```bash
cp .env.example .env
```

On Windows Command Prompt, PowerShell, or without `cp`, copy `.env.example` to `.env` manually.

Set the gateway credentials in `.env`:

```dotenv
API_KEY="your-router-secret-token"
BASE_URL="https://your-custom-free-llm-router-endpoint.com/v1"
```

The `.env` file is ignored by Git. `API_KEY` and `BASE_URL` must both be provided.

## Run

Run with the default agents:

```bash
npm start
```

This uses:

- Target role: `Senior Software Engineer`
- Raw experience: three built-in example bullets
- Agents file: `agents.json`
- Generator: `cv-generator`
- Critic: `cv-critic`

These names are implementation identifiers for the bundled example configuration; they do not constrain the harness to any one content type.

Override the inputs and agent names:

```bash
npm start -- \
  --target-role "Checkout service migration brief" \
  --raw-experience "Migrated the checkout service; cut deployment time by 40%" \
  --agents-file agents.json \
  --generator-agent cv-generator \
  --critic-agent cv-critic
```

Read raw experience from a file:

```bash
npm start -- \
  --target-role "Checkout service migration brief" \
  --raw-experience-file ./experience.md \
  --agents-file agents.json \
  --generator-agent cv-generator \
  --critic-agent cv-critic
```

## CLI Options

| Option | Default | Purpose |
|---|---|---|
| `--target-role` | `Senior Software Engineer` | Target audience or desired outcome supplied to the Generator and Critic |
| `--raw-experience` | Built-in example bullets | Inline source material |
| `--raw-experience-file` | None | Read source material from a UTF-8 file |
| `--agents-file` | `agents.json` | Agent configuration JSON |
| `--generator-agent` | `cv-generator` | Generator agent key |
| `--critic-agent` | `cv-critic` | Critic agent key |

If `--raw-experience-file` is present, it replaces `--raw-experience`.

## Agent Configuration

Agent files are loaded through `GatewayConfigLoader` from `llm-gateway`. An agent entry defines its provider, model, generation settings, system rules, and optional instruction template:

```json
{
  "agents": {
    "writer": {
      "provider_package": "@ai-sdk/openai",
      "provider_factory_method": "createOpenAI",
      "model_identifier": "model-name",
      "settings": {
        "temperature": 0.7,
        "max_tokens": 2048
      },
      "system_rules": "You are an expert writer.",
      "instruction_template": "Target: {{target_role}}\n\nSource: {{raw_experience}}\n\nRevision: {{remediation_context}}"
    }
  }
}
```

The Harness uses these template variables for Generator calls:

| Variable | Value |
|---|---|
| `{{target_role}}` | Value from `--target-role` |
| `{{raw_experience}}` | Inline text or file contents |
| `{{remediation_context}}` | Critic directives, or “None. First iteration.” on round one |

The Critic receives a plain instruction containing the target and the Generator's latest text. It must return a response compatible with `CriticVerdictSchema`.

## Outputs

Each run writes:

- `session-state.md`: round-by-round results, drafts, directives, status, and accumulated gateway telemetry
- `output-<timestamp>.md`: the final accepted draft

If a round passes, the passing draft becomes the final output. If the round ceiling is reached without a pass, the harness saves the draft with the highest Critic score seen across all rounds.

The default ignored output patterns keep transient run data out of Git:

- `session-state.md`
- `output-*.md`
- `.env`
- `node_modules/`
- `dist/`

## Product-Listing Example

`samples/product-listing/` contains a complete alternate agent pair:

- `listing-generator`: writes an Amazon-style title, bullets, and description
- `listing-critic`: audits conversion criteria and expects a passing score of at least `90`

Run it from the repository root:

```bash
npm start -- \
  --target-role "Amazon listing targeting programmers, writers, and home-office professionals who want a quiet tactile keyboard under $100" \
  --raw-experience-file samples/product-listing/raw-input.md \
  --agents-file samples/product-listing/agents.json \
  --generator-agent listing-generator \
  --critic-agent listing-critic
```

See [the sample README](samples/product-listing/README.md) for more context.

## Build

Compile strict TypeScript to `dist/`:

```bash
npm run build
```

## Project Layout

| Path | Purpose |
|---|---|
| `src/index.ts` | CLI parsing, generation loop, logging, and output files |
| `src/schemas.ts` | Zod schema for validated Critic verdicts |
| `agents.json` | Bundled example Generator and Critic configuration |
| `samples/product-listing/` | Alternate product-listing Generator and Critic example |
| `session-state.md` | Latest run log; replaced at the start of each run |
| `output-*.md` | Timestamped final drafts |
