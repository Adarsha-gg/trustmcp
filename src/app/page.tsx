"use client";

import { GatewayProvider } from "@/components/store";
import { Footer, Header, Hero, TierStrip } from "@/components/chrome";
import { Gauntlet } from "@/components/gauntlet";
import { Simulator } from "@/components/simulator";
import { ByoApi } from "@/components/byoapi";
import { Activity } from "@/components/activity";
import { PassportPanel } from "@/components/passport";
import { CliConnect } from "@/components/cli-connect";
import { OnboardingPanel } from "@/components/onboarding-panel";
import { ZkPanel } from "@/components/zk-panel";
import { GuardrailsPanel } from "@/components/guardrails-panel";
import { ApprovalsPanel } from "@/components/approvals-panel";
import { ReputationPanel } from "@/components/reputation-panel";
import { PolicyPanel } from "@/components/policy-panel";
import { McpUpstreamsPanel } from "@/components/mcp-upstreams-panel";
import { ShieldPanel } from "@/components/shield-panel";
import { OpsPanel } from "@/components/ops";

export default function Page() {
  return (
    <GatewayProvider>
      <Header />
      <Hero />
      <TierStrip />
      <Gauntlet />
      <CliConnect />
      <PassportPanel />
      <OnboardingPanel />
      <ZkPanel />
      <Simulator />
      <GuardrailsPanel />
      <ApprovalsPanel />
      <ReputationPanel />
      <McpUpstreamsPanel />
      <ShieldPanel />
      <ByoApi />
      <PolicyPanel />
      <OpsPanel />
      <Activity />
      <Footer />
    </GatewayProvider>
  );
}
