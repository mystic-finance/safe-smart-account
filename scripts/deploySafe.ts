import { ethers } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  
  // Read BACKEND_EOA from environment or use the deployer's address by default
  const BACKEND_EOA = process.env.BACKEND_EOA || deployer.address;

  console.log("==================================================");
  console.log("             Safe L2 Deployment Script            ");
  console.log("==================================================");
  console.log("Deployer:", deployer.address);
  console.log("BACKEND_EOA (Owner):", BACKEND_EOA);
  console.log("--------------------------------------------------\n");

  // 1. Deploy SafeL2.sol (the mastercopy/singleton)
  console.log("1. Deploying SafeL2.sol (Mastercopy)...");
  const SafeL2 = await ethers.getContractFactory("SafeL2");
  const safeSingleton = await SafeL2.deploy();
  await safeSingleton.waitForDeployment();
  const SAFE_SINGLETON = await safeSingleton.getAddress();
  console.log(`✅ SAFE_SINGLETON deployed to: ${SAFE_SINGLETON}\n`);

  // 2. Deploy SafeProxyFactory.sol
  console.log("2. Deploying SafeProxyFactory.sol...");
  const SafeProxyFactory = await ethers.getContractFactory("SafeProxyFactory");
  const proxyFactory = await SafeProxyFactory.deploy();
  await proxyFactory.waitForDeployment();
  const PROXY_FACTORY = await proxyFactory.getAddress();
  console.log(`✅ PROXY_FACTORY deployed to: ${PROXY_FACTORY}\n`);

  // 3. Deploy CompatibilityFallbackHandler.sol
  console.log("3. Deploying CompatibilityFallbackHandler.sol...");
  const CompatibilityFallbackHandler = await ethers.getContractFactory("CompatibilityFallbackHandler");
  const fallbackHandler = await CompatibilityFallbackHandler.deploy();
  await fallbackHandler.waitForDeployment();
  const FALLBACK_HANDLER = await fallbackHandler.getAddress();
  console.log(`✅ FALLBACK_HANDLER deployed to: ${FALLBACK_HANDLER}\n`);

  // 4. Deploy MultiSendCallOnly.sol
  console.log("4. Deploying MultiSendCallOnly.sol...");
  const MultiSendCallOnly = await ethers.getContractFactory("MultiSendCallOnly");
  const multiSend = await MultiSendCallOnly.deploy();
  await multiSend.waitForDeployment();
  const MULTISEND = await multiSend.getAddress();
  console.log(`✅ MULTISEND deployed to: ${MULTISEND}\n`);

  // 5. Create Your Safe Instance
  console.log("5. Creating Safe Proxy Instance...");

  // ABI-encoded Safe.setup()
  const initializer = SafeL2.interface.encodeFunctionData("setup", [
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
  // `saltNonce = 0` since determinism is not needed
  const tx = await proxyFactory.createProxyWithNonce(
    SAFE_SINGLETON,
    initializer,
    0
  );

  const receipt = await tx.wait();

  // Extract the newly deployed proxy address from the ProxyCreation event
  let safeAddress = "Unknown (Check transaction logs)";
  if (receipt && receipt.logs) {
    for (const log of receipt.logs) {
      try {
        const parsedLog = proxyFactory.interface.parseLog(log as any);
        // The event emitted is ProxyCreation(SafeProxy proxy, address singleton)
        if (parsedLog && parsedLog.name === "ProxyCreation") {
          safeAddress = parsedLog.args[0]; // proxy address
          break;
        }
      } catch (error) {
        // Ignore logs that cannot be parsed by this interface
      }
    }
  }

  console.log(`✅ SAFE_ADDRESS (Proxy) deployed to: ${safeAddress}\n`);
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
