# Model log (build-session economy)

## Current
| type | setting | model version | passes in a row |
|---|---|---|---|
| feature | Opus Medium (one step above the Sonnet Medium default) | claude-opus-5-5 | 0 |

## Results (keep the last 5 per type and setting)
| date | type | setting | model version | pass or rework | note |
|---|---|---|---|---|---|
| 2026-12-05 | feature | Opus Medium | claude-opus-5-5 | pass | 3.0.3: fonts moved out to @resource (1.99 MB -> 1.05 MB); 15 browser checks passed |
| 2026-12-05 | feature | Opus Medium | claude-opus-5-5 | pass | 3.0.4: Support the creators (panel by uploader ID, Support links, finish-notice line) plus Support Nexus Mods (Premium) line, Donations landing, per-theme Support colour; 72 browser checks x3 runs |
| 2026-12-05 | feature | Opus Medium | claude-opus-5-5 | rework | Donations landing missed real Nexus layout (dt/dd, opens on tap); fixed after a live-page check |
