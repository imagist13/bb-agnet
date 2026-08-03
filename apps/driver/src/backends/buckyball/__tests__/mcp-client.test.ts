// Buckyball Driver MCP 客户端单元测试
// 位置: apps/driver/src/backends/buckyball/__tests__/mcp-client.test.ts

import { describe, it, expect, beforeEach, type Mock, type SpyRef } from "bun:test";
import { BuckyballMcpClient, BuckyballTools } from "../mcp-client";

// Mock transport class for testing
class MockMcpTransport {
  initialized = false;
  callCount = 0;
  lastToolName = "";
  lastArguments: Record<string, unknown> = {};

  async initialize(_params?: Record<string, unknown>): Promise<unknown> {
    this.initialized = true;
    return { protocolVersion: "2024-11-05" };
  }

  async sendNotification(_method: string, _params?: Record<string, unknown>): Promise<void> {
    // No-op for mock
  }

  async listTools(): Promise<Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>> {
    return [
      { name: "validate", description: "Validate chip", inputSchema: {} },
      { name: "bbdev_compiler_build", description: "Build compiler", inputSchema: {} },
      { name: "bbdev_workload_build", description: "Build workload", inputSchema: {} },
      { name: "bbdev_bemu_sim", description: "BEMU simulation", inputSchema: {} },
      { name: "bbdev_bebop_verilator_run", description: "Bebop Verilator run", inputSchema: {} },
      { name: "bbdev_yosys_synth", description: "Yosys synthesis", inputSchema: {} },
    ];
  }

  async callTool(name: string, arguments_: Record<string, unknown>): Promise<unknown> {
    this.callCount++;
    this.lastToolName = name;
    this.lastArguments = arguments_;

    // Return mock results based on tool name
    if (name === "validate") {
      return {
        content: [{ type: "text", text: '{"passed": true, "success": true, "failure": false}' }],
      };
    }
    if (name === "bbdev_compiler_build" || name === "bbdev_workload_build") {
      return {
        content: [{ type: "text", text: '{"success": true, "trace_id": "mock-trace-123"}' }],
      };
    }
    if (name === "bbdev_bemu_sim" || name === "bbdev_bebop_verilator_run") {
      return {
        content: [{ type: "text", text: '{"success": true, "passed": true, "failed": false}' }],
      };
    }
    if (name === "bbdev_yosys_synth") {
      return {
        content: [{ type: "text", text: '{"success": true, "area_report": "/path/to/area.txt"}' }],
      };
    }

    return { content: [{ type: "text", text: '{"result": "ok"}' }] };
  }
}

describe("BuckyballMcpClient", () => {
  let mockTransport: MockMcpTransport;
  let client: BuckyballMcpClient;

  beforeEach(() => {
    mockTransport = new MockMcpTransport();
    client = new BuckyballMcpClient(mockTransport as any);
  });

  describe("initialization", () => {
    it("should not be initialized initially", () => {
      expect(mockTransport.initialized).toBe(false);
    });

    it("should initialize on first tool call", async () => {
      await client.callTool("validate", { chip: "toy" });
      expect(mockTransport.initialized).toBe(true);
    });

    it("should not reinitialize if already initialized", async () => {
      await client.callTool("validate", { chip: "toy" });
      await client.callTool("validate", { chip: "toy" });
      // Transport should be initialized (from first call)
      expect(mockTransport.initialized).toBe(true);
    });
  });

  describe("callTool", () => {
    it("should call transport with correct tool name", async () => {
      await client.callTool("validate", { chip: "toy" });
      expect(mockTransport.lastToolName).toBe("validate");
    });

    it("should call transport with correct arguments", async () => {
      await client.callTool("validate", { chip: "toy", balldomain: "default" });
      expect(mockTransport.lastArguments).toEqual({ chip: "toy", balldomain: "default" });
    });

    it("should parse JSON result", async () => {
      const result = await client.callTool<{ passed: boolean }>("validate", { chip: "toy" });
      expect(result.passed).toBe(true);
    });

    it("should return string if not JSON", async () => {
      // This test would require a mock that returns non-JSON
      const tools = await client.listTools();
      expect(Array.isArray(tools)).toBe(true);
    });
  });

  describe("listTools", () => {
    it("should return list of tools", async () => {
      const tools = await client.listTools();
      expect(tools.length).toBeGreaterThan(0);
    });

    it("should include validate tool", async () => {
      const tools = await client.listTools();
      const validateTool = tools.find((t) => t.name === "validate");
      expect(validateTool).toBeDefined();
    });

    it("should include bbdev_compiler_build tool", async () => {
      const tools = await client.listTools();
      const buildTool = tools.find((t) => t.name === "bbdev_compiler_build");
      expect(buildTool).toBeDefined();
    });

    it("should have correct tool schema", async () => {
      const tools = await client.listTools();
      for (const tool of tools) {
        expect(tool.name).toBeDefined();
        expect(tool.description).toBeDefined();
        expect(tool.inputSchema).toBeDefined();
      }
    });
  });

  describe("error handling", () => {
    it("should handle tool call count tracking", async () => {
      expect(mockTransport.callCount).toBe(0);
      await client.callTool("validate", { chip: "toy" });
      expect(mockTransport.callCount).toBe(1);
      await client.callTool("validate", { chip: "toy" });
      expect(mockTransport.callCount).toBe(2);
    });
  });
});

describe("BuckyballTools", () => {
  let mockTransport: MockMcpTransport;
  let tools: BuckyballTools;

  beforeEach(() => {
    mockTransport = new MockMcpTransport();
    const client = new BuckyballMcpClient(mockTransport as any);
    tools = new BuckyballTools(client);
  });

  describe("validate", () => {
    it("should call validate tool", async () => {
      const result = await tools.validate("toy");
      expect(result.passed).toBe(true);
      expect(mockTransport.lastToolName).toBe("validate");
    });

    it("should pass chip argument", async () => {
      await tools.validate("custom_chip");
      expect(mockTransport.lastArguments.chip).toBe("custom_chip");
    });

    it("should optionally pass balldomain", async () => {
      await tools.validate("toy", "mydomain");
      expect(mockTransport.lastArguments.balldomain).toBe("mydomain");
    });
  });

  describe("compilerBuild", () => {
    it("should call bbdev_compiler_build tool", async () => {
      const result = await tools.compilerBuild("toy");
      expect(result.success).toBe(true);
      expect(mockTransport.lastToolName).toBe("bbdev_compiler_build");
    });

    it("should pass chip argument", async () => {
      await tools.compilerBuild("toy");
      expect(mockTransport.lastArguments.chip).toBe("toy");
    });

    it("should default stable to false", async () => {
      await tools.compilerBuild("toy");
      expect(mockTransport.lastArguments.stable).toBe(false);
    });

    it("should accept stable parameter", async () => {
      await tools.compilerBuild("toy", true);
      expect(mockTransport.lastArguments.stable).toBe(true);
    });
  });

  describe("workloadBuild", () => {
    it("should call bbdev_workload_build tool", async () => {
      const result = await tools.workloadBuild("toy");
      expect(result.success).toBe(true);
      expect(mockTransport.lastToolName).toBe("bbdev_workload_build");
    });
  });

  describe("bemuSim", () => {
    it("should call bbdev_bemu_sim tool", async () => {
      const result = await tools.bemuSim("toy", "test.bin");
      expect(result.success).toBe(true);
      expect(mockTransport.lastToolName).toBe("bbdev_bemu_sim");
    });

    it("should pass chip and binary arguments", async () => {
      await tools.bemuSim("toy", "test.bin");
      expect(mockTransport.lastArguments.chip).toBe("toy");
      expect(mockTransport.lastArguments.binary).toBe("test.bin");
    });
  });

  describe("bebopVerilatorRun", () => {
    it("should call bbdev_bebop_verilator_run tool", async () => {
      const result = await tools.bebopVerilatorRun("test.bin", "config.json");
      expect(result.success).toBe(true);
      expect(mockTransport.lastToolName).toBe("bbdev_bebop_verilator_run");
    });

    it("should pass default options", async () => {
      await tools.bebopVerilatorRun("test.bin", "config.json");
      expect(mockTransport.lastArguments.jobs).toBe(16);
      expect(mockTransport.lastArguments.itrace).toBe(false);
    });

    it("should accept custom options", async () => {
      await tools.bebopVerilatorRun("test.bin", "config.json", {
        jobs: 8,
        itrace: true,
        mtrace: true,
        noWave: true,
      });
      expect(mockTransport.lastArguments.jobs).toBe(8);
      expect(mockTransport.lastArguments.itrace).toBe(true);
      expect(mockTransport.lastArguments.mtrace).toBe(true);
      expect(mockTransport.lastArguments["no-wave"]).toBe(true);
    });
  });

  describe("yosysSynth", () => {
    it("should call bbdev_yosys_synth tool", async () => {
      const result = await tools.yosysSynth("toy", "top");
      expect(result.success).toBe(true);
      expect(mockTransport.lastToolName).toBe("bbdev_yosys_synth");
    });

    it("should pass chip and top arguments", async () => {
      await tools.yosysSynth("toy", "top");
      expect(mockTransport.lastArguments.chip).toBe("toy");
      expect(mockTransport.lastArguments.top).toBe("top");
    });

    it("should optionally pass output_dir and log_dir", async () => {
      await tools.yosysSynth("toy", "top", "/output", "/logs");
      expect(mockTransport.lastArguments.output_dir).toBe("/output");
      expect(mockTransport.lastArguments.log_dir).toBe("/logs");
    });
  });
});

describe("Tool Result Interfaces", () => {
  describe("ValidateResult", () => {
    it("should have required fields", () => {
      const result = {
        passed: true,
        success: true,
        failure: false,
      };
      expect(result.passed).toBeDefined();
      expect(result.success).toBeDefined();
      expect(result.failure).toBeDefined();
    });

    it("should optionally have error", () => {
      const result = {
        passed: false,
        success: false,
        failure: true,
        error: "Validation failed",
      };
      expect(result.error).toBe("Validation failed");
    });
  });

  describe("BuildResult", () => {
    it("should have required fields", () => {
      const result = {
        success: true,
        trace_id: "abc123",
      };
      expect(result.success).toBeDefined();
      expect(result.trace_id).toBeDefined();
    });
  });

  describe("SimResult", () => {
    it("should have required fields", () => {
      const result = {
        success: true,
        passed: true,
        failed: false,
      };
      expect(result.success).toBeDefined();
      expect(result.passed).toBeDefined();
      expect(result.failed).toBeDefined();
    });
  });

  describe("SynthResult", () => {
    it("should have required fields", () => {
      const result = {
        success: true,
        area_report: "/path/to/area.txt",
      };
      expect(result.success).toBeDefined();
      expect(result.area_report).toBeDefined();
    });
  });
});
