# Buckyball Agent Runtime on mosoo

Status: Design Draft

## 1. 背景与目标

[buckyball](https://github.com/DangoSys/buckyball) 是一个面向 DSA（Domain-Specific Architecture）的开源硬件架构框架，使用 Chisel 6.5.0 + Nix Flake 构建，提供从 Ball 设计、编译器、仿真（bebop/Verilator）到综合（Yosys/DC）和 FPGA（FireSim/P2E）的完整工具链。

[buckyball/bbdev](https://github.com/DangoSys/bbdev) 是 buckyball 的 **Agent-friendly developer toolchain backend**，已经以 Motia 工作流引擎 + MCP server 的形式存在：

- 内部通过 HTTP API 暴露 `compiler/build`、`verilator/run`、`bebop-verilator/run`、`yosys/synth`、`firesim/runworkload` 等硬件任务
- 外部通过 `bbdev/mcp` 以 **stdio MCP server** 形式暴露给 Claude / Codex / Cursor
- 自带 `call_agent` 多 Agent 协调、文件操作、`validate` 等工具

本设计目标：**把 mosoo 的 managed Agent Runtime、Sandbox 生命周期、Session/Thread 持久化、File Service 和可观测能力嫁接到 buckyball/bbdev 上**，让 buckyball 的硬件开发流程可以通过 mosoo 的 console 或 Public Thread API 被远程触发、跟踪和归档。

核心原则：

- **不替换 bbdev**：bbdev 继续负责硬件工具链调度、内部 agent 协调和 Motia 工作流。
- **不替换 buckyball 工具链**：Nix、Mill、Chisel、Verilator、bebop 等继续运行在 buckyball 环境内。
- **mosoo 负责外层 runtime**：Agent 生命周期、Sandbox 分配、LLM 选择、Skill 注入、产物归档、可观测。

## 2. 关键前提：bbdev 已经具备的能力

### 2.1 bbdev 运行模式

bbdev CLI 支持两种模式：

| 模式 | 命令示例 | 特点 |
|---|---|---|
| **脚本模式** | `bbdev verilator --run '--binary ... --config ...'` | 自动启动 iii 引擎 + Motia worker，运行一个任务后自动关闭 |
| **Server 模式** | `bbdev start --server --port 5100` | 常驻，后续通过 HTTP API 提交任务；MCP server 使用此模式 |

Server 模式启动两个进程：

1. `iii -c config.yaml`：Motia/iii 引擎，监听 HTTP（默认 5100–5500）和 worker WebSocket（默认 49200–49500）
2. `.venv/bin/motia dev --dir steps`：worker 进程，注册路由

MCP server（`bbdev/mcp/server.py`）在首次收到 tool call 时自动 `bbdev start --server`，退出时 `atexit.register(_stop)` 关闭。

### 2.2 bbdev 工作流 API

```text
/compiler/build
/verilator/{clean,verilog,build,sim,run}
/workload/{clean,build,tohex}
/bebop-bemu/{sim,batch}
/bebop-verilator/{clean,verilog,build,sim,run,batch}
/bebop-p2e/{clean,verilog,buildbitstream,runworkload,batch}
/yosys/{run,verilog,synth}
/uvm/{build,run}
/dc/verilog
/firesim/{enumeratefpgas,buildbitstream,infrasetup,runworkload}
/kernel/build
```

所有任务返回 `trace_id`，结果写入 `bbdev/api/data/state_store.db/{trace_id}.bin`。

### 2.3 bbdev MCP 工具

`bbdev/mcp/tools/` 下已经为每个工作流 API 封装了 FastMCP tool，例如：

- `bbdev_compiler_build(chip, stable)`
- `bbdev_bebop_verilator_run(binary, config, batch, ...)`
- `bbdev_validate(chip, balldomain?)`
- `bbdev_yosys_synth(top, output_dir, log_dir)`

这些工具是 mosoo Agent 直接可调用的接口。

### 2.4 buckyball 典型开发流

根据 buckyball 文档，一个 Ball 从 0 到验证的推荐路径：

```text
spec → workload → bebop(bemu) → RTL → Verilator → PPA评估
```

对应 bbdev 命令链：

```text
bbdev_compiler_build(chip)
  → bbdev_workload_build(chip)
  → bbdev_bemu_sim(chip, binary)
  → bbdev_verilator_run / bbdev_bebop_verilator_run
  → bbdev_yosys_synth (PPA)
```

## 3. 架构设计

### 3.1 高层拓扑

```text
┌─────────────────────────────────────────────────────────────────┐
│  mosoo Console / Public Thread API                               │
│  "帮我为 toy chip 添加一个矩阵乘 Ball，生成 RTL 并跑通 bebop"    │
└─────────────────────┬───────────────────────────────────────────┘
                      │ createAgentSession / sendAgentSessionEvents
┌─────────────────────▼───────────────────────────────────────────┐
│  mosoo API Layer                                                │
│  Agent Plane → Runtime Scheduler → EnvironmentResolver          │
│  runtimeId = "buckyball"                                        │
└─────────────────────┬───────────────────────────────────────────┘
                      │ provision Sandbox, restore Environment
┌─────────────────────▼───────────────────────────────────────────┐
│  Cloudflare Sandbox / Local Container                           │
│  /workspace/buckyball                                           │
│  ├── nix develop 环境（缓存）                                    │
│  ├── bbdev start --server --port 5100                           │
│  └── bbdev/mcp/server.py (stdio MCP)                            │
│       └── 自动调用 bbdev 工作流 API                              │
└─────────────────────┬───────────────────────────────────────────┘
                      │ Chisel/Mill/Verilator/bebop 实际执行
┌─────────────────────▼───────────────────────────────────────────┐
│  buckyball 工具链                                                │
│  arch/ → examples/ → generated-src/ → log/ → waveform/          │
└─────────────────────────────────────────────────────────────────┘
```

### 3.2 mosoo 侧新增组件

| 组件 | 位置 | 职责 |
|---|---|---|
| **Buckyball Runtime** | `pkgs/runtime-catalog/src/runtimes/buckyball.ts` | 注册新的 runtimeId，声明所需 MCP binding、Environment、能力 |
| **Sandbox-local MCP** | `apps/api/src/modules/mcp/application/` | 扩展 MCP server kind，支持在 Sandbox 内启动 stdio MCP server |
| **Buckyball Driver Backend** | `apps/driver/src/backends/buckyball/` | 启动 buckyball-dev MCP，把 tool call 转发给本地 MCP，收集产物事件 |
| **Buckyball Skill Pack** | `pkgs/skill-package/skills/buckyball/` | 把 `.claude/skills` 转成 mosoo Skill |
| **Buckyball Environment** | `apps/api/src/modules/environments/templates/buckyball-nix.ts` | 预置 Nix + buckyball + bbdev 的运行时模板 |
| **Artifact Scanner** | `apps/driver/src/backends/buckyball/artifact-scanner.ts` | 扫描生成的 Verilog、日志、波形、报告并上报 File Service |

### 3.3 复用 mosoo 现有能力

| mosoo 能力 | 在 buckyball runtime 中的作用 |
|---|---|
| Agent / Session / Thread | 持久化硬件任务会话，支持跨 Run 继续 |
| Pet / Cattle | Pet 用于长期架构助手；Cattle 用于单次 RTL/仿真任务 |
| Environment | 预装 Nix + buckyball 工具链，保证可复现 |
| Skill | 注入 buckyball 领域知识和最佳实践 |
| MCP | 连接 bbdev/mcp，让 LLM 调用硬件工具 |
| File Service / R2 | 归档 RTL、日志、波形、PPA 报告 |
| Public Thread API | 让外部 CI/CD 触发 buckyball 任务 |
| Cost / Observability | 追踪硬件任务耗时和资源使用 |

## 4. 核心设计决策

### 4.1 为什么让 bbdev 运行在 Sandbox 内，而不是把 bbdev API 远程化？

方案 A（本设计）：bbdev 在 mosoo Sandbox 内以 server 模式运行，mosoo Agent 通过 stdio MCP 调用。

- 优点：复用 bbdev 全部现有能力；自动继承 Sandbox 隔离；无需把 bbdev 改造成多租户服务。
- 缺点：每个 Session 启动时都要准备 Nix + buckyball 环境，需要预构建 Environment artifact 加速。

方案 B：把 bbdev 部署为独立远程服务，mosoo 通过 HTTP 调用。

- 优点：启动快。
- 缺点：需要给 bbdev 增加鉴权、多租户、队列、状态隔离，本质上是重写 bbdev 的外层；且硬件工具链很重，不适合共享长期服务。

**选择方案 A**：最小侵入、最符合 buckyball 原架构、最能利用 mosoo 的 Sandbox 优势。

### 4.2 为什么扩展 MCP 支持 sandbox-local stdio，而不是把 bbdev MCP 改成 HTTP？

bbdev/mcp 已经是 stdio MCP server。mosoo 当前只支持 remote HTTPS MCP server。扩展 mosoo 支持两种 MCP server kind：

- `remote`：现有远程 HTTPS MCP server
- `sandbox-stdio`：在 Sandbox 内启动的本地 stdio MCP server，由 Driver 管理生命周期

这样 bbdev/mcp 可以直接复用，无需修改 buckyball 代码。

### 4.3 Agent 大脑用什么？

保留 mosoo 的 LLM runtime 选择（Claude Agent SDK / OpenAI Runtime / OpenCode）。buckyball runtime 不绑定特定模型，但推荐：

- **Claude Sonnet / Opus**：适合长上下文架构推理
- **OpenCode with DeepSeek / Kimi**：适合代码生成和低成本批量任务

Skill 和 MCP tool schema 会自动注入 prompt。

## 5. 详细组件设计

### 5.1 Runtime Catalog 注册

```ts
// pkgs/runtime-catalog/src/runtimes/buckyball.ts
export const buckyballRuntime = {
  runtimeId: "buckyball",
  label: "Buckyball DSA Agent",
  description:
    "Run buckyball hardware design, simulation, synthesis and verification workflows via bbdev",
  supportedProviders: ["claude-agent-sdk", "openai-runtime", "acp-fallback"],
  defaultProvider: "claude-agent-sdk",
  defaultModel: "claude-sonnet-4",
  requiredBindings: [
    { kind: "mcp", mcpServerKind: "sandbox-stdio", name: "buckyball-dev" },
  ],
  requiredEnvironment: "buckyball-nix",
  driverBackend: "buckyball",
} as const;
```

### 5.2 MCP Server Kind 扩展

```ts
// pkgs/contracts/src/mcp/mcp.contract.ts
export type McpServerKind = "remote" | "sandbox-stdio";

export interface McpServerSandboxStdioConfig {
  kind: "sandbox-stdio";
  command: string[];      // e.g. ["nix", "develop", "-c", "python3", "bbdev/mcp/__main__.py"]
  cwd: string;            // e.g. "/workspace/buckyball"
  env: Record<string, string>;
  readinessProbe?: {
    type: "log" | "file";
    pattern: string;
    timeoutSeconds: number;
  };
}
```

Driver 启动时：

1. 启动 Sandbox
2. 恢复 Environment
3. 启动 MCP server 子进程
4. 通过 stdio 转发 JSON-RPC 到本地 MCP
5. 收到 `mcp.execute` 命令时调用对应 tool
6. Session 结束时 terminate 子进程

### 5.3 Buckyball Driver Backend

```ts
// apps/driver/src/backends/buckyball/index.ts
export class BuckyballDriverBackend implements DriverBackend {
  async initialize(ctx: DriverContext): Promise<void> {
    // 1. 确保 /workspace/buckyball 存在
    // 2. 启动 bbdev/mcp stdio server
    this.mcpClient = await startSandboxStdioMcp({
      command: ["nix", "develop", "-c", "python3", "bbdev/mcp/__main__.py"],
      cwd: ctx.environment.paths.workspace,
      env: {
        NIX_QUIET: "1",
        BUCKYBALL_ROOT: ctx.environment.paths.workspace,
      },
    });

    // 3. 上报能力
    ctx.emitCapabilities([
      { id: "text_stream", status: "supported", version: "1" },
      { id: "tool_stream", status: "supported", version: "1" },
      { id: "mcp_execute", status: "supported", version: "1" },
      { id: "file_change", status: "supported", version: "1" },
    ]);
  }

  async handleInputStart(cmd: InputStartCommand): Promise<void> {
    // 把 user message + tool schema 发给 LLM
    // LLM 决定调用 bbdev_* MCP tool
    // 通过 mcpClient.callTool() 执行
    // 流式返回 LLM 输出和 tool result
  }

  async handleMcpExecute(cmd: McpExecuteCommand): Promise<McpExecuteCommandResult> {
    const result = await this.mcpClient.callTool(cmd.toolName, JSON.parse(cmd.argumentsJson));
    return {
      requestId: cmd.requestId,
      serverId: cmd.serverId,
      toolName: cmd.toolName,
      outputText: JSON.stringify(result),
    };
  }

  async beforeShutdown(): Promise<void> {
    // 扫描产物并上传
    await this.artifactScanner.scanAndUpload();
    await this.mcpClient.close();
  }
}
```

### 5.4 Buckyball Environment：`buckyball-nix`

```yaml
name: "Buckyball Nix"
description: "Nix flake + buckyball toolchain + bbdev for DSA hardware development"
networkPolicy: limited
allowedHosts:
  - github.com
  - cache.nixos.org
  - raw.githubusercontent.com
  - files.pythonhosted.org
  - pypi.org
  - registry.npmjs.org
packages: []
envVars:
  - key: BB_ROOT
    value: /workspace/buckyball
  - key: BUCKYBALL_ROOT
    value: /workspace/buckyball
  - key: NIX_QUIET
    value: "1"
  - key: PYTHONUNBUFFERED
    value: "1"
setupScript: |
  set -euo pipefail
  export PATH="$HOME/.nix-profile/bin:$PATH"

  # 1. 确保 Nix 可用（容器基础镜像可预装）
  if ! command -v nix >/dev/null 2>&1; then
    curl -fsSL https://install.determinate.systems/nix | sh -s -- install --no-confirm
    . /nix/var/nix/profiles/default/etc/profile.d/nix-daemon.sh
  fi

  # 2. 准备 buckyball 仓库
  REPO=/workspace/buckyball
  if [ ! -d "$REPO/.git" ]; then
    git clone --recurse-submodules https://github.com/DangoSys/buckyball.git "$REPO"
  fi
  cd "$REPO"

  # 3. 初始化 Nix 环境并预构建
  nix build
  nix develop -c true

  # 4. 安装 bbdev Python 依赖
  cd "$REPO/bbdev/api"
  if [ ! -d ".venv" ]; then
    uv venv .venv --python python3 --seed
  fi
  uv pip install --python .venv/bin/python -r pyproject.toml

  # 5. 预编译 bebop
  cd "$REPO/bebop"
  nix develop -c cargo build --features bemu,verilator,p2e

  # 6. 预编译 Chisel/Mill 依赖
  cd "$REPO/arch"
  nix develop -c mill __.compile
```

> **性能关键**：以上 setup 应在 Environment prepare 阶段一次性构建成 Sandbox Backup，而不是每次 Session 冷启动都执行。

### 5.5 Skill 包设计

把 buckyball 的 `.claude/skills/` 映射为 mosoo Skill：

| Skill ID | 来源 | 注入内容 |
|---|---|---|
| `buckyball-ball` | `.claude/skills/ball/SKILL.md` | Ball 设计规范、Blink 协议、HasBlink trait |
| `buckyball-verify` | `.claude/skills/verify/SKILL.md` | 验证策略、回归测试、ctest/bebop/verilator 三层验证 |
| `buckyball-optimize` | `.claude/skills/optimize/SKILL.md` | PPA 分析、Yosys 面积/时序报告解读 |
| `buckyball-debug` | `.claude/skills/debug/SKILL.md` | ITRACE/MTRACE/PMCTRACE 日志分析 |
| `buckyball-check` | `.claude/skills/check/SKILL.md` | balldomain TOML 不变量、validate tool |
| `buckyball-waveform` | `.claude/skills/waveform/SKILL.md` | VCD/FST 波形生成与分析 |

每个 Skill 的 `SKILL.md` 会被提取为 mosoo Skill 的 instruction，并可在 Agent 配置时多选组合。

## 6. 数据流示例

### 6.1 用户任务："为 toy chip 生成 RTL 并跑 bebop verilator"

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant C as mosoo Console
    participant API as mosoo API
    participant RT as Runtime Scheduler
    participant SB as Cloudflare Sandbox
    participant D as buckyball-driver
    participant MCP as bbdev/mcp (stdio)
    participant BB as bbdev HTTP server
    participant TC as buckyball toolchain

    U->>C: "为 toy chip 生成 RTL 并跑 bebop verilator"
    C->>API: createAgentSession(agentId)
    API->>RT: 冻结 EnvironmentRevision
    RT->>SB: provision Sandbox, restore buckyball-nix backup
    SB-->>D: 启动 Driver
    D->>MCP: 启动 bbdev/mcp stdio server
    MCP->>BB: 首次 tool call 时启动 bbdev HTTP server
    D->>API: 上报 ready + capabilities
    API->>C: Session ready

    C->>API: sendAgentSessionEvents([user.message])
    API->>D: input.start
    D->>D: 组合 system prompt + buckyball Skills + MCP tool schema
    D->>D: 调用 LLM
    D-->>C: 流式返回思考过程

    D->>MCP: callTool("bbdev_compiler_build", {chip: "toy"})
    MCP->>BB: POST /compiler/build
    BB->>TC: 执行 Mill/Chisel 编译
    TC-->>BB: trace_id + 状态更新
    MCP-->>D: {success: true, trace_id, ...}
    D-->>C: 显示 compiler build 完成

    D->>MCP: callTool("bbdev_workload_build", {chip: "toy"})
    MCP->>BB: POST /workload/build
    BB->>TC: 编译 workload ELF
    MCP-->>D: workload 完成

    D->>MCP: callTool("bbdev_bebop_verilator_run", {...})
    MCP->>BB: POST /bebop/verilator/run
    BB->>TC: 生成 Verilog + Verilator build + sim
    TC-->>BB: 仿真完成
    MCP-->>D: 返回结果

    D->>D: artifactScanner 扫描 arch/log/, generated-src/
    D->>API: file.change.updated 事件
    API->>API: File Service 上传 R2
    C-->>U: 显示结果 + 下载链接（日志、波形、Verilog）
```

### 6.2 产物扫描规则

Driver 在 tool call 结束后或 Session 结束前扫描以下路径：

```ts
const ARTIFACT_PATTERNS = [
  { kind: "verilog", globs: ["arch/generated-src/**/*.v", "arch/generated-src/**/*.sv"] },
  { kind: "log", globs: ["arch/log/**/stdout.log", "arch/log/**/disasm.log", "arch/log/**/bdb.log"] },
  { kind: "waveform", globs: ["arch/log/**/*.vcd", "arch/log/**/*.fst"] },
  { kind: "report", globs: ["bbdev/api/steps/yosys/log/area_report.txt", "bbdev/api/steps/yosys/log/timing_report.txt", "bbdev/api/steps/yosys/log/hierarchy_report.txt"] },
  { kind: "netlist", globs: ["bbdev/api/steps/yosys/log/*.v"] },
];
```

扫描后：

1. 计算文件 SHA256
2. 通过 `file.change.updated` 事件上报
3. API File Service 上传到 R2，创建 `file_record(scope_kind=session, session_kind=artifact)`
4. console 显示下载链接

## 7. 安全策略

| 层面 | 策略 |
|---|---|
| **网络** | `limited` network policy，deny-by-default，仅放行 GitHub、Nix cache、PyPI、npm registry、模型 provider proxy |
| **文件** | Driver 限制 path traversal，只能读写 `/workspace/buckyball` 和当前 Session attachment |
| **Nix** | 在 Sandbox 内关闭 Nix sandbox（`sandbox = false`），因为外层 Container 已提供隔离 |
| **凭证** | 模型 provider key 由 mosoo Vault 代理，不进入 Environment 变量；bbdev 的 `call_agent` 内部模型调用也走同一代理 |
| **资源** | 单次任务设置超时（如 24h），Verilator/FPGA 长任务通过 Cattle + 产物归档防止资源泄漏 |
| **Pet 边界** | Pet Agent 的 `/workspace/buckyball` 跨 Session 保留，但 `bbdev/api/data/state_store.db` 中的旧 trace 文件应在每次 Run 前清理，避免状态混淆 |

## 8. 部署形态

### 8.1 形态 A：mosoo Cloud 托管（推荐用于 PoC）

- Sandbox：Cloudflare Sandbox / Containers
- Storage：Cloudflare R2
- DB：Cloudflare D1
- 优势：零运维，按量付费，快速验证
- 限制：Cloudflare Sandbox 可能没有本地 Nix 环境稳定；长任务受 Sandbox 超时约束

### 8.2 形态 B：本地/私有化部署（推荐用于生产）

- 在本地 Kubernetes / Docker Compose 中部署 mosoo API + web
- Sandbox 替换为本地容器（带 Nix、buckyball 预构建镜像）
- 文件存储替换为 S3/MinIO
- 优势：可使用本地 FPGA、商业 EDA 工具（DC/ICC）、内部代码库
- 适合：已有算力集群和 EDA 授权的芯片团队

### 8.3 形态 C：混合云

- 控制平面：mosoo Cloud
- 重型任务：通过 MCP tool 路由到本地或云端裸机/FPGA 实例
- 实现方式：在 bbdev 中新增一个 `remote-worker` tool，接受远端计算节点地址
- 适合：需要弹性 + 专用硬件的组合场景

## 9. 实施路线图

### Phase 1：MCP 桥接原型（1–2 周）

目标：让 mosoo Agent 能在 Sandbox 内成功调用一个 bbdev tool。

- [ ] 在 mosoo 中新增 `sandbox-stdio` MCP server kind
- [ ] 实现 buckyball-driver 原型，能启动 `bbdev/mcp/server.py`
- [ ] 在 Runtime Catalog 注册 `buckyball` runtime（仅内部可用）
- [ ] 手动测试：`bbdev_validate(chip="toy")` 成功返回

### Phase 2：Environment + Skill（1–2 周）

目标：让 buckyball 开发环境可复现，Agent 掌握领域知识。

- [ ] 构建 `buckyball-nix` Environment，预构建成 Sandbox Backup
- [ ] 转换 `.claude/skills` 为 mosoo Skill 包
- [ ] 测试 daily path：`compiler_build` → `workload_build` → `bemu_sim` → `bebop_verilator_run`

### Phase 3：产物管理（1 周）

目标：硬件产物自动归档。

- [ ] 实现 artifact-scanner
- [ ] 扫描并上传 Verilog、日志、波形、报告
- [ ] console 增加 buckyball artifact 下载 UI

### Phase 4：Public API + CI 集成（1–2 周）

目标：让外部系统能触发 buckyball 任务。

- [ ] 通过 Public Thread API 创建 buckyball 任务
- [ ] GitHub webhook → mosoo Agent 触发 PR 验证
- [ ] 支持批量回归：一次 Thread 触发多个 chip/ball 的验证矩阵

### Phase 5：生产化（2–4 周）

- [ ] 本地私有化部署文档
- [ ] 混合云远端 worker 支持
- [ ] 成本估算与配额控制
- [ ] 安全审计与网络策略细化

## 10. 附录：映射表

### 10.1 bbdev workflow API → MCP tool 映射

| Workflow API | MCP Tool | 典型用途 |
|---|---|---|
| `POST /compiler/build` | `bbdev_compiler_build` | 编译 chip 编译器 |
| `POST /workload/build` | `bbdev_workload_build` | 编译 C/RISC-V workload |
| `POST /bebop/bemu/sim` | `bbdev_bemu_sim` | 软件模拟器功能验证 |
| `POST /bebop/verilator/run` | `bbdev_bebop_verilator_run` | 快速 RTL 仿真 |
| `POST /verilator/run` | `bbdev_verilator_run` | 标准 Verilator 仿真 |
| `POST /yosys/synth` | `bbdev_yosys_synth` | 综合与 PPA 评估 |
| `POST /uvm/run` | `bbdev_uvm_run` | Ball UVM 验证 |
| `POST /firesim/runworkload` | `bbdev_firesim_runworkload` | FPGA 仿真 |

### 10.2 mosoo 概念 → buckyball 概念映射

| mosoo | buckyball |
|---|---|
| Agent | 一个 buckyball 硬件开发助手 |
| Session/Thread | 一次硬件任务或设计对话 |
| Run | 一次 tool call 或一次 bbdev workflow 执行 |
| Environment | Nix + buckyball 工具链 |
| Skill | `.claude/skills` 中的领域知识 |
| MCP server | `bbdev/mcp/server.py` |
| Sandbox | 隔离的 buckyball 工作空间 |
| Artifact | Verilog、日志、波形、报告 |

### 10.3 推荐默认 Agent 配置

```yaml
name: "Buckyball Architect"
kind: pet
runtimeId: buckyball
provider: claude-agent-sdk
model: claude-sonnet-4
environmentId: buckyball-nix
skills:
  - buckyball-ball
  - buckyball-verify
  - buckyball-check
mcpBindings:
  - serverId: buckyball-dev
prompt: |
  你是一个 buckyball DSA 架构师。你的任务是在 buckyball 框架内设计、
  实现和验证 RISC-V 领域的专用加速器 Ball。
  你必须通过 bbdev MCP 工具调用硬件工具链，不要直接执行 shell 命令。
```

```yaml
name: "Buckyball CI Runner"
kind: cattle
runtimeId: buckyball
provider: openai-runtime
model: gpt-4.1
environmentId: buckyball-nix
skills:
  - buckyball-verify
mcpBindings:
  - serverId: buckyball-dev
prompt: |
  你是一个 buckyball CI runner。每次收到任务时，按顺序执行：
  validate → compiler_build → workload_build → bebop_verilator_run。
  任务结束后上传所有日志和波形作为 artifact。
```

---

## 11. 风险与缓解

| 风险 | 影响 | 缓解措施 |
|---|---|---|
| Nix 构建时间长 | Session 冷启动慢 | 预构建 Environment Backup；使用本地 Docker 镜像 |
| bbdev server 模式端口冲突 | 多 Session 同时运行失败 | 每个 Sandbox 独立网络命名空间；bbdev 自动选端口 |
| 硬件任务超时（Verilator/FireSim） | 长任务被中断 | Cattle Session 设置足够超时；Pet 用于可恢复任务 |
| 产物文件大（波形 VCD） | R2 存储成本高 | 只保留最近一次 Run 的完整波形；旧波形自动过期 |
| LLM 不熟悉硬件工具链 | 工具调用错误 | Skill 注入详细示例；validate tool 先做不变量检查 |
| Cloudflare Sandbox 不支持 Nix | Environment 无法启动 | 提供本地容器部署形态作为 fallback |

---

## 12. 结论

本设计提出了一种 **最小侵入、最大复用** 的方案：

- **buckyball/bbdev 继续作为硬件工具链和 MCP server 存在**，不改其核心逻辑。
- **mosoo 扩展 sandbox-local stdio MCP 支持**，把 bbdev 接入其 Agent Runtime。
- **通过 Environment + Skill + Driver backend + Artifact scanner 四层封装**，让 buckyball 的硬件开发流程获得 mosoo 的远程调用、会话持久化、产物归档和可观测能力。

实施路径清晰，从 MCP 桥接原型到生产化共分为 5 个阶段，预计 6–10 周可完成 MVP 到可用版本。
