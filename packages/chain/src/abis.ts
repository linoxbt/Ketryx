import { parseAbi } from "viem";

/** SelfAgentRegistry views (from @selfxyz/agent-sdk REGISTRY_ABI and docs.self.xyz). */
export const selfRegistryAbi = parseAbi([
  "function isVerifiedAgent(bytes32 agentPubKey) view returns (bool)",
  "function getAgentId(bytes32 agentPubKey) view returns (uint256)",
  "function hasHumanProof(uint256 agentId) view returns (bool)",
  "function isProofFresh(uint256 agentId) view returns (bool)",
  "function proofExpiresAt(uint256 agentId) view returns (uint256)",
  "function getHumanNullifier(uint256 agentId) view returns (uint256)",
  "function getAgentCountForHuman(uint256 nullifier) view returns (uint256)",
  "function sameHuman(uint256 agentIdA, uint256 agentIdB) view returns (bool)",
  "function maxAgentsPerHuman() view returns (uint256)",
  "function ownerOf(uint256 tokenId) view returns (address)",
]);

/** ERC-8004 Identity Registry (docs.celo.org/build-on-celo/build-with-ai/8004). */
export const erc8004IdentityAbi = parseAbi([
  "function register(string agentURI) returns (uint256 agentId)",
  "function setAgentURI(uint256 agentId, string newURI)",
  "function getAgentWallet(uint256 agentId) view returns (address)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "event Registered(uint256 indexed agentId, string agentURI, address indexed owner)",
]);

/** Minimal ERC-20 + EIP-712 domain reads. */
export const erc20MetaAbi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function version() view returns (string)",
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function eip712Domain() view returns (bytes1 fields, string name, string version, uint256 chainId, address verifyingContract, bytes32 salt, uint256[] extensions)",
]);
