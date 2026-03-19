import * as fs from "fs";
import * as path from "path";
import hre, { network } from "hardhat";

async function main() {
  const networkName = network.name;
  console.log("==================================================");
  console.log("          Safe Deployment Verification            ");
  console.log("==================================================");
  console.log("Current Network:", networkName);
  console.log("--------------------------------------------------\n");

  const deploymentDir = path.join(__dirname, "..", "deployments", networkName);
  const deploymentPath = path.join(deploymentDir, "addresses.json");

  if (!fs.existsSync(deploymentPath)) {
    console.error(`❌ No deployments found for network: ${networkName}`);
    console.error(`Expected file at: ${deploymentPath}`);
    process.exit(1);
  }

  const deployments = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
  console.log(`📂 Loaded addresses from: ${deploymentPath}\n`);

  const coreContracts = [
    { 
      key: "SAFE_SINGLETON", 
      name: "contracts/SafeL2.sol:SafeL2", 
      args: [] 
    },
    { 
      key: "PROXY_FACTORY", 
      name: "contracts/proxies/SafeProxyFactory.sol:SafeProxyFactory", 
      args: [] 
    },
    { 
      key: "FALLBACK_HANDLER", 
      name: "contracts/handler/CompatibilityFallbackHandler.sol:CompatibilityFallbackHandler", 
      args: [] 
    },
    { 
      key: "MULTISEND", 
      name: "contracts/libraries/MultiSendCallOnly.sol:MultiSendCallOnly", 
      args: [] 
    },
    { 
      key: "SAFE_ADDRESS", 
      name: "contracts/proxies/SafeProxy.sol:SafeProxy", 
      args: [deployments.SAFE_SINGLETON] 
    }
  ];

  let successCount = 0;
  let totalCount = 0;

  for (const { key, name, args } of coreContracts) {
    const address = deployments[key];
    if (!address) {
      console.log(`⚪ ${name} (${key}): Not found in addresses.json`);
      continue;
    }

    totalCount++;
    console.log(`🔍 Verifying ${name} at ${address}...`);

    try {
      await hre.run("verify:verify", {
        address: address,
        contract: name,
        constructorArguments: args,
      });
      console.log(`✅ VERIFIED SUCCESSFULLY`);
      successCount++;
    } catch (error: any) {
      if (error.message.toLowerCase().includes("already verified")) {
        console.log("✅ ALREADY VERIFIED");
        successCount++;
      } else {
        console.log(`❌ FAILED: ${error.message}`);
      }
    }
  }

  console.log("\n--------------------------------------------------");
  console.log(`Summary: ${successCount}/${totalCount} verified successfully.`);
  console.log("==================================================");

  if (successCount < totalCount) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
