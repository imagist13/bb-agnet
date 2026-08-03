// Buckyball Driver Backend 主入口
// 位置: apps/driver/src/backends/buckyball/index.ts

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
import { ArtifactScanner, type ArtifactPattern } from "./artifact-scanner";

const BUCKYBALL_RUNTIME_ID = "buckyball";

/**
 * Buckyball Driver Backend
 *
 * 负责管理 buckyball 硬件开发工具链的 Driver 后端实现
 */
export class BuckyballDriverBackend implements DriverBackend {
  private mcpTransport: McpSandboxStdioTransport | null = null;
  private mcpClient: BuckyballMcpClient | null = null;
  private artifactScanner: ArtifactScanner | null = null;
  private runtimeSettings: BuckyballRuntimeSettings;

  constructor(runtimeSettings: BuckyballRuntimeSettings = {}) {
    this.runtimeSettings = runtimeSettings;
  }

  /**
   * 初始化 Driver Backend
   */
  async initialize(ctx: DriverContext): Promise<void> {
    const workspacePath = ctx.environment.paths.workspace;
    const buckyballRoot = this.runtimeSettings.buckyballRoot ?? workspacePath;

    // 1. 验证 buckyball 环境
    await this.validateEnvironment(buckyballRoot);

    // 2. 初始化 MCP stdio 传输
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

    // 3. 启动 MCP Server
    await this.mcpTransport.start();

    // 4. 创建 MCP 客户端
    this.mcpClient = new BuckyballMcpClient(this.mcpTransport);

    // 5. 初始化产物扫描器
    this.artifactScanner = new ArtifactScanner(buckyballRoot, ARTIFACT_PATTERNS);

    // 6. 上报能力
    ctx.emitCapabilities([
      { id: "text_stream", status: "supported", version: "1" },
      { id: "tool_stream", status: "supported", version: "1" },
      { id: "mcp_execute", status: "supported", version: "1" },
      { id: "file_change", status: "supported", version: "1" },
      { id: "native_resume", status: "supported", version: "1" },
    ]);
  }

  /**
   * 处理输入开始
   */
  async handleInputStart(cmd: InputStartCommand): Promise<void> {
    const systemPrompt = this.buildSystemPrompt();
    const toolSchemas = BUCKYBALL_TOOLS.map((tool) => tool.schema);

    cmd.context.systemPrompt = systemPrompt;
    cmd.context.tools = toolSchemas;
  }

  /**
   * 处理 MCP 执行
   */
  async handleMcpExecute(cmd: McpExecuteCommand): Promise<McpExecuteCommandResult> {
    if (!this.mcpClient) {
      throw new Error("MCP client not initialized");
    }

    const startTime = Date.now();

    try {
      const args = cmd.argumentsJson ? JSON.parse(cmd.argumentsJson) : {};
      const result = await this.mcpClient.callTool(cmd.toolName, args);

      // 扫描产物（异步）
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

  /**
   * 关闭前处理
   */
  async beforeShutdown(): Promise<void> {
    // 1. 扫描并上传最终产物
    if (this.artifactScanner) {
      await this.artifactScanner.scanAndUpload();
    }

    // 2. 关闭 MCP 传输
    if (this.mcpTransport) {
      await this.mcpTransport.close();
    }
  }

  /**
   * 验证 buckyball 环境
   */
  private async validateEnvironment(buckyballRoot: string): Promise<void> {
    const requiredPaths = [
      `${buckyballRoot}/bbdev`,
      `${buckyballRoot}/bbdev/mcp/__main__.py`,
      `${buckyballRoot}/arch`,
      `${buckyballRoot}/examples`,
    ];

    for (const path of requiredPaths) {
      const exists = await this.fileExists(path);
      if (!exists) {
        throw new Error(`Required path not found: ${path}`);
      }
    }
  }

  private async fileExists(path: string): Promise<boolean> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fs = require("node:fs/promises");
      await fs.access(path);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 构建 System Prompt
   */
  private buildSystemPrompt(): string {
    return `You are a buckyball DSA hardware development assistant.

## Project Overview
buckyball is a RISC-V based DSA (Domain Specific Architecture) framework.
You are working within the buckyball toolchain to design, implement, and verify hardware accelerators.

## Working Directory
All operations must be performed in /workspace/buckyball.

## Important Rules
1. **Always use MCP tools** for all build/simulation operations
2. Do NOT call bbdev CLI or nix develop directly
3. Follow the Blink protocol for Ball implementations
4. Maintain registration invariants when modifying Ball configs

## Daily Development Path
validate → compiler_build → workload_build → bemu_sim → bebop_verilator_run → yosys_synth

## MCP Tools Available
Use the MCP tools provided by buckyball-dev for all operations:
- validate(chip, balldomain?) - Validate TOML registration
- bbdev_compiler_build(chip, stable?) - Build compiler
- bbdev_workload_build(chip) - Build workload
- bbdev_bemu_sim(chip, binary) - Software simulation
- bbdev_bebop_verilator_run(binary, config, ...) - RTL simulation
- bbdev_yosys_synth(chip, top) - Synthesis and PPA
`;
  }

  /**
   * 调度产物扫描
   */
  private scheduleArtifactScan(toolName: string): void {
    const scanMap: Record<string, string[]> = {
      bbdev_compiler_build: ["arch/generated-src/**/*.v", "arch/generated-src/**/*.sv"],
      bbdev_bebop_verilator_run: ["arch/log/**/*", "arch/log/**/*.vcd", "arch/log/**/*.fst"],
      bbdev_yosys_synth: ["bbdev/api/steps/yosys/log/**/*"],
    };

    const patterns = scanMap[toolName];
    if (patterns && this.artifactScanner) {
      this.artifactScanner.scanPatterns(patterns).catch(console.error);
    }
  }
}

/**
 * 产物扫描模式配置
 */
const ARTIFACT_PATTERNS: ArtifactPattern[] = [
  { kind: "verilog", globs: ["arch/generated-src/**/*.v", "arch/generated-src/**/*.sv"] },
  { kind: "log", globs: ["arch/log/**/stdout.log", "arch/log/**/disasm.log", "arch/log/**/bdb.log"] },
  { kind: "waveform", globs: ["arch/log/**/*.vcd", "arch/log/**/*.fst"] },
  {
    kind: "report",
    globs: [
      "bbdev/api/steps/yosys/log/area_report.txt",
      "bbdev/api/steps/yosys/log/timing_report.txt",
      "bbdev/api/steps/yosys/log/hierarchy_report.txt",
    ],
  },
  { kind: "netlist", globs: ["bbdev/api/steps/yosys/log/*.v"] },
];

/**
 * Buckyball 工具定义
 */
const BUCKYBALL_TOOLS = [
  {
    name: "validate",
    description: "Validate chip balldomain TOML registration",
    schema: {
      name: "validate",
      description: "Check TOML invariants",
      inputSchema: {
        type: "object",
        properties: {
          chip: { type: "string", description: "Chip name" },
          balldomain: { type: "string", description: "Balldomain file (optional)" },
        },
        required: ["chip"],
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
          chip: { type: "string", description: "Chip name" },
          stable: { type: "boolean", description: "Use stable build" },
        },
        required: ["chip"],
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
          chip: { type: "string", description: "Chip name" },
        },
        required: ["chip"],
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
          chip: { type: "string", description: "Chip name" },
          binary: { type: "string", description: "Binary name" },
        },
        required: ["chip", "binary"],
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
          binary: { type: "string", description: "Binary name" },
          config: { type: "string", description: "Verilator config class" },
          jobs: { type: "number", description: "Parallel jobs" },
          itrace: { type: "boolean", description: "Enable instruction trace" },
          mtrace: { type: "boolean", description: "Enable memory trace" },
          pmctrace: { type: "boolean", description: "Enable PMC trace" },
        },
        required: ["binary", "config"],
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
          chip: { type: "string", description: "Chip name" },
          top: { type: "string", description: "Top module name" },
        },
        required: ["chip", "top"],
      },
    },
  },
];

export { BUCKYBALL_TOOLS };
