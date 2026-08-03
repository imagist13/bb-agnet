# Buckyball Agent Runtime 开发方案 (完整版)

> 本文档是 `buckyball-agent-runtime.md` 的完整实现方案，详细说明如何在 mosoo 中集成 buckyball/bbdev 硬件开发工具链。

---

## 目录

1. [技术背景](#1-技术背景)
2. [架构概览](#2-架构概览)
3. [实现路线图](#3-实现路线图)
4. [Phase 1: Runtime Catalog 注册](#phase-1-runtime-catalog-注册)
5. [Phase 2: MCP Server Kind 扩展](#phase-2-mcp-server-kind-扩展)
6. [Phase 3: Buckyball Driver Backend](#phase-3-buckyball-driver-backend)
7. [Phase 4: Environment 模板](#phase-4-environment-模板)
8. [Phase 5: Skill 包设计](#phase-5-skill-包设计)
9. [Phase 6: Artifact Scanner](#phase-6-artifact-scanner)
10. [API 集成设计](#api-集成设计)
11. [测试策略](#测试策略)
12. [部署配置](#部署配置)

---

## 1. 技术背景

### 1.1 buckyball/bbdev 能力

bbdev 支持两种运行模式：

**脚本模式**: `bbdev verilator --run '--binary ... --config ...'`
- 自动启动 iii 引擎 + Motia worker
- 运行一个任务后自动关闭

**Server 模式**: `bbdev start --server --port 5100`
- 常驻进程，通过 HTTP API 提交任务
- MCP server 使用此模式
- 启动两个进程：
  1. `iii -c config.yaml` (Motia/iii 引擎，HTTP 监听 5100-5500)
  2. `.venv/bin/motia dev --dir steps` (worker 进程)

### 1.2 bbdev MCP 工具列表

| 工具名 | 功能 | 典型用途 |
|--------|------|----------|
| `validate(chip, balldomain?)` | 验证 TOML 不变量 | 注册检查 |
| `bbdev_compiler_build(chip, stable)` | 编译 chip 编译器 | 构建工具链 |
| `bbdev_workload_build(chip)` | 编译 C/RISC-V workload | 测试用例编译 |
| `bbdev_bemu_sim(chip, binary)` | 软件模拟器功能验证 | 快速验证 |
| `bbdev_bebop_verilator_run(...)` | bebop 加速 RTL 仿真 | 完整验证 |
| `bbdev_yosys_synth(chip, top)` | 综合与 PPA 评估 | 性能分析 |
| `bbdev_uvm_run(chip, test)` | 运行 UVM 测试 | 高级验证 |

### 1.3 buckyball 典型开发流

```
validate → compiler_build → workload_build → bebemu_sim → bebop_verilator_run → yosys_synth
```

---

## 2. 架构概览

### 2.1 高层拓扑

```
┌─────────────────────────────────────────────────────────────────┐
│  mosoo Console / Public Thread API                               │
│  "帮我为 toy chip 添加一个矩阵乘 Ball，生成 RTL 并跑通 bebop"    │
└─────────────────────┬───────────────────────────────────────────┘
                      │ createAgentSession / sendAgentSessionEvents
┌─────────────────────▼───────────────────────────────────────────┐
│  mosoo API Layer                                                 │
│  Agent Plane → Runtime Scheduler → EnvironmentResolver           │
│  runtimeId = "buckyball"                                        │
└─────────────────────┬───────────────────────────────────────────┘
                      │ provision Sandbox, restore Environment
┌─────────────────────▼───────────────────────────────────────────┐
│  Cloudflare Sandbox / Local Container                           │
│  /workspace/buckyball                                           │
│  ├── Nix develop 环境（缓存）                                   │
│  ├── bbdev start --server --port 5100                          │
│  └── bbdev/mcp/server.py (stdio MCP)                           │
└─────────────────────┬───────────────────────────────────────────┘
                      │ Chisel/Mill/Verilator/bebop 实际执行
┌─────────────────────▼───────────────────────────────────────────┐
│  buckyball 工具链                                                │
│  arch/ → examples/ → generated-src/ → log/ → waveform/        │
└─────────────────────────────────────────────────────────────────┘
```

### 2.2 组件依赖图

```
┌─────────────────────────────────────────────────────────────────┐
│                     Runtime Catalog                             │
│  pkgs/runtime-catalog/catalog/runtime-catalog.jsonc             │
│  添加 buckyball runtime 定义                                    │
└────────────────────────────┬────────────────────────────────────┘
                             │ 引用
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                    Environment Templates                         │
│  apps/api/src/modules/environments/                            │
│  - buckyball-nix.ts (Nix + buckyball + bbdev 环境)            │
└────────────────────────────┬────────────────────────────────────┘
                             │ 引用
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                    MCP Server Kind                              │
│  pkgs/contracts/src/mcp/mcp.contract.ts                        │
│  新增 sandbox-stdio 类型                                        │
│  apps/api/src/modules/mcp/application/                          │
│  - mcp-runtime.service.ts (扩展支持 sandbox-stdio)             │
└────────────────────────────┬────────────────────────────────────┘
                             │ 引用
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                  Buckyball Driver Backend                        │
│  apps/driver/src/backends/buckyball/                          │
│  - index.ts (主模块)                                           │
│  - mcp-client.ts (stdio MCP 客户端)                            │
│  - artifact-scanner.ts (产物扫描)                              │
└─────────────────────────────────────────────────────────────────┘
                             │ 产出
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                      Skill Packages                             │
│  pkgs/skill-package/                                           │
│  buckyball-ball, buckyball-verify, buckyball-debug 等         │
└─────────────────────────────────────────────────────────────────┘
```

---

## 3. 实现路线图

| Phase | 内容 | 预计工时 | 依赖 |
|-------|------|----------|------|
| 1 | Runtime Catalog 注册 | 1 天 | 无 |
| 2 | MCP Server Kind 扩展 | 2-3 天 | Phase 1 |
| 3 | Buckyball Driver Backend | 3-5 天 | Phase 2 |
| 4 | Environment 模板 | 2-3 天 | Phase 1 |
| 5 | Skill 包设计 | 2 天 | Phase 4 |
| 6 | Artifact Scanner | 2-3 天 | Phase 3 |
| 7 | API 集成与测试 | 3-5 天 | Phase 3,4,5,6 |
| 8 | 端到端验证 | 2-3 天 | Phase 7 |

**总计**: 约 17-24 人天

---

## Phase 1: Runtime Catalog 注册

### 1.1 修改 runtime-catalog.jsonc

文件位置: `pkgs/runtime-catalog/catalog/runtime-catalog.jsonc`

需要添加的 buckyball runtime 配置：

```jsonc
{
  // 在 runtimes 数组中添加
  "runtimes": [
    // ... 现有 runtimes ...,
    {
      "runtimeId": "buckyball",
      "label": "Buckyball DSA Agent",
      "visibility": "public",
      "transport": "claude-agent-sdk",
      "acceptsCustomProvider": true,
      "capabilityProfile": "standard",
      "defaultIdentity": {
        "providerId": "anthropic",
        "modelId": "claude-sonnet-5"
      },
      "vendorIds": [
        "anthropic", "deepseek", "gemini", "qwen", "kimi",
        "zhipu", "minimax", "opencode"
      ],
      "display": {
        "color": "#4A90D9",
        "iconKey": "chip",
        "providerLabel": "Buckyball"
      }
    }
  ]
}
```

### 1.2 创建 Runtime 定义模块

文件位置: `pkgs/runtime-catalog/src/runtimes/buckyball.ts`

```typescript
import type { RuntimeCatalogEntry } from "../runtime-catalog";

export const BUCKYBALL_RUNTIME_ID = "buckyball" as const;

export const buckyballRuntime: RuntimeCatalogEntry = {
  runtimeId: BUCKYBALL_RUNTIME_ID,
  label: "Buckyball DSA Agent",
  visibility: "public",
  transport: "claude-agent-sdk",
  acceptsCustomProvider: true,
  capabilities: [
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
  ],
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
  },
  vendors: [],
  supportedModelIds: [
    "claude-fable-5", "claude-sonnet-5", "claude-opus-4-7",
    "deepseek-v4-pro", "gemini-3.5-flash", "qwen3.7-plus",
    "kimi-k2.6", "glm-4.7", "MiniMax-M3",
  ],
} as const;
```

### 1.3 Runtime 设置接口

```typescript
export interface BuckyballRuntimeSettings {
  buckyballRoot?: string;
  bbdevRoot?: string;
  simulation?: {
    defaultVerilatorConfig?: string;
    defaultTimeout?: number;
    maxParallelJobs?: number;
  };
  artifacts?: {
    storagePath?: string;
    retentionDays?: number;
    autoUpload?: boolean;
  };
}
```

---

## Phase 2: MCP Server Kind 扩展

### 2.1 扩展 MCP Contract

文件位置: `pkgs/contracts/src/mcp/mcp.contract.ts`

```typescript
// 新增 sandbox-stdio MCP Server 类型

export const MCP_SERVER_KINDS = ["remote", "sandbox-stdio"] as const;
export type McpServerKind = (typeof MCP_SERVER_KINDS)[number];

export interface McpServerSandboxStdioConfig {
  kind: "sandbox-stdio";
  command: string[];
  cwd: string;
  env: Record<string, string>;
  readinessProbe?: {
    type: "log" | "file" | "port";
    pattern?: string;
    filePath?: string;
    port?: number;
    timeoutSeconds: number;
  };
  maxRetries?: number;
  retryDelayMs?: number;
}

export interface McpServerRemoteConfig {
  kind: "remote";
  url: string;
  authType?: "bearer" | "oauth";
  headers?: Record<string, string>;
}

export type McpServerConfig = McpServerRemoteConfig | McpServerSandboxStdioConfig;
```

### 2.2 MCP Runtime Service 扩展

文件位置: `apps/api/src/modules/mcp/application/mcp-runtime.service.ts`

```typescript
export class McpRuntimeService {
  
  async startSandboxStdioMcp(
    sandbox: SandboxHandle,
    config: McpServerSandboxStdioConfig,
    context: { profile: DriverProfileConfig; serverId: string }
  ): Promise<{ processId: string; ready: Promise<void> }> {
    const execResult = await sandbox.execute({
      command: config.command[0],
      args: config.command.slice(1),
      cwd: config.cwd,
      env: config.env,
      detached: false,
    });
    
    const readyPromise = this.waitForReadiness(execResult, config.readinessProbe);
    
    return {
      processId: execResult.processId,
      ready: readyPromise,
    };
  }
  
  private async waitForReadiness(
    execResult: SandboxExecResult,
    probe?: McpServerSandboxStdioConfig["readinessProbe"]
  ): Promise<void> {
    if (!probe) {
      await sleep(2000);
      return;
    }
    
    const timeoutMs = probe.timeoutSeconds * 1000;
    const deadline = Date.now() + timeoutMs;
    
    while (Date.now() < deadline) {
      const line = await execResult.stdout.readLine();
      
      if (line && probe.type === "log" && probe.pattern) {
        if (new RegExp(probe.pattern).test(line)) {
          return;
        }
      }
      await sleep(100);
    }
    
    throw new Error(`MCP server readiness probe timed out`);
  }
  
  async sendMcpMessage(
    processId: string,
    method: string,
    params: Record<string, unknown>
  ): Promise<unknown> {
    const message = JSON.stringify({
      jsonrpc: "2.0",
      id: generateRequestId(),
      method,
      params,
    });
    
    await this.sandbox.writeStdin(processId, message + "\n");
    const responseLine = await this.sandbox.readStdout(processId);
    return JSON.parse(responseLine);
  }
  
  async callTool(
    processId: string,
    toolName: string,
    arguments_: Record<string, unknown>
  ): Promise<McpToolResult> {
    return this.sendMcpMessage(processId, "tools/call", {
      name: toolName,
      arguments: arguments_,
    }) as Promise<McpToolResult>;
  }
  
  async stopMcp(processId: string): Promise<void> {
    await this.sandbox.terminateProcess(processId);
  }
}
```

---

## Phase 3: Buckyball Driver Backend

### 3.1 目录结构

```
apps/driver/src/backends/buckyball/
├── index.ts                    # 主入口
├── mcp-client.ts              # MCP 客户端封装
├── sandbox-stdio-transport.ts  # stdio 传输层
├── artifact-scanner.ts         # 产物扫描器
├── buckyball-tools.ts          # 工具定义
└── config.ts                   # 配置
```

### 3.2 主入口

文件位置: `apps/driver/src/backends/buckyball/index.ts`

```typescript
import type {
  DriverBackend,
  DriverContext,
  InputStartCommand,
  McpExecuteCommand,
  McpExecuteCommandResult,
} from "@mosoo/agent-driver/protocols";

import type { BuckyballRuntimeSettings } from "@mosoo/runtime-catalog";
import { McpSandboxStdioTransport } from "./sandbox-stdio-transport";
import { BuckyballMcpClient } from "./mcp-client";
import { ArtifactScanner } from "./artifact-scanner";
import { BUCKYBALL_TOOLS } from "./buckyball-tools";

export class BuckyballDriverBackend implements DriverBackend {
  private mcpTransport: McpSandboxStdioTransport | null = null;
  private mcpClient: BuckyballMcpClient | null = null;
  private artifactScanner: ArtifactScanner | null = null;
  private runtimeSettings: BuckyballRuntimeSettings;

  constructor(runtimeSettings: BuckyballRuntimeSettings = {}) {
    this.runtimeSettings = runtimeSettings;
  }

  async initialize(ctx: DriverContext): Promise<void> {
    const workspacePath = ctx.environment.paths.workspace;
    const buckyballRoot = this.runtimeSettings.buckyballRoot ?? workspacePath;

    await this.validateEnvironment(buckyballRoot);

    this.mcpTransport = new McpSandboxStdioTransport({
      command: ["nix", "develop", "-c", "python3", "bbdev/mcp/__main__.py"],
      cwd: buckyballRoot,
      env: {
        NIX_QUIET: "1",
        BUCKYBALL_ROOT: buckyballRoot,
        PYTHONUNBUFFERED: "1",
      },
      readinessProbe: {
        type: "log",
        pattern: "Starting MCP server",
        timeoutSeconds: 60,
      },
    });

    await this.mcpTransport.start();
    this.mcpClient = new BuckyballMcpClient(this.mcpTransport);

    this.artifactScanner = new ArtifactScanner({
      workspacePath: buckyballRoot,
      patterns: ARTIFACT_PATTERNS,
      storagePath: this.runtimeSettings.artifacts?.storagePath,
    });

    ctx.emitCapabilities([
      { id: "text_stream", status: "supported", version: "1" },
      { id: "tool_stream", status: "supported", version: "1" },
      { id: "mcp_execute", status: "supported", version: "1" },
      { id: "file_change", status: "supported", version: "1" },
    ]);
  }

  async handleInputStart(cmd: InputStartCommand): Promise<void> {
    const systemPrompt = this.buildSystemPrompt();
    const toolSchemas = BUCKYBALL_TOOLS.map((tool) => tool.schema);
    
    cmd.context.systemPrompt = systemPrompt;
    cmd.context.tools = toolSchemas;
  }

  async handleMcpExecute(cmd: McpExecuteCommand): Promise<McpExecuteCommandResult> {
    if (!this.mcpClient) {
      throw new Error("MCP client not initialized");
    }

    const startTime = Date.now();

    try {
      const args = cmd.argumentsJson ? JSON.parse(cmd.argumentsJson) : {};
      const result = await this.mcpClient.callTool(cmd.toolName, args);
      
      this.scheduleArtifactScan(cmd.toolName);

      return {
        requestId: cmd.requestId,
        serverId: cmd.serverId,
        toolName: cmd.toolName,
        outputText: JSON.stringify(result),
        durationMs: Date.now() - startTime,
      };
    } catch (error) {
      return {
        requestId: cmd.requestId,
        serverId: cmd.serverId,
        toolName: cmd.toolName,
        outputText: JSON.stringify({
          success: false,
          error: error instanceof Error ? error.message : String(error),
        }),
        durationMs: Date.now() - startTime,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async beforeShutdown(): Promise<void> {
    if (this.artifactScanner) {
      await this.artifactScanner.scanAndUpload();
    }
    if (this.mcpTransport) {
      await this.mcpTransport.close();
    }
  }

  private async validateEnvironment(buckyballRoot: string): Promise<void> {
    const requiredPaths = [
      `${buckyballRoot}/bbdev`,
      `${buckyballRoot}/bbdev/mcp/__main__.py`,
      `${buckyballRoot}/arch`,
    ];

    for (const path of requiredPaths) {
      if (!(await this.fileExists(path))) {
        throw new Error(`Required path not found: ${path}`);
      }
    }
  }

  private buildSystemPrompt(): string {
    return `You are a buckyball DSA hardware development assistant.

## Project Overview
buckyball is a RISC-V based DSA framework.
Work within the buckyball toolchain to design, implement, and verify hardware accelerators.

## Important Rules
1. **Always use MCP tools** for all build/simulation operations
2. Do NOT call bbdev CLI or nix develop directly
3. Follow the Blink protocol for Ball implementations

## Daily Development Path
validate → compiler_build → workload_build → bemu_sim → bebop_verilator_run → yosys_synth`;
  }

  private scheduleArtifactScan(toolName: string): void {
    const scanMap: Record<string, string[]> = {
      "bbdev_compiler_build": ["generated-src/**/*.v"],
      "bbdev_bebop_verilator_run": ["arch/log/**/*"],
      "bbdev_yosys_synth": ["bbdev/api/steps/yosys/log/**/*"],
    };

    const patterns = scanMap[toolName];
    if (patterns && this.artifactScanner) {
      this.artifactScanner.scanPatterns(patterns).catch(console.error);
    }
  }
}

const ARTIFACT_PATTERNS = [
  { kind: "verilog", globs: ["arch/generated-src/**/*.v", "arch/generated-src/**/*.sv"] },
  { kind: "log", globs: ["arch/log/**/stdout.log", "arch/log/**/bdb.log"] },
  { kind: "waveform", globs: ["arch/log/**/*.vcd", "arch/log/**/*.fst"] },
  { kind: "report", globs: ["bbdev/api/steps/yosys/log/*.txt"] },
];
```

### 3.3 STDIO 传输层

文件位置: `apps/driver/src/backends/buckyball/sandbox-stdio-transport.ts`

```typescript
import type { McpServerSandboxStdioConfig } from "@mosoo/contracts/mcp";

export interface McpSandboxStdioTransportConfig {
  command: string[];
  cwd: string;
  env: Record<string, string>;
  readinessProbe?: McpServerSandboxStdioConfig["readinessProbe"];
}

export class McpSandboxStdioTransport {
  private processId: string | null = null;
  private requestId = 0;
  private pendingRequests = new Map<string | number, {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
  }>();

  constructor(private readonly config: McpSandboxStdioTransportConfig) {}

  async start(): Promise<void> {
    this.processId = await sandbox.execute({
      command: this.config.command[0],
      args: this.config.command.slice(1),
      cwd: this.config.cwd,
      env: this.config.env,
    });

    this.startResponseListener();

    if (this.config.readinessProbe) {
      await this.waitForReadiness();
    } else {
      await sleep(2000);
    }
  }

  async sendRequest<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T> {
    if (!this.processId) {
      throw new Error("Transport not started");
    }

    const id = ++this.requestId;
    const message = {
      jsonrpc: "2.0",
      id,
      method,
      params,
    };

    await this.writeLine(JSON.stringify(message));

    return new Promise((resolve, reject) => {
      this.pendingRequests.set(id, { resolve, reject });
      
      setTimeout(() => {
        const pending = this.pendingRequests.get(id);
        if (pending) {
          this.pendingRequests.delete(id);
          pending.reject(new Error(`Request ${method} timed out`));
        }
      }, 60000);
    });
  }

  async listTools(): Promise<Array<{
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
  }>> {
    const response = await this.sendRequest<{ tools: unknown[] }>("tools/list");
    return response.tools as Array<{
      name: string;
      description: string;
      inputSchema: Record<string, unknown>;
    }>;
  }

  async callTool(name: string, arguments_: Record<string, unknown>): Promise<unknown> {
    const response = await this.sendRequest<{ content: unknown[] }>("tools/call", {
      name,
      arguments: arguments_,
    });
    return response;
  }

  async initialize(params?: Record<string, unknown>): Promise<unknown> {
    return this.sendRequest("initialize", params);
  }

  async sendNotification(method: string, params?: Record<string, unknown>): Promise<void> {
    if (!this.processId) throw new Error("Transport not started");
    await this.writeLine(JSON.stringify({ jsonrpc: "2.0", method, params }));
  }

  async close(): Promise<void> {
    if (this.processId) {
      await sandbox.terminateProcess(this.processId);
      this.processId = null;
    }
    for (const [id, pending] of this.pendingRequests) {
      pending.reject(new Error("Transport closed"));
    }
    this.pendingRequests.clear();
  }

  private async writeLine(line: string): Promise<void> {
    await sandbox.stdin.write(this.processId!, line + "\n");
  }

  private startResponseListener(): void {
    sandbox.stdout.on(this.processId!, (line: string) => {
      try {
        const response = JSON.parse(line);
        if (response.id !== undefined) {
          const pending = this.pendingRequests.get(response.id);
          if (pending) {
            this.pendingRequests.delete(response.id);
            if (response.error) {
              pending.reject(new Error(response.error.message));
            } else {
              pending.resolve(response.result);
            }
          }
        }
      } catch {}
    });
  }

  private async waitForReadiness(): Promise<void> {
    const probe = this.config.readinessProbe;
    if (!probe || probe.type !== "log") return;

    const pattern = new RegExp(probe.pattern ?? "");
    const deadline = Date.now() + (probe.timeoutSeconds ?? 60) * 1000;

    while (Date.now() < deadline) {
      const ready = await sandbox.checkReadiness(this.processId!, pattern);
      if (ready) return;
      await sleep(100);
    }
    throw new Error("MCP server readiness probe timed out");
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
```

### 3.4 MCP 客户端封装

文件位置: `apps/driver/src/backends/buckyball/mcp-client.ts`

```typescript
import { McpSandboxStdioTransport } from "./sandbox-stdio-transport";

export interface MpcToolResult {
  content: Array<{ type: string; text?: string }>;
  isError?: boolean;
}

export class BuckyballMcpClient {
  private initialized = false;

  constructor(private readonly transport: McpSandboxStdioTransport) {}

  async initialize(): Promise<void> {
    if (this.initialized) return;
    
    await this.transport.initialize({
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      clientInfo: { name: "mosoo-buckyball-driver", version: "1.0.0" },
    });
    
    await this.transport.sendNotification("initialized", { capabilities: { tools: {} } });
    this.initialized = true;
  }

  async callTool<T = unknown>(
    toolName: string,
    arguments_: Record<string, unknown>
  ): Promise<T> {
    if (!this.initialized) await this.initialize();
    
    const result = await this.transport.callTool(toolName, arguments_);
    const parsed = result as MpcToolResult;
    
    if (parsed.isError) {
      throw new Error(`Tool ${toolName} returned error`);
    }
    
    const text = parsed.content?.[0]?.text ?? "";
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as unknown as T;
    }
  }

  async listTools() {
    if (!this.initialized) await this.initialize();
    return this.transport.listTools();
  }
}

// Buckyball 工具类型定义
export interface BuckyballTool {
  name: string;
  description: string;
  schema: {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
  };
}

export const BUCKYBALL_TOOLS: BuckyballTool[] = [
  {
    name: "validate",
    description: "Validate chip balldomain TOML registration",
    schema: {
      name: "validate",
      description: "Check TOML invariants",
      inputSchema: {
        type: "object",
        properties: {
          chip: { type: "string" },
          balldomain: { type: "string" },
        },
      },
    },
  },
  {
    name: "bbdev_compiler_build",
    description: "Build buddy-mlir compiler for a chip",
    schema: {
      name: "bbdev_compiler_build",
      description: "POST /compiler/build",
      inputSchema: {
        type: "object",
        properties: {
          chip: { type: "string" },
          stable: { type: "boolean" },
        },
      },
    },
  },
  {
    name: "bbdev_workload_build",
    description: "Build C/RISC-V workload",
    schema: {
      name: "bbdev_workload_build",
      description: "POST /workload/build",
      inputSchema: {
        type: "object",
        properties: {
          chip: { type: "string" },
        },
      },
    },
  },
  {
    name: "bbdev_bemu_sim",
    description: "Software emulator simulation",
    schema: {
      name: "bbdev_bemu_sim",
      description: "POST /bebop/bemu/sim",
      inputSchema: {
        type: "object",
        properties: {
          chip: { type: "string" },
          binary: { type: "string" },
        },
      },
    },
  },
  {
    name: "bbdev_bebop_verilator_run",
    description: "Full bebop-verilator flow",
    schema: {
      name: "bbdev_bebop_verilator_run",
      description: "POST /bebop/verilator/run",
      inputSchema: {
        type: "object",
        properties: {
          binary: { type: "string" },
          config: { type: "string" },
          jobs: { type: "number" },
          itrace: { type: "boolean" },
          mtrace: { type: "boolean" },
          pmctrace: { type: "boolean" },
        },
      },
    },
  },
  {
    name: "bbdev_yosys_synth",
    description: "Yosys synthesis and PPA evaluation",
    schema: {
      name: "bbdev_yosys_synth",
      description: "POST /yosys/synth",
      inputSchema: {
        type: "object",
        properties: {
          chip: { type: "string" },
          top: { type: "string" },
        },
      },
    },
  },
];
```

---

## Phase 4: Environment 模板

文件位置: `apps/api/src/modules/environments/application/environment-buckyball.ts`

```typescript
import type { EnvironmentConfigInput } from "@mosoo/contracts/environment";

export const BUCKYBALL_SETUP_SCRIPT = `#!/bin/bash
set -euo pipefail
export PATH="$HOME/.nix-profile/bin:$PATH"

echo "=== Buckyball Environment Setup ==="

# 1. 确保 Nix 可用
if ! command -v nix >/dev/null 2>&1; then
  echo "[1/6] Installing Nix..."
  curl -fsSL https://install.determinate.systems/nix | sh -s -- install --no-confirm
  . /nix/var/nix/profiles/default/etc/profile.d/nix-daemon.sh
fi

# 2. 准备 buckyball 仓库
REPO=/workspace/buckyball
if [ ! -d "$REPO/.git" ]; then
  echo "[2/6] Cloning buckyball repository..."
  git clone --recurse-submodules https://github.com/DangoSys/buckyball.git "$REPO"
fi

# 3. 初始化 Nix 环境
cd "$REPO"
nix build || true
nix develop -c true || true

# 4. 安装 bbdev Python 依赖
echo "[4/6] Setting up bbdev Python environment..."
cd "$REPO/bbdev/api"
if [ ! -d ".venv" ]; then
  uv venv .venv --python python3 --seed || python3 -m venv .venv
fi
.venv/bin/pip install -q -r pyproject.toml || true

echo "=== Buckyball Environment Setup Complete ==="
`;

export const BUCKYBALL_ENVIRONMENT_CONFIG: EnvironmentConfigInput = {
  name: "buckyball-nix",
  description: "Nix flake + buckyball toolchain + bbdev for DSA hardware development",
  networkPolicy: "limited",
  allowedHosts: [
    "github.com", "cache.nixos.org", "nix-community.cachix.org",
    "files.pythonhosted.org", "pypi.org", "registry.npmjs.org",
  ],
  envVars: [
    { key: "BB_ROOT", value: "/workspace/buckyball" },
    { key: "BUCKYBALL_ROOT", value: "/workspace/buckyball" },
    { key: "NIX_QUIET", value: "1" },
    { key: "PYTHONUNBUFFERED", value: "1" },
  ],
  setupScript: BUCKYBALL_SETUP_SCRIPT,
};
```

---

## Phase 5: Skill 包设计

### 5.1 Skill 包结构

```
pkgs/skill-package/skills/buckyball/
├── buckyball-ball/      # Ball 创建
├── buckyball-verify/    # 验证
├── buckyball-check/     # 注册检查
├── buckyball-debug/     # 调试
├── buckyball-optimize/  # 优化
└── buckyball-waveform/  # 波形分析
```

### 5.2 Ball Skill

文件位置: `pkgs/skill-package/skills/buckyball/buckyball-ball/SKILL.md`

```markdown
---
name: buckyball-ball
description: Create a new Buckyball Ball operator
version: 1.0.0
---

# Buckyball Ball Design Skill

Create a new Buckyball Ball operator.

## Phase 1: Requirement Collection

1. Inspect registration state with `validate(chip)`
2. Determine ballId and funct7
3. Confirm with user: target chip, operator semantics, inBW/outBW

## Phase 2: Implement the Ball

Create files under `examples/balls/<name>/arch/src/main/scala/`

### Key constraints
- SRAM read latency: 1 cycle
- Latch command fields when `cmdReq.fire`
- FSM pattern: `idle -> read -> compute -> write -> complete -> idle`

## Phase 3: Register the Ball

Edit chip balldomain TOML:
1. Append `ballIdMappings` row
2. Update `ballNum`
3. Append `ballISA` row
4. Run `validate(chip, balldomain)`

## Phase 4: Add ISA C Macro

Create `<funct7>_<name>.c` under `bb-tests/workloads/lib/bbhw/isa/`

## Phase 5: Add CTest

Create `<name>_test.c` and register in CMakeLists.txt

## Phase 6: Build and Verify

```bash
validate(chip)
bbdev_compiler_build(chip)
bbdev_workload_build(chip)
bbdev_bemu_sim(chip, binary)
bbdev_bebop_verilator_run(binary, config)
```
```

### 5.3 Verify Skill

文件位置: `pkgs/skill-package/skills/buckyball/buckyball-verify/SKILL.md`

```markdown
---
name: buckyball-verify
description: Verify functional correctness of a Buckyball Ball
version: 1.0.0
---

# Buckyball Ball Verification Skill

Verify functional correctness.

## Phase 1: Completeness Check
- Run `validate(chip)`
- Verify all artifacts exist

## Phase 2: Build and Simulate
1. `bbdev_compiler_build(chip)`
2. `bbdev_workload_build(chip)`
3. `bbdev_bemu_sim(chip, binary)`
4. `bbdev_bebop_verilator_run(binary, config)`

## Phase 3: PMC Performance Analysis
- Locate log: `ls -t arch/log/ | head -5`
- Analyze: `grep "PMCTRACE" arch/log/<timestamp>/bdb.log`

## Phase 4: Waveform Analysis (When Fails)
- Generate with `itrace=true`
- Check key signals:
  - `cmdReq.valid && cmdReq.ready`
  - SRAM read/write timing
  - FSM state transitions
```

### 5.4 Check Skill

文件位置: `pkgs/skill-package/skills/buckyball/buckyball-check/SKILL.md`

```markdown
---
name: buckyball-check
description: Validate and auto-fix Buckyball Ball registration consistency
version: 1.0.0
---

# Buckyball Registration Check Skill

Validate registration consistency.

## Invariants Validated

1. `ballNum` equals `ballIdMappings` length
2. `ballId` is strictly `0, 1, 2, ...` with no gaps
3. `ballName` / `funct7` / `mnemonic` unique
4. Every `ballISA.bid` exists in `ballIdMappings`
5. Relative `config=` paths resolve
6. `inBW` / `outBW` are positive integers

## Usage

```bash
validate(chip="toy", balldomain=null)
```

## Output

```json
{
  "passed": true,
  "invariants": [
    { "name": "ballNum", "passed": true },
    ...
  ]
}
```
```

---

## Phase 6: Artifact Scanner

文件位置: `apps/driver/src/backends/buckyball/artifact-scanner.ts`

```typescript
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as crypto from "node:crypto";

export interface ArtifactPattern {
  kind: ArtifactKind;
  globs: string[];
  maxSize?: number;
}

export type ArtifactKind = "verilog" | "log" | "waveform" | "report" | "netlist" | "config" | "other";

export interface ScannedArtifact {
  path: string;
  kind: ArtifactKind;
  size: number;
  sha256: string;
  modifiedAt: number;
}

export class ArtifactScanner {
  private readonly patterns: ArtifactPattern[];

  constructor(
    private readonly workspacePath: string,
    patterns: ArtifactPattern[],
    private readonly storagePath: string = "/tmp/buckyball-artifacts",
    private readonly retentionDays: number = 30
  ) {
    this.patterns = patterns;
  }

  async scanPatterns(patterns: string[]): Promise<ScannedArtifact[]> {
    const artifacts: ScannedArtifact[] = [];
    for (const pattern of patterns) {
      const matched = await this.scanGlob(pattern);
      artifacts.push(...matched);
    }
    return artifacts;
  }

  async scanAll(): Promise<ScannedArtifact[]> {
    const artifacts: ScannedArtifact[] = [];
    for (const pattern of this.patterns) {
      for (const glob of pattern.globs) {
        const matched = await this.scanGlob(glob);
        artifacts.push(...matched.filter(a => !pattern.maxSize || a.size <= pattern.maxSize));
      }
    }
    return artifacts;
  }

  async scanAndUpload(): Promise<void> {
    const artifacts = await this.scanAll();
    for (const artifact of artifacts) {
      await this.uploadArtifact(artifact);
    }
  }

  private async scanGlob(glob: string): Promise<ScannedArtifact[]> {
    const artifacts: ScannedArtifact[] = [];
    try {
      const entries = await fs.readdir(this.workspacePath, { recursive: true });
      for (const entry of entries) {
        const fullPath = path.join(this.workspacePath, entry as string);
        try {
          const stat = await fs.stat(fullPath);
          if (stat.isFile() && this.matchGlob(entry as string, glob)) {
            const content = await fs.readFile(fullPath);
            artifacts.push({
              path: fullPath,
              kind: this.inferKind(fullPath),
              size: stat.size,
              sha256: crypto.createHash("sha256").update(content).digest("hex"),
              modifiedAt: stat.mtimeMs,
            });
          }
        } catch {}
      }
    } catch {}
    return artifacts;
  }

  private matchGlob(filePath: string, glob: string): boolean {
    const regex = new RegExp(
      "^" + glob.replace(/\*/g, ".*").replace(/\?/g, ".") + "$"
    );
    return regex.test(filePath);
  }

  private inferKind(filePath: string): ArtifactKind {
    const ext = path.extname(filePath).toLowerCase();
    const name = path.basename(filePath).toLowerCase();
    
    if ([".v", ".sv"].includes(ext)) return "verilog";
    if ([".vcd", ".fst"].includes(ext)) return "waveform";
    if (name.includes("log")) return "log";
    if (name.includes("report") || name.includes("area")) return "report";
    return "other";
  }

  private async uploadArtifact(artifact: ScannedArtifact): Promise<string> {
    // 实现上传逻辑
    return `s3://${this.storagePath}/${artifact.sha256}`;
  }
}
```

---

## API 集成设计

### 7.1 Buckyball Agent Service

文件位置: `apps/api/src/modules/agents/application/agent-buckyball.service.ts`

```typescript
export async function createBuckyballArchitect(
  appId: string,
  input: { name?: string; model?: string; skills?: string[] }
): Promise<string> {
  const {
    name = "Buckyball Architect",
    model = "claude-sonnet-5",
    skills = ["buckyball-ball", "buckyball-verify", "buckyball-check"],
  } = input;

  const environmentId = await environmentService.create({
    name: "buckyball-nix",
    appId,
    ...BUCKYBALL_ENVIRONMENT_CONFIG,
  });

  const createInput: CreateAgentInput = {
    name,
    runtimeId: "buckyball",
    environmentId,
    provider: "anthropic",
    model,
    skills,
    mcpBindings: [{
      name: "buckyball-dev",
      config: {
        kind: "sandbox-stdio",
        command: ["nix", "develop", "-c", "python3", "bbdev/mcp/__main__.py"],
        cwd: "/workspace/buckyball",
        env: { NIX_QUIET: "1", BUCKYBALL_ROOT: "/workspace/buckyball" },
        readinessProbe: { type: "log", pattern: "Starting MCP server", timeoutSeconds: 60 },
      },
    }],
    prompt: BUCKYBALL_ARCHITECT_PROMPT,
  };

  return agentService.create(appId, createInput);
}

const BUCKYBALL_ARCHITECT_PROMPT = `You are a buckyball DSA architecture expert.

## Responsibilities
1. Design efficient Ball operators for target workloads
2. Implement Balls in Chisel following the Blink protocol
3. Register Balls correctly in chip balldomain TOML
4. Verify correctness through BEMU and RTL simulation
5. Optimize for PPA using Yosys reports

## Important Rules
1. **Always use MCP tools** for all build/simulation operations
2. Do NOT call bbdev CLI or nix develop directly
3. Validate registration before and after changes

## Daily Workflow
validate → compiler_build → workload_build → bemu_sim → bebop_verilator_run → yosys_synth`;
```

---

## 测试策略

### 8.1 单元测试

```typescript
// apps/driver/src/backends/buckyball/__tests__/artifact-scanner.test.ts

import { describe, it, expect } from "vitest";
import { ArtifactScanner } from "../artifact-scanner";

describe("ArtifactScanner", () => {
  it("should scan matching artifacts", async () => {
    const scanner = new ArtifactScanner("/tmp/test", [
      { kind: "verilog", globs: ["**/*.v"] },
    ]);
    
    const artifacts = await scanner.scanAll();
    expect(Array.isArray(artifacts)).toBe(true);
  });
});
```

### 8.2 集成测试

```typescript
describe("Buckyball Driver Integration", () => {
  it("should complete full verification flow", async () => {
    const driver = new BuckyballDriverBackend();
    await driver.initialize(testContext);
    
    const result = await driver.handleMcpExecute({
      requestId: "1",
      serverId: "buckyball-dev",
      toolName: "validate",
      argumentsJson: JSON.stringify({ chip: "toy" }),
    });
    
    expect(result.outputText).toContain("passed");
    await driver.beforeShutdown();
  });
});
```

---

## 部署配置

### 9.1 Docker Compose (开发环境)

```yaml
# docker-compose.buckyball.yaml

version: "3.8"
services:
  mosoo-api:
    build: ./mosoo
    ports:
      - "3000:3000"
    volumes:
      - buckyball-workspace:/workspace/buckyball
  
  minio:
    image: minio/minio
    ports:
      - "9000:9000"

volumes:
  buckyball-workspace:
```

### 9.2 环境变量配置

```bash
# .env.buckyball

BUCKYBALL_ROOT=/workspace/buckyball
NIX_SKIP_BINARY_CACHE=0
BBDEV_HTTP_PORT=5100
ARTIFACT_RETENTION_DAYS=30
DEFAULT_VERILATOR_CONFIG=sims.verilator.BuckyballToyVerilatorConfig
SIMULATION_TIMEOUT_SECONDS=3600
MAX_PARALLEL_JOBS=16
```

---

## 附录

### A. 产物映射表

| bbdev Workflow | 产物类型 | 典型路径 |
|----------------|----------|----------|
| compiler_build | Verilog | arch/generated-src/**/*.v |
| bebop_verilator_run | Log, Waveform | arch/log/<timestamp>/* |
| yosys_synth | Report | bbdev/api/steps/yosys/log/*.txt |

### B. MCP 工具完整列表

| 工具 | 参数 | 超时 |
|------|------|------|
| validate | chip, balldomain? | 30s |
| bbdev_compiler_build | chip, stable? | 30min |
| bbdev_workload_build | chip | 10min |
| bbdev_bemu_sim | chip, binary | 5min |
| bbdev_bebop_verilator_run | binary, config, jobs? | 60min |
| bbdev_yosys_synth | chip, top | 30min |

---

*文档版本: 1.0.0*
*最后更新: 2026-08-03*
