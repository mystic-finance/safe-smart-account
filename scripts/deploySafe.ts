import * as fs from "fs";
import * as path from "path";
import { ethers, network } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  const networkName = network.name;
  
  // Read BACKEND_EOA from environment or use the deployer's address by default
  const BACKEND_EOA = process.env.BACKEND_EOA || deployer.address;

  console.log("==================================================");
  console.log("             Safe L2 Deployment Script            ");
  console.log("==================================================");
  console.log("Network:  ", networkName);
  console.log("Deployer: ", deployer.address);
  console.log("Owner:    ", BACKEND_EOA);
  console.log("--------------------------------------------------\n");

  // Load existing deployments
  const deploymentDir = path.join(__dirname, "..", "deployments", networkName);
  const deploymentPath = path.join(deploymentDir, "addresses.json");
  let deployments: any = {};
  if (fs.existsSync(deploymentPath)) {
    deployments = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
    console.log(`📂 Loaded existing deployments from: ${deploymentPath}\n`);
  }

  const saveDeployments = (data: any) => {
    if (!fs.existsSync(deploymentDir)) {
      fs.mkdirSync(deploymentDir, { recursive: true });
    }
    deployments = { ...deployments, ...data };
    fs.writeFileSync(deploymentPath, JSON.stringify({ ...deployments, network: networkName, deployedAt: new Date().toISOString() }, null, 2));
  };

  // Gas overrides for Plume or other picky networks
  let overrides: any = {};
  if (networkName === "plume") {
    overrides = {
      gasPrice: ethers.parseUnits("1000", "gwei"),
      // For some L2s, gasLimit can also be a bottleneck
    };
    console.log("⚠️  Applying Plume-specific gas overrides (1000 gwei)\n");
  }

  // Helper to deploy or attach
  const deployOrAttach = async (contractName: string, existingAddress?: string) => {
    const factory = await ethers.getContractFactory(contractName);
    if (existingAddress && existingAddress !== "Unknown (Check transaction logs)") {
      console.log(`🔗 Using existing ${contractName} at: ${existingAddress}`);
      return factory.attach(existingAddress);
    }
    console.log(`🚀 Deploying ${contractName}...`);
    const contract = await factory.deploy(overrides);
    await contract.waitForDeployment();
    const address = await contract.getAddress();
    console.log(`✅ ${contractName} deployed to: ${address}`);
    return contract;
  };

  // 1. Deploy SafeL2.sol (the mastercopy/singleton)
  const safeL2 = await deployOrAttach("SafeL2", deployments.SAFE_SINGLETON);
  const SAFE_SINGLETON = await safeL2.getAddress();
  saveDeployments({ SAFE_SINGLETON });

  // 2. Deploy SafeProxyFactory.sol
  const proxyFactoryContract = await deployOrAttach("SafeProxyFactory", deployments.PROXY_FACTORY);
  const PROXY_FACTORY = await proxyFactoryContract.getAddress();
  saveDeployments({ PROXY_FACTORY });

  // 3. Deploy CompatibilityFallbackHandler.sol
  const fallbackHandler = await deployOrAttach("CompatibilityFallbackHandler", deployments.FALLBACK_HANDLER);
  const FALLBACK_HANDLER = await fallbackHandler.getAddress();
  saveDeployments({ FALLBACK_HANDLER });

  // 4. Deploy MultiSendCallOnly.sol
  const multiSend = await deployOrAttach("MultiSendCallOnly", deployments.MULTISEND);
  const MULTISEND = await multiSend.getAddress();
  saveDeployments({ MULTISEND });

  // 5. Create Your Safe Instance
  let safeAddress = deployments.SAFE_ADDRESS;
  if (!safeAddress || safeAddress === "Unknown (Check transaction logs)") {
    console.log("\n5. Creating Safe Proxy Instance...");

    // ABI-encoded Safe.setup()
    const SafeL2Factory = await ethers.getContractFactory("SafeL2");
    const initializer = SafeL2Factory.interface.encodeFunctionData("setup", [
      [BACKEND_EOA],        // owners - just your backend wallet
      1,                    // threshold - 1-of-1
      ethers.ZeroAddress,   // to - no delegate call on setup
      "0x",                 // data - empty data
      FALLBACK_HANDLER,     // fallback handler
      ethers.ZeroAddress,   // paymentToken
      0,                    // payment
      ethers.ZeroAddress    // paymentReceiver
    ]);

    // Call createProxyWithNonce on your deployed SafeProxyFactory
    try {
      const tx = await (proxyFactoryContract as any).createProxyWithNonce(
        SAFE_SINGLETON,
        initializer,
        0,
        overrides
      );
      const receipt = await tx.wait();

      // Extract the newly deployed proxy address from the ProxyCreation event
      if (receipt && receipt.logs) {
        for (const log of receipt.logs) {
          try {
            const parsedLog = proxyFactoryContract.interface.parseLog(log as any);
            if (parsedLog && parsedLog.name === "ProxyCreation") {
              safeAddress = parsedLog.args[0];
              break;
            }
          } catch (error) {}
        }
      }
      console.log(`✅ SAFE_ADDRESS (Proxy) deployed to: ${safeAddress}\n`);
      saveDeployments({ SAFE_ADDRESS: safeAddress });
    } catch (error: any) {
      console.error("❌ Failed to create Safe Proxy:", error.message);
      if (error.data) console.error("Error data:", error.data);
    }
  } else {
    console.log(`🔗 Using existing SAFE_ADDRESS at: ${safeAddress}\n`);
  }

  console.log("==================================================");
  console.log("               Deployment Complete                ");
  console.log("==================================================");
}

// We recommend this pattern to be able to use async/await everywhere
// and properly handle errors.
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
