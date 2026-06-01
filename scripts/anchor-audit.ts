/**
 * Anchor the current TrustMCP audit chain head on Base Sepolia.
 *
 * By default this uses a zero-value calldata anchor from the gateway settler
 * wallet. If AUDIT_ANCHOR_CONTRACT is set, it calls anchor(bytes32) there.
 *
 *   npx tsx scripts/anchor-audit.ts [limit]    # default 100
 */
try {
  process.loadEnvFile(".env");
} catch {
  // .env is optional; missing settler config is reported by the anchor result.
}

import { anchorContractAddress } from "../src/lib/anchor";
import { buildAndAnchorAuditExport } from "../src/lib/audit";
import { explorerAddr, settlerAccount } from "../src/lib/chain";

async function main() {
  const limit = Number(process.argv[2] ?? "100");
  const audit = await buildAndAnchorAuditExport(Number.isFinite(limit) ? limit : 100);
  const anchor = audit.anchor;

  console.log("Audit export:");
  console.log("  decisions:", audit.total);
  console.log("  allowed:  ", audit.allowed);
  console.log("  blocked:  ", audit.blocked);
  console.log("  chainHead:", audit.chainHead);

  const contract = anchorContractAddress();
  const settler = (() => {
    try {
      return settlerAccount().address;
    } catch {
      return null;
    }
  })();
  console.log("\nAnchor target:");
  console.log("  mode:    ", contract ? "contract" : "calldata");
  console.log("  settler: ", settler ? explorerAddr(settler) : "X402_SETTLER_KEY is not set");
  if (contract) console.log("  contract:", explorerAddr(contract));

  if (!anchor || anchor.state !== "anchored") {
    console.log("\nAnchor did not land on-chain.");
    console.log("  state: ", anchor?.state ?? "missing");
    console.log("  reason:", anchor?.reason ?? "unknown");
    process.exit(1);
  }

  console.log("\nAnchored on-chain:");
  console.log("  tx:  ", anchor.txUrl);
  console.log("  mode:", anchor.mode);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
