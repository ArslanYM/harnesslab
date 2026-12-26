# harnesslab report: v1-full

| model | config | pass@1 (95% CI, task bootstrap) | Wilson (naive) | pass^3 | Δ vs full (pp) | $/task | steps | tokens | p50 time | bash-edit % | contaminated |
|---|---|---|---|---|---|---|---|---|---|---|---|
| deepseek-flash | full | 93% [88–97] | [88–96] | 85% | — | $0.0123 | 16.8 | 197.6k | 29.4s | 60% | 0 |
| deepseek-flash | no-feedback | 84% [74–93] | [77–89] | 79% | −9 [−17, −3] | $0.0119 | 17.4 | 187.9k | 29.0s | 58% | 0 |
| deepseek-flash | no-todo | 94% [88–99] | [89–97] | 90% | +1 [−4, +8] | $0.0108 | 13.7 | 155.5k | 24.0s | 59% | 0 |
| deepseek-flash | no-repair | 90% [83–95] | [84–94] | 75% | −3 [−8, +1] | $0.0129 | 16.6 | 202.0k | 29.1s | 55% | 0 |
| deepseek-flash | whole-edit | 88% [81–94] | [82–92] | 79% | −5 [−10, 0] | $0.0136 | 16.6 | 203.5k | 33.2s | 58% | 0 |
| deepseek-flash | baseline | 91% [84–97] | [85–95] | 85% | −2 [−8, +3] | $0.0109 | 14.9 | 161.4k | 25.7s | 59% | 0 |

### Per task (trials passed / trials scored)

| task | deepseek-flash/full | deepseek-flash/no-feedback | deepseek-flash/no-todo | deepseek-flash/no-repair | deepseek-flash/whole-edit | deepseek-flash/baseline |
|---|---|---|---|---|---|---|
| cache-monolith-split | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| cache-snapshot-eviction-bugs | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 2/3 |
| cache-tag-invalidation-feature | 3/3 | 1/3 | 3/3 | 2/3 | 2/3 | 3/3 |
| callbacks-to-async | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| class-to-functions | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| cli-verbose-flag | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| csv-quoted-fields | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| csv-rollup-report-bugs | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| dag-scheduler-spec | 2/3 | 1/3 | 0/3 | 1/3 | 0/3 | 1/3 |
| date-off-by-one | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| dedupe-formatters | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| duration-parse | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| event-emitter-once | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| extract-validators | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| glob-match | 1/3 | 0/3 | 2/3 | 2/3 | 1/3 | 3/3 |
| inline-parser-spec | 1/3 | 0/3 | 3/3 | 2/3 | 1/3 | 1/3 |
| ipv4-cidr-contains | 3/3 | 3/3 | 3/3 | 2/3 | 2/3 | 3/3 |
| jobrunner-resource-pools | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| ledger-account-holds | 3/3 | 0/3 | 2/3 | 1/3 | 2/3 | 3/3 |
| ledger-audit-query-language | 2/3 | 0/3 | 1/3 | 2/3 | 1/3 | 1/3 |
| ledger-balance-discrepancies | 3/3 | 3/3 | 3/3 | 2/3 | 3/3 | 3/3 |
| ledger-where-filter-spec | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| liquid-engine-split-monolith | 3/3 | 1/3 | 2/3 | 2/3 | 3/3 | 2/3 |
| lru-cache-ttl | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| markdown-escaping-nesting-bugs | 3/3 | 3/3 | 3/3 | 3/3 | 2/3 | 3/3 |
| markdown-table-render | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| money-rounding | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| order-reservation-totals-bugs | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| pagination-last-page | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| priority-queue-stable | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| promotions-engine-spec | 2/3 | 3/3 | 3/3 | 2/3 | 3/3 | 3/3 |
| rename-entity | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| retry-backoff-cap | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| roman-strict | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| router-middleware-bugs | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| router-split-monolith | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| router-typed-params | 3/3 | 2/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| semver-compare | 2/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| slugify-spec | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| split-config-module | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| split-markdown-parser | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| split-orchestrator-module | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| stats-output-module-split | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| tax-inclusive-pricing-feature | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| template-expression-evaluator-spec | 3/3 | 2/3 | 3/3 | 2/3 | 1/3 | 1/3 |
| template-strict-undefined-locations | 1/3 | 0/3 | 3/3 | 1/3 | 1/3 | 0/3 |
| token-bucket | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| url-query-encoding | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |

### Stop reasons

- deepseek-flash/full: finish 89, no_tool_call 20, max_steps 35
- deepseek-flash/no-feedback: finish 83, no_tool_call 14, max_steps 47
- deepseek-flash/no-todo: finish 92, no_tool_call 32, max_steps 20
- deepseek-flash/no-repair: finish 87, no_tool_call 22, max_steps 35
- deepseek-flash/whole-edit: finish 95, no_tool_call 19, max_steps 30
- deepseek-flash/baseline: finish 77, no_tool_call 41, max_steps 26
