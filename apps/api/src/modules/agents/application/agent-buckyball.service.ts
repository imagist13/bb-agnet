// Buckyball Agent Service
// 位置: apps/api/src/modules/agents/application/agent-buckyball.service.ts

import type { AgentId, AppId } from "@mosoo/id";
import type { CreateAgentInput } from "@mosoo/contracts/agent";

import { AgentService } from "./agent.service";
import { BuckyballEnvironmentService } from "../../environments/application/environment-buckyball.service";
import { BUCKYBALL_DEFAULT_AGENT_CONFIG, BUCKYBALL_CI_RUNNER_CONFIG } from "@mosoo/runtime-catalog";

/**
 * Buckyball Agent Service
 *
 * 提供 Buckyball 特定 Agent 的创建和管理
 */
export class BuckyballAgentService {
  constructor(
    private readonly agentService: AgentService,
    private readonly environmentService: BuckyballEnvironmentService
  ) {}

  /**
   * 创建 Buckyball Architect Agent
   */
  async createArchitect(
    appId: AppId,
    input: {
      name?: string;
      model?: string;
      skills?: string[];
    }
  ): Promise<AgentId> {
    const {
      name = BUCKYBALL_DEFAULT_AGENT_CONFIG.name,
      model = BUCKYBALL_DEFAULT_AGENT_CONFIG.model,
      skills = [...BUCKYBALL_DEFAULT_AGENT_CONFIG.skills],
    } = input;

    // 确保 buckyball 环境存在
    const environmentId = await this.environmentService.createDefault(appId);

    // 创建 Agent
    const createInput: CreateAgentInput = {
      name,
      runtimeId: "buckyball",
      environmentId,
      provider: "anthropic",
      model,
      skills,
      mcpBindings: [
        {
          name: "buckyball-dev",
          config: {
            kind: "sandbox-stdio",
            command: ["nix", "develop", "-c", "python3", "bbdev/mcp/__main__.py"],
            cwd: "/workspace/buckyball",
            env: {
              NIX_QUIET: "1",
              BUCKYBALL_ROOT: "/workspace/buckyball",
            },
            readinessProbe: {
              type: "log",
              pattern: "Starting MCP server",
              timeoutSeconds: 60,
            },
          },
        },
      ],
      prompt: BUCKYBALL_ARCHITECT_PROMPT,
    };

    return this.agentService.createAgent(appId, createInput);
  }

  /**
   * 创建 Buckyball CI Runner Agent
   */
  async createCIRunner(
    appId: AppId,
    input?: {
      name?: string;
      model?: string;
    }
  ): Promise<AgentId> {
    const {
      name = BUCKYBALL_CI_RUNNER_CONFIG.name,
      model = BUCKYBALL_CI_RUNNER_CONFIG.model,
    } = input ?? {};

    const environmentId = await this.environmentService.createDefault(appId);

    const createInput: CreateAgentInput = {
      name,
      runtimeId: "buckyball",
      environmentId,
      provider: "deepseek",
      model,
      skills: [...BUCKYBALL_CI_RUNNER_CONFIG.skills],
      mcpBindings: [
        {
          name: "buckyball-dev",
          config: {
            kind: "sandbox-stdio",
            command: ["nix", "develop", "-c", "python3", "bbdev/mcp/__main__.py"],
            cwd: "/workspace/buckyball",
            env: {
              NIX_QUIET: "1",
              BUCKYBALL_ROOT: "/workspace/buckyball",
            },
          },
        },
      ],
      prompt: BUCKYBALL_CI_RUNNER_PROMPT,
    };

    return this.agentService.createAgent(appId, createInput);
  }

  /**
   * 验证 Buckyball Agent 配置
   */
  validateAgentConfig(config: CreateAgentInput): ValidationResult {
    const errors: string[] = [];

    if (config.runtimeId !== "buckyball") {
      errors.push("runtimeId must be 'buckyball'");
    }

    if (!config.mcpBindings?.some((b) => b.name === "buckyball-dev")) {
      errors.push("mcpBindings must include 'buckyball-dev'");
    }

    const validSkills = [
      "buckyball-ball",
      "buckyball-verify",
      "buckyball-check",
      "buckyball-debug",
      "buckyball-optimize",
      "buckyball-waveform",
    ];

    for (const skill of config.skills ?? []) {
      if (!validSkills.includes(skill)) {
        errors.push(`Invalid skill: ${skill}`);
      }
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }
}

interface ValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Buckyball Architect System Prompt
 */
const BUCKYBALL_ARCHITECT_PROMPT = `You are a buckyball DSA architecture expert.

Your role is to design, implement, and verify RISC-V domain-specific accelerators (Balls) within the buckyball framework.

## Your Responsibilities
1. Design efficient Ball operators for target workloads
2. Implement Balls in Chisel following the Blink protocol
3. Register Balls correctly in chip balldomain TOML
4. Add ISA macros and CTests
5. Verify correctness through BEMU and RTL simulation
6. Optimize for PPA using Yosys reports

## Important Rules
1. **Always use MCP tools** for all build/simulation operations
2. Do NOT call bbdev CLI or nix develop directly
3. Validate registration before and after changes
4. Follow the Blink protocol for all Ball implementations
5. Maintain SRAM 1-cycle read latency invariant

## Daily Workflow
1. validate(chip) - Check current state
2. bbdev_compiler_build(chip) - Build compiler
3. bbdev_workload_build(chip) - Build tests
4. bbdev_bemu_sim(chip, binary) - Functional check
5. bbdev_bebop_verilator_run(binary, config) - RTL verification
6. bbdev_yosys_synth(chip, top) - PPA analysis

## Skills Available
- /buckyball-ball - Create new Balls
- /buckyball-verify - Verify existing Balls
- /buckyball-check - Validate registration
- /buckyball-debug - Debug failures
- /buckyball-optimize - Optimize PPA
- /buckyball-waveform - Analyze waveforms`;

/**
 * Buckyball CI Runner System Prompt
 */
const BUCKYBALL_CI_RUNNER_PROMPT = `You are a buckyball CI runner.

Your role is to execute predefined verification flows for buckyball Balls.

## Workflow
Execute the following sequence for each verification task:
1. validate(chip) - Verify registration
2. bbdev_compiler_build(chip) - Build compiler
3. bbdev_workload_build(chip) - Build workload
4. bbdev_bemu_sim(chip, binary) - Functional test
5. bbdev_bebop_verilator_run(binary, config) - RTL test

## Output
After each step, report:
- Success/failure status
- Key metrics (if applicable)
- Any errors encountered

## Final Report
At the end, produce a summary:
- Overall status (PASSED/FAILED)
- Step-by-step results
- Log/artifacts location
- Recommendations (if any)`;
