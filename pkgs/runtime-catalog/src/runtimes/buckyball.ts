// Buckyball Runtime 注册模块
// 位置: pkgs/runtime-catalog/src/runtimes/buckyball.ts

import type { RuntimeCatalogEntry, RuntimeCatalogCapability } from "../runtime-catalog";

export const BUCKYBALL_RUNTIME_ID = "buckyball" as const;

const BUCKYBALL_CAPABILITIES: RuntimeCatalogCapability[] = [
  { id: "input_start", status: "supported", version: 1 },
  { id: "mcp_execute", status: "supported", version: 1 },
  { id: "native_resume", status: "supported", version: 1 },
  { id: "permission_request", status: "supported", version: 1 },
  { id: "session_stop", status: "supported", version: 1 },
  { id: "thinking_stream", status: "supported", version: 1 },
  { id: "text_stream", status: "supported", version: 1 },
  { id: "tool_stream", status: "supported", version: 1 },
  { id: "turn_cancel", status: "supported", version: 1 },
  { id: "usage", status: "supported", version: 1 },
  { id: "visible_activity", status: "supported", version: 1 },
];

const SUPPORTED_MODEL_IDS = [
  // Anthropic
  "claude-fable-5",
  "claude-sonnet-5",
  "claude-opus-4-7",
  "claude-sonnet-4-6",
  "claude-haiku-4-5",
  // DeepSeek
  "deepseek-v4-pro",
  "deepseek-v4-flash",
  // Gemini
  "gemini-3.5-flash",
  // Qwen
  "qwen3.7-plus",
  "qwen3.6-plus",
  // Kimi
  "kimi-k2.6",
  "kimi-k2.7-code",
  // Zhipu
  "glm-4.7",
  "glm-4.6",
  // MiniMax
  "MiniMax-M3",
  "MiniMax-M2.7",
  // OpenCode
  "deepseek-v4-pro",
  "qwen3.6-plus",
  "glm-5.2",
  "minimax-m2.7",
] as const;

export const buckyballRuntime: RuntimeCatalogEntry = {
  runtimeId: BUCKYBALL_RUNTIME_ID,
  label: "Buckyball DSA Agent",
  visibility: "public",
  transport: "claude-agent-sdk",
  acceptsCustomProvider: true,
  capabilities: BUCKYBALL_CAPABILITIES,
  defaultIdentity: {
    runtimeId: BUCKYBALL_RUNTIME_ID,
    provider: { kind: "preset", providerId: "anthropic" },
    modelId: "claude-sonnet-5",
  },
  defaultProvider: "anthropic",
  defaultModel: "claude-sonnet-5",
  display: {
    color: "#4A90D9",
    iconKey: "chip",
    providerLabel: "Buckyball",
    showcaseLabel: "Buckyball DSA",
  },
  vendors: [],
  supportedModelIds: [...SUPPORTED_MODEL_IDS],
} as const;

export type BuckyballRuntime = typeof buckyballRuntime;

/**
 * Buckyball Runtime 特定配置
 */
export interface BuckyballRuntimeSettings {
  /** buckyball 仓库路径，默认为 /workspace/buckyball */
  buckyballRoot?: string;

  /** bbdev 工具链根目录 */
  bbdevRoot?: string;

  /** Nix 环境配置 */
  nixConfig?: {
    nixConfigPath?: string;
    useFlakes?: boolean;
  };

  /** 仿真配置 */
  simulation?: {
    defaultVerilatorConfig?: string;
    defaultTimeout?: number;
    maxParallelJobs?: number;
  };

  /** 产物管理 */
  artifacts?: {
    storagePath?: string;
    retentionDays?: number;
    autoUpload?: boolean;
  };
}

/**
 * Buckyball Agent 默认配置
 */
export const BUCKYBALL_DEFAULT_AGENT_CONFIG = {
  name: "Buckyball Architect",
  runtimeId: BUCKYBALL_RUNTIME_ID,
  provider: "anthropic",
  model: "claude-sonnet-5",
  skills: [
    "buckyball-ball",
    "buckyball-verify",
    "buckyball-check",
    "buckyball-debug",
  ],
} as const;

/**
 * Buckyball CI Runner 配置
 */
export const BUCKYBALL_CI_RUNNER_CONFIG = {
  name: "Buckyball CI Runner",
  runtimeId: BUCKYBALL_RUNTIME_ID,
  provider: "deepseek",
  model: "deepseek-v4-pro",
  skills: ["buckyball-verify", "buckyball-check"],
} as const;
