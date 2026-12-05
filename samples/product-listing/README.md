# Sample: Product Listing Copywriter

Rewrites raw product specs into a conversion-optimised Amazon-style listing.

**Generator** — senior e-commerce copywriter, produces title + 5 bullets + description paragraph  
**Critic** — conversion auditor scoring against 6 criteria (keyword density, quantified benefits, no hollow superlatives, trust signal, use-case scenario, CTA); passes at ≥ 90

## Run

From the `gen-critic-loop/` directory:

```bash
npm start -- \
  --target-role "$(cat samples/product-listing/target-role.txt)" \
  --raw-experience-file samples/product-listing/raw-input.md \
  --agents-file samples/product-listing/agents.json \
  --generator-agent listing-generator \
  --critic-agent listing-critic
```

## Files

| File | Purpose |
|------|---------|
| `agents.json` | Agent config: system rules, model, instruction template |
| `raw-input.md` | Raw product specs (the Generator's source material) |
| `target-role.txt` | Audience + placement context passed as `--target-role` |
