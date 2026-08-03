// MCP 客户端封装
// 位置: apps/driver/src/backends/buckyball/mcp-client.ts

import { McpSandboxStdioTransport } from "./sandbox-stdio-transport";

/**
 * MCP 工具调用结果
 */
export interface MpcToolResult {
  content: Array<{
    type: "text" | "image" | "resource";
    text?: string;
    data?: string;
    mimeType?: string;
  }>;
  isError?: boolean;
}

/**
 * MCP 工具定义
 */
export interface MpcTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/**
 * Buckyball MCP 客户端
 *
 * 封装对 buckyball-dev MCP server 的调用
 */
export class BuckyballMcpClient {
  private initialized = false;

  constructor(private readonly transport: McpSandboxStdioTransport) {}

  /**
   * 初始化 MCP 连接
   */
  async initialize(): Promise<void> {
    if (this.initialized) return;

    await this.transport.initialize({
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      clientInfo: {
        name: "mosoo-buckyball-driver",
        version: "1.0.0",
      },
    });

    await this.transport.sendNotification("initialized", {
      capabilities: { tools: {} },
    });

    this.initialized = true;
  }

  /**
   * 调用 buckyball 工具
   */
  async callTool<T = unknown>(
    toolName: string,
    arguments_: Record<string, unknown>
  ): Promise<T> {
    if (!this.initialized) {
      await this.initialize();
    }

    const result = await this.transport.callTool(toolName, arguments_);

    const parsed = this.parseToolResult(result);

    if (parsed.isError) {
      throw new Error(`Tool ${toolName} returned error`);
    }

    const textContent = parsed.content?.[0]?.text ?? "";
    const parsedText = this.parseToolResultText(textContent);
    if (typeof parsedText === "object" && parsedText !== null) {
      return parsedText as T;
    }

    return parsedText as T;
  }

  /**
   * 获取可用工具列表
   */
  async listTools(): Promise<MpcTool[]> {
    if (!this.initialized) {
      await this.initialize();
    }

    return this.transport.listTools();
  }

  /**
   * 解析工具结果
   */
  private parseToolResult(result: unknown): MpcToolResult {
    if (typeof result === "object" && result !== null) {
      return result as MpcToolResult;
    }

    return {
      content: [{ type: "text", text: String(result) }],
    };
  }

  /**
   * 解析工具结果文本
   */
  private parseToolResultText(text: string): unknown {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
}

/**
 * Buckyball 特定工具调用封装
 */
export class BuckyballTools {
  constructor(private readonly client: BuckyballMcpClient) {}

  /**
   * 验证 chip 配置
   */
  async validate(chip: string, balldomain?: string): Promise<ValidateResult> {
    return this.client.callTool<ValidateResult>("validate", {
      chip,
      ...(balldomain ? { balldomain } : {}),
    });
  }

  /**
   * 编译 chip 编译器
   */
  async compilerBuild(chip: string, stable = false): Promise<BuildResult> {
    return this.client.callTool<BuildResult>("bbdev_compiler_build", {
      chip,
      stable,
    });
  }

  /**
   * 编译 workload
   */
  async workloadBuild(chip: string): Promise<BuildResult> {
    return this.client.callTool<BuildResult>("bbdev_workload_build", {
      chip,
    });
  }

  /**
   * BEMU 仿真
   */
  async bemuSim(chip: string, binary: string): Promise<SimResult> {
    return this.client.callTool<SimResult>("bbdev_bemu_sim", {
      chip,
      binary,
    });
  }

  /**
   * Bebop Verilator 运行
   */
  async bebopVerilatorRun(
    binary: string,
    config: string,
    options?: {
      jobs?: number;
      itrace?: boolean;
      mtrace?: boolean;
      pmctrace?: boolean;
      ctrace?: boolean;
      banktrace?: boolean;
      noWave?: boolean;
    }
  ): Promise<SimResult> {
    return this.client.callTool<SimResult>("bbdev_bebop_verilator_run", {
      binary,
      config,
      jobs: options?.jobs ?? 16,
      itrace: options?.itrace ?? false,
      mtrace: options?.mtrace ?? false,
      pmctrace: options?.pmctrace ?? false,
      ctrace: options?.ctrace ?? false,
      banktrace: options?.banktrace ?? false,
      "no-wave": options?.noWave ?? false,
    });
  }

  /**
   * Yosys 综合
   */
  async yosysSynth(
    chip: string,
    top: string,
    outputDir?: string,
    logDir?: string
  ): Promise<SynthResult> {
    return this.client.callTool<SynthResult>("bbdev_yosys_synth", {
      chip,
      top,
      ...(outputDir ? { output_dir: outputDir } : {}),
      ...(logDir ? { log_dir: logDir } : {}),
    });
  }
}

/**
 * 验证结果
 */
export interface ValidateResult {
  passed: boolean;
  success: boolean;
  failure: boolean;
  error?: string;
  invariants?: Array<{
    name: string;
    passed: boolean;
    message?: string;
  }>;
}

/**
 * 构建结果
 */
export interface BuildResult {
  success: boolean;
  trace_id?: string;
  error?: string;
}

/**
 * 仿真结果
 */
export interface SimResult {
  success: boolean;
  passed?: boolean;
  failed?: boolean;
  trace_id?: string;
  log_path?: string;
  error?: string;
}

/**
 * 综合结果
 */
export interface SynthResult {
  success: boolean;
  area_report?: string;
  timing_report?: string;
  hierarchy_report?: string;
  trace_id?: string;
  error?: string;
}
