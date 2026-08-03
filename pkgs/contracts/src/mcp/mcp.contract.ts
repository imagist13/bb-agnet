// MCP Server Kind 扩展
// 位置: pkgs/contracts/src/mcp/mcp.contract.ts

import { type } from "arktype";

// 现有类型保留...
export const MCP_SERVER_SOURCES = ["app"] as const;
export const McpServerSource = type.enumerated(...MCP_SERVER_SOURCES);
export type McpServerSource = typeof McpServerSource.infer;

// 新增: MCP Server Kind
export const MCP_SERVER_KINDS = ["remote", "sandbox-stdio"] as const;
export const McpServerKind = type.enumerated(...MCP_SERVER_KINDS);
export type McpServerKind = typeof McpServerKind.infer;

/**
 * Sandbox 内启动的 stdio MCP Server 配置
 *
 * 与 remote MCP Server 不同，sandbox-stdio 在沙箱进程内启动
 * 子进程，通过 stdio 通信。
 */
export interface McpServerSandboxStdioConfig {
  kind: "sandbox-stdio";

  /** 启动命令 */
  command: string[];

  /** 工作目录 */
  cwd: string;

  /** 环境变量 */
  env: Record<string, string>;

  /** 启动就绪探测配置 */
  readinessProbe?: {
    /** 探测类型 */
    type: "log" | "file" | "port";

    /** 日志匹配模式（type=log 时） */
    pattern?: string;

    /** 文件路径（type=file 时） */
    filePath?: string;

    /** 端口检测（type=port 时） */
    port?: number;

    /** 超时秒数 */
    timeoutSeconds: number;
  };

  /** 最大重试次数 */
  maxRetries?: number;

  /** 重试间隔（毫秒） */
  retryDelayMs?: number;
}

/**
 * Remote HTTPS MCP Server 配置
 */
export interface McpServerRemoteConfig {
  kind: "remote";
  url: string;
  authType?: "bearer" | "oauth";
  headers?: Record<string, string>;
}

/**
 * MCP Server 配置联合类型
 */
export type McpServerConfig = McpServerRemoteConfig | McpServerSandboxStdioConfig;

/**
 * Agent MCP Binding 配置
 */
export interface AgentMcpBindingConfig {
  id: string;
  name: string;
  config: McpServerConfig;
  enabled: boolean;
  iconUrl?: string;
}
