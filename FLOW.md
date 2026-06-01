# TrustMCP — How It Works (Visual)

> Open this on GitHub or in a Markdown preview (VS Code: `Cmd+Shift+V`) to see the
> diagrams rendered. **TrustMCP** is a trust-gated runtime gateway: it sits in front
> of AI tools/APIs and lets no call run until identity, trust, policy, guardrails,
> approvals, and payment all pass.

## 1. The Big Picture — who talks to what

```mermaid
flowchart TB
    subgraph Callers["Who is calling"]
        Agent["AI Agent<br/>(MCP client / x402 wallet)"]
        Operator["Operator (admin)<br/>CLI control plane"]
    end

    subgraph TrustMCP["TrustMCP Gateway"]
        MCP["/api/mcp<br/>MCP Tool Gateway"]
        Proxy["/api/gateway/&lt;id&gt;/&lt;path&gt;<br/>BYO API Reverse Proxy"]
        OpMCP["/api/mcp/operator<br/>Control Plane"]
        Onboard["/api/mcp/onboard<br/>Onboarding"]
        Pipeline{{"THE PIPELINE<br/>(section 2)"}}
    end

    subgraph Outside["Protected stuff — only runs if pipeline says OK"]
        Tools["Built-in MCP Tools"]
        Downstream["Downstream MCP Servers"]
        RealAPI["Real HTTPS APIs<br/>(e.g. Open-Meteo)"]
    end

    Valiron["Valiron cloud<br/>identity + trust scoring"]

    Agent -->|"tools/call"| MCP
    Agent -->|"HTTP request"| Proxy
    Agent -->|"prove identity"| Onboard
    Operator -->|"policy, approvals,<br/>kill switch"| OpMCP

    MCP --> Pipeline
    Proxy --> Pipeline
    Pipeline -.->|"score agent"| Valiron

    Pipeline -->|"allowed"| Tools
    Pipeline -->|"allowed"| Downstream
    Pipeline -->|"allowed"| RealAPI
    Pipeline -->|"denied"| Reject["402 / 202 / 403 / 429<br/>typed error"]

    OpMCP -.->|"hot-edit"| Pipeline
```

## 2. The Gauntlet — what every call survives before running

The core invariant: **nothing executes until all gates pass.** Any gate can kill the
request.

```mermaid
flowchart TD
    Start(["Agent call arrives"]) --> Identity

    Identity["1. Identity<br/>who is this? (agent-id /<br/>ZK proof / pseudonym)"] --> Trust
    Trust["2. Trust Score<br/>Valiron / ZK / local profile"] -->|"score too low"| Block1["403 blocked"]
    Trust --> Incident

    Incident["3. Incident Mode<br/>kill switch on?"] -->|"fail_closed /<br/>read_only"| Block2["locked down"]
    Incident --> Policy

    Policy["4. Policy-as-code<br/>min score, price, rules<br/>for THIS tool"] --> Guard

    Guard["5. Guardrails<br/>spend cap? velocity?<br/>injection? burst?"] -->|"misbehaving"| Quarantine["auto-quarantine"]
    Guard --> Approval

    Approval["6. Approvals<br/>high-stakes call?"] -->|"needs human"| Wait["202 — wait in<br/>review queue"]
    Approval --> Pay

    Pay["7. x402 Payment<br/>risk-priced<br/>(bad agents pay more)"] -->|"no payment"| Challenge["402 — pay first"]
    Pay --> Execute

    Execute["RUN THE TOOL / FORWARD API"] --> Scan
    Scan["8. Poisoning Shield<br/>scan the OUTPUT"] --> Record
    Record["Record decision<br/>+ reputation write-back"] --> Done(["Response to agent"])

    style Execute fill:#1a7f37,color:#fff
    style Start fill:#0969da,color:#fff
    style Done fill:#0969da,color:#fff
    style Block1 fill:#cf222e,color:#fff
    style Block2 fill:#cf222e,color:#fff
    style Quarantine fill:#cf222e,color:#fff
```

## Mental model

A bouncer that frisks every AI agent at 8 checkpoints — *who are you, can I trust
you, are we in lockdown, what are the rules, are you acting sketchy, do you need a
human's OK, did you pay* — lets the call through only if all pass, then frisks the
**answer** on the way out too.

## Where each gate lives in the code

| Gate | Module |
| --- | --- |
| Identity / Trust | `src/lib/trust.ts`, `src/lib/zk-trust.ts`, `src/lib/operator.ts` |
| Incident mode | `src/lib/incident.ts`, `src/lib/config.ts` |
| Policy | `src/lib/policy.ts` |
| Guardrails | `src/lib/guardrails.ts` |
| Approvals | `src/lib/approvals.ts` |
| x402 payment | `src/lib/x402.ts` |
| Tool execution | `src/lib/gateway.ts`, `src/lib/tools.ts` |
| Poisoning shield | `src/lib/poisoning.ts` |
| Decision log / write-back | `src/lib/events.ts`, `src/lib/reputation.ts` |
