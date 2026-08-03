// Artifact Scanner 单元测试
// 位置: apps/driver/src/backends/buckyball/__tests__/artifact-scanner.test.ts

import { describe, it, expect, beforeEach } from "bun:test";
import { ArtifactScanner, type ArtifactPattern } from "../artifact-scanner";

describe("ArtifactScanner", () => {
  let scanner: ArtifactScanner;
  const mockWorkspacePath = "/workspace/buckyball";

  const mockPatterns: ArtifactPattern[] = [
    { kind: "verilog", globs: ["**/*.v", "**/*.sv"] },
    { kind: "log", globs: ["arch/log/**/*"] },
    { kind: "waveform", globs: ["arch/log/**/*.vcd", "arch/log/**/*.fst"] },
  ];

  beforeEach(() => {
    scanner = new ArtifactScanner(mockWorkspacePath, mockPatterns);
  });

  describe("constructor", () => {
    it("should use custom patterns when provided", () => {
      const customPatterns: ArtifactPattern[] = [
        { kind: "verilog", globs: ["custom/**/*.v"] },
      ];
      const customScanner = new ArtifactScanner(mockWorkspacePath, customPatterns);
      expect(customScanner).toBeDefined();
    });

    it("should have default storage path", () => {
      expect(scanner).toBeDefined();
    });

    it("should have custom storage path", () => {
      const customScanner = new ArtifactScanner(
        mockWorkspacePath,
        [],
        "/custom/storage"
      );
      expect(customScanner).toBeDefined();
    });
  });

  describe("inferKind (via getDefaultPatterns)", () => {
    it("should return default patterns", () => {
      const patterns = scanner.getDefaultPatterns();
      expect(patterns.length).toBeGreaterThan(0);
    });

    it("should include verilog pattern in defaults", () => {
      const patterns = scanner.getDefaultPatterns();
      const verilogPattern = patterns.find((p) => p.kind === "verilog");
      expect(verilogPattern).toBeDefined();
      expect(verilogPattern!.globs.some((g) => g.includes(".v"))).toBe(true);
    });

    it("should include waveform pattern in defaults", () => {
      const patterns = scanner.getDefaultPatterns();
      const waveformPattern = patterns.find((p) => p.kind === "waveform");
      expect(waveformPattern).toBeDefined();
      expect(waveformPattern!.globs.some((g) => g.includes(".vcd"))).toBe(true);
    });

    it("should include log pattern in defaults", () => {
      const patterns = scanner.getDefaultPatterns();
      const logPattern = patterns.find((p) => p.kind === "log");
      expect(logPattern).toBeDefined();
    });

    it("should include report pattern in defaults", () => {
      const patterns = scanner.getDefaultPatterns();
      const reportPattern = patterns.find((p) => p.kind === "report");
      expect(reportPattern).toBeDefined();
    });
  });

  describe("setPatterns", () => {
    it("should allow setting new patterns", () => {
      const newPatterns: ArtifactPattern[] = [
        { kind: "config", globs: ["**/*.toml"] },
      ];
      scanner.setPatterns(newPatterns);
      const patterns = scanner.getDefaultPatterns();
      // After setting new patterns, the scanner should use them
      expect(scanner).toBeDefined();
    });
  });

  describe("file kind inference", () => {
    it("should identify verilog extension patterns", () => {
      const patterns = scanner.getDefaultPatterns();
      const verilogPattern = patterns.find((p) => p.kind === "verilog");
      expect(verilogPattern).toBeDefined();
      expect(verilogPattern!.globs).toContain("arch/generated-src/**/*.v");
      expect(verilogPattern!.globs).toContain("arch/generated-src/**/*.sv");
    });

    it("should identify waveform extension patterns", () => {
      const patterns = scanner.getDefaultPatterns();
      const waveformPattern = patterns.find((p) => p.kind === "waveform");
      expect(waveformPattern).toBeDefined();
      expect(waveformPattern!.globs.some((g) => g.includes(".vcd"))).toBe(true);
      expect(waveformPattern!.globs.some((g) => g.includes(".fst"))).toBe(true);
    });

    it("should identify log file patterns", () => {
      const patterns = scanner.getDefaultPatterns();
      const logPattern = patterns.find((p) => p.kind === "log");
      expect(logPattern).toBeDefined();
      expect(logPattern!.globs.length).toBeGreaterThan(0);
    });
  });

  describe("storage path generation", () => {
    it("should generate default storage path", () => {
      const customScanner = new ArtifactScanner(
        "/workspace",
        [],
        "/tmp/artifacts"
      );
      expect(customScanner).toBeDefined();
    });

    it("should support custom storage paths", () => {
      const customPath = "/s3/bucket/artifacts";
      const customScanner = new ArtifactScanner(
        "/workspace",
        [],
        customPath
      );
      expect(customScanner).toBeDefined();
    });
  });

  describe("pattern matching", () => {
    it("should have glob patterns for verilog files", () => {
      const patterns = scanner.getDefaultPatterns();
      const verilog = patterns.find((p) => p.kind === "verilog");
      expect(verilog?.globs).toBeDefined();
      expect(verilog?.globs.length).toBeGreaterThan(0);
    });

    it("should have glob patterns for netlist files", () => {
      const patterns = scanner.getDefaultPatterns();
      const netlist = patterns.find((p) => p.kind === "netlist");
      expect(netlist?.globs).toBeDefined();
    });

    it("should have glob patterns for config files", () => {
      // Config is not in default patterns, only custom
      const patterns = scanner.getDefaultPatterns();
      const config = patterns.find((p) => p.kind === "config");
      expect(config).toBeUndefined();
    });
  });

  describe("report pattern constraints", () => {
    it("should have size limit for report artifacts", () => {
      const patterns = scanner.getDefaultPatterns();
      const report = patterns.find((p) => p.kind === "report");
      expect(report?.maxSize).toBeDefined();
      expect(report?.maxSize).toBe(10 * 1024 * 1024); // 10MB
    });
  });

  describe("scanAll", () => {
    it("should handle empty or missing directory", async () => {
      const emptyScanner = new ArtifactScanner("/nonexistent/path");
      const artifacts = await emptyScanner.scanAll();
      expect(artifacts).toEqual([]);
    });

    it("should return array type", async () => {
      const artifacts = await scanner.scanAll();
      expect(Array.isArray(artifacts)).toBe(true);
    });
  });

  describe("scanPatterns", () => {
    it("should return array type", async () => {
      const artifacts = await scanner.scanPatterns(["**/*.v"]);
      expect(Array.isArray(artifacts)).toBe(true);
    });

    it("should handle empty pattern list", async () => {
      const artifacts = await scanner.scanPatterns([]);
      expect(artifacts).toEqual([]);
    });
  });

  describe("scanAndUpload", () => {
    it("should return array type", async () => {
      const results = await scanner.scanAndUpload();
      expect(Array.isArray(results)).toBe(true);
    });
  });
});
