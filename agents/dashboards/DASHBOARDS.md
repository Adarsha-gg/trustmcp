# TrustMCP Logfire Dashboards

Importable [Perses](https://perses.dev/) JSON dashboards for visualizing TrustMCP
gateway telemetry in Logfire.

> **Live now** in the `poc-hackathon-winner` Logfire project:
> https://logfire-us.pydantic.dev/peterseelman5/poc-hackathon-winner/dashboards
> — **TrustMCP — Gateway Decisions** and **TrustMCP — Eval Suite Health** were
> created from `gateway-decisions.json` and `eval-suite.json` and verified against
> real data (220 decisions, 16/16 eval cases passing).

| File | What it shows |
| --- | --- |
| `gateway-decisions.json` | **Hero security dashboard (LIVE).** Every trust-gate decision: allow/deny mix, what blocked each call, spend settled via x402, per-tool and per-agent breakdowns, the "malicious agents are 100% blocked" story, and a live denials table. |
| `eval-suite.json` | **Eval suite health (LIVE).** 16 pydantic-evals cases scoring the gateway: pass rate, per-case expected-vs-actual table, both assertions, cases by tool. |
| `agent-runs.json` | **Best-effort** pydantic-ai agent/LLM observability: run + error counts, run-duration percentiles, tool-call volume, recent runs. Populates once you run the real agent (`uv run trustmcp-agent --scenario ...`); empty until then. |

> **Note on time-series panels:** `gateway-decisions.json` uses a literal
> `time_bucket('1 minute', …)` because Logfire's dashboard-create API validates the
> query at create time, where the adaptive `$resolution` variable isn't bound. After
> import you can switch the bucket to `$resolution` in the UI for resolution that
> adapts to the selected time range.

## How to import

1. In the Logfire UI, open **Dashboards**.
2. Click **Import** (or the **+** / "New dashboard" menu, then **Import from JSON**).
3. Paste the full contents of a `*.json` file from this directory and confirm.
4. Set the dashboard time range (top-right) to a window that covers your data — the
   panels do **not** hardcode a time range; Perses applies the dashboard range
   automatically.

Each file is a self-contained Perses `Dashboard` document, so import them one at a
time.

## How to generate data

The hero dashboard charts the `gateway.decision` span emitted on every gateway tool
call. The quickest way to fill it is the demo traffic generator, which replays a
realistic spectrum of agents (trusted → malicious → broke → hijacked) through the
live gateway.

```bash
# 1. Start the gateway in mock mode (repo root), with a Logfire token so spans ship:
VALIRON_MODE=mock npm run dev

# 2. In another shell, drive traffic (from the agents/ dir):
cd agents
uv run python -m trustmcp_agents.demo_traffic --rounds 5
```

`--rounds 5` replays the ~17-call traffic mix five times (~85 decisions). Increase
`--rounds` for denser time-series. The generator resets gateway demo state between
rounds so denial reasons stay canonical.

To populate `agent-runs.json`, run the real pydantic-ai agent
(`uv run python -m trustmcp_agents.run_agent ...`) with pydantic-ai's Logfire
instrumentation enabled.

## The span/attribute schema the panels rely on

> **All `gateway-decisions.json` panels filter on `span_name = 'gateway.decision'`,
> NOT on service name.** That span name is uniform across real agents, the eval
> suite, and the demo traffic generator, so they all roll up into one view.

The span is emitted in `agents/trustmcp_agents/gateway.py`
(`GatewayClient.call_tool`). One span per tool call. Attributes are read in
DataFusion SQL via `attributes->>'key'`:

| Attribute | Type | Notes / values |
| --- | --- | --- |
| `tool` | string | Tool name, e.g. `send_payment`. |
| `agent_id` | string | Raw agent identity, e.g. `aaa-trusted-agent`. |
| `outcome` | string | `allow` or `deny`. |
| `allowed` | bool | Serialized as `'true'` / `'false'`. |
| `blocked_by` | string | `tool-policy`, `guardrail`, `payment-required`, `approval-required`, `pending-eval`, `none`, … |
| `tier` | string | Trust tier `AAA`..`C` (or `unknown`). |
| `score` | int | Trust score; `-1` when unknown. |
| `price` | float | Tool price in USD. |
| `paid` | bool | `'true'` when an x402 payment settled. |
| `code` | int | Gateway/HTTP-ish status code. |
| `message` | string | Human-readable decision message. |

Added **only** by `demo_traffic.py` (so they may be null for real-agent traffic;
panels using them tolerate nulls):

| Attribute | Type | Values |
| --- | --- | --- |
| `agent` | string | Friendly label, e.g. `Atlas (AAA)`. |
| `archetype` | string | `trusted`, `mixed`, `low-trust`, `malicious`, `pending`, `broke`, `hijacked`. |
| `risk` | string | `GREEN`, `YELLOW`, `RED`. |

### DataFusion cast cheatsheet

```sql
(attributes->>'price')::double     -- numeric price
(attributes->>'score')::bigint     -- numeric score
attributes->>'paid' = 'true'       -- boolean test
```

The query engine is Apache DataFusion (Postgres-like). JSON access uses `->` / `->>`.
Time-series panels use the required pattern:

```sql
SELECT time_bucket($resolution, start_timestamp) AS x, count() AS n
FROM records
WHERE span_name = 'gateway.decision'
GROUP BY x
```

`$resolution` is a built-in dashboard variable (resolved by Logfire at render time —
it is intentionally absent when running ad-hoc `query_run` queries). The time alias
`x` must appear in `GROUP BY`. For multi-line series, add the grouping column to both
`GROUP BY` and the query's `groupBy` field (e.g. `decisionsOverTime` groups by
`outcome`).

### Panel inventory — gateway-decisions.json

- **Stat row (Values):** total decisions, allow %, blocked count, settled $
  (`sum(price) FILTER (paid='true')`), paid calls.
- **PieChart:** allow vs deny.
- **BarChart:** denials by `blocked_by`.
- **TimeSeriesChart:** decisions over time grouped by `outcome`.
- **BarChart:** calls by `tool`.
- **BarChart:** blocked calls by agent (`coalesce(agent, agent_id)`).
- **BarChart:** block rate (%) by `archetype` — the "malicious = 100% blocked" story.
- **Table:** recent denials (time, agent_id, tool, blocked_by, message), newest first.
- **Markdown:** header / explainer.

## agent-runs.json — assumptions (BEST-EFFORT)

This dashboard targets [pydantic-ai](https://ai.pydantic.dev/)'s automatic Logfire
instrumentation. Unlike `gateway.decision` (which TrustMCP instruments by hand and
fully controls), the agent-run span names are framework-defined and **may differ
across pydantic-ai / Logfire versions**. Treat these as assumptions and adjust the
`LIKE` patterns in the panel queries if your spans are named differently:

| Concept | Assumed span_name | Query pattern used |
| --- | --- | --- |
| Agent run | `agent run` | `span_name = 'agent run'` |
| Tool call | `running tool: <name>` | `span_name LIKE 'running tool%'` |
| Model request | `chat <model>` | `span_name LIKE 'chat %'` |

**Reliable regardless of version:** the core `duration` column (span wall time in
**seconds**) and `is_exception` (bool). The percentile panel uses
`approx_percentile_cont(duration, 0.5 / 0.95)`; error counts use
`count(*) FILTER (WHERE is_exception)`.

The queries are deliberately defensive: counts simply return 0 when no matching
spans exist, so the dashboard imports and renders cleanly even before any agent run
has been recorded. If you have enabled instrumentation and see empty panels, verify
your span names with:

```sql
SELECT span_name, count() AS n FROM records
WHERE span_name = 'agent run' OR span_name LIKE 'running tool%' OR span_name LIKE 'chat %'
GROUP BY span_name ORDER BY n DESC LIMIT 50;
```

then update the `LIKE` patterns to match.

## Validation

All JSON files are valid and parse:

```bash
python -c "import json,glob;[json.load(open(f)) for f in glob.glob('agents/dashboards/*.json')]"
```

The DataFusion SQL (`time_bucket`, `attributes->>'key'`, `::double` casts,
`count(*) FILTER (...)`, `approx_percentile_cont`, `is_exception`) was sanity-checked
against the `records` table via the Logfire MCP query tool. Note: the read token is
scoped to a different Logfire project than where TrustMCP ships its telemetry, so
these dashboards were authored as importable JSON rather than created live.
