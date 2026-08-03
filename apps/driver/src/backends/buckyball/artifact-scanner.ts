// 产物扫描器
// 位置: apps/driver/src/backends/buckyball/artifact-scanner.ts

import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as crypto from "node:crypto";

/**
 * 产物模式定义
 */
export interface ArtifactPattern {
  kind: ArtifactKind;
  globs: string[];
  maxSize?: number;
}

/**
 * 产物类型
 */
export type ArtifactKind =
  | "verilog"
  | "log"
  | "waveform"
  | "report"
  | "netlist"
  | "config"
  | "other";

/**
 * 扫描到的产物
 */
export interface ScannedArtifact {
  path: string;
  kind: ArtifactKind;
  size: number;
  sha256: string;
  modifiedAt: number;
}

/**
 * 产物上传结果
 */
export interface UploadResult {
  url: string;
  artifact: ScannedArtifact;
}

/**
 * 产物扫描器
 *
 * 扫描 buckyball 工作区中的产物文件，
 * 计算 SHA256 并上传到存储服务
 */
export class ArtifactScanner {
  private readonly defaultPatterns: ArtifactPattern[] = [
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
      maxSize: 10 * 1024 * 1024, // 10MB
    },
    { kind: "netlist", globs: ["bbdev/api/steps/yosys/log/*.v"] },
  ];

  constructor(
    private readonly workspacePath: string,
    patterns: ArtifactPattern[] = [],
    private readonly storagePath: string = "/tmp/buckyball-artifacts",
    private readonly retentionDays: number = 30,
    private readonly patternsToUse: ArtifactPattern[] = patterns.length > 0 ? patterns : this.defaultPatterns
  ) {}

  /**
   * 扫描特定模式的所有产物
   */
  async scanPatterns(patterns: string[]): Promise<ScannedArtifact[]> {
    const artifacts: ScannedArtifact[] = [];

    for (const pattern of patterns) {
      const matched = await this.scanGlob(pattern);
      artifacts.push(...matched);
    }

    return artifacts;
  }

  /**
   * 扫描所有已知模式
   */
  async scanAll(): Promise<ScannedArtifact[]> {
    const artifacts: ScannedArtifact[] = [];

    for (const pattern of this.patternsToUse) {
      for (const glob of pattern.globs) {
        const matched = await this.scanGlob(glob);

        const filtered = matched.filter((a) => {
          if (pattern.maxSize && a.size > pattern.maxSize) {
            return false;
          }
          return true;
        });

        artifacts.push(...filtered);
      }
    }

    return artifacts;
  }

  /**
   * 扫描并上传
   */
  async scanAndUpload(): Promise<UploadResult[]> {
    const artifacts = await this.scanAll();
    const results: UploadResult[] = [];

    for (const artifact of artifacts) {
      const url = await this.uploadArtifact(artifact);
      results.push({ url, artifact });
    }

    return results;
  }

  /**
   * 扫描单个 glob 模式
   */
  private async scanGlob(glob: string): Promise<ScannedArtifact[]> {
    const artifacts: ScannedArtifact[] = [];
    const basePath = path.join(this.workspacePath, glob.replace(/^\//, ""));
    const pattern = this.globToRegex(glob);

    try {
      const entries = await fs.readdir(this.workspacePath, { recursive: true });

      for (const entry of entries) {
        const fullPath = path.join(this.workspacePath, entry as string);

        try {
          const stat = await fs.stat(fullPath);

          if (!stat.isFile()) continue;
          if (!pattern.test(entry as string)) continue;

          const artifact = await this.createArtifact(fullPath, stat);
          artifacts.push(artifact);
        } catch {
          // 忽略无法访问的文件
        }
      }
    } catch {
      // 目录不存在
    }

    return artifacts;
  }

  /**
   * 创建产物记录
   */
  private async createArtifact(filePath: string, stat: Awaited<ReturnType<typeof fs.stat>>): Promise<ScannedArtifact> {
    const content = await fs.readFile(filePath);
    const sha256 = crypto.createHash("sha256").update(content).digest("hex");

    const kind = this.inferKind(filePath);

    return {
      path: filePath,
      kind,
      size: stat.size,
      sha256,
      modifiedAt: stat.mtimeMs,
    };
  }

  /**
   * 推断产物类型
   */
  private inferKind(filePath: string): ArtifactKind {
    const ext = path.extname(filePath).toLowerCase();
    const name = path.basename(filePath).toLowerCase();

    if ([".v", ".sv", ".vh"].includes(ext)) {
      return "verilog";
    }

    if ([".vcd", ".fst", ".ghw"].includes(ext)) {
      return "waveform";
    }

    if (name.includes("log") || name.includes("stdout") || name.includes("disasm")) {
      return "log";
    }

    if (name.includes("report") || name.includes("area") || name.includes("timing")) {
      return "report";
    }

    if (name.includes("netlist") || ext === ".eblif") {
      return "netlist";
    }

    if ([".toml", ".yaml", ".json"].includes(ext)) {
      return "config";
    }

    return "other";
  }

  /**
   * 将 glob 模式转换为正则表达式
   */
  private globToRegex(glob: string): RegExp {
    const escaped = glob
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\?/g, ".");

    return new RegExp(`^${escaped}$`);
  }

  /**
   * 上传到存储服务
   */
  private async uploadArtifact(artifact: ScannedArtifact): Promise<string> {
    // TODO: 实现实际上传逻辑
    // 这需要与 File Service API 集成
    return `s3://${this.storagePath}/${artifact.sha256}/${path.basename(artifact.path)}`;
  }

  /**
   * 获取默认扫描模式
   */
  getDefaultPatterns(): ArtifactPattern[] {
    return this.defaultPatterns;
  }

  /**
   * 设置新的扫描模式
   */
  setPatterns(patterns: ArtifactPattern[]): void {
    this.patternsToUse.length = 0;
    this.patternsToUse.push(...patterns);
  }
}
