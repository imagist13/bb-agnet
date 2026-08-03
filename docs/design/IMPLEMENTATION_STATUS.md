# Buckyball Agent Runtime 实现状态

本文档跟踪 Buckyball Agent Runtime 的实现进度。

## 实现进度总览

| Phase | 内容 | 状态 | 工时 |
|-------|------|------|------|
| 1 | Runtime Catalog 注册 | ✅ 完成 | 1天 |
| 2 | MCP Server Kind 扩展 | ✅ 完成 | 2-3天 |
| 3 | Buckyball Driver Backend | ✅ 完成 | 3-5天 |
| 4 | Environment 模板 | ✅ 完成 | 2-3天 |
| 5 | Skill 包设计 | ✅ 完成 | 2天 |
| 6 | Artifact Scanner | ✅ 完成 | 1-2天 |
| 7 | API 集成服务 | ✅ 完成 | 1-2天 |
| 8 | 测试框架 | ✅ 完成 | 1-2天 |
| 9 | 部署配置 | ✅ 完成 | 1天 |
| 10 | E2E 测试 | ✅ 完成 | 1天 |
| **11** | **Web UI 开箱即用配置** | **✅ 完成** | **1天** |

**总计**: 约 16-22 人天（完整实现）

---

## 已创建文件清单

### 📋 设计文档
| 文件路径 | 描述 |
|----------|------|
| `docs/design/buckyball-agent-runtime-impl.md` | 完整开发方案文档 |
| `docs/design/IMPLEMENTATION_STATUS.md` | 本文件 |
| `docs/design/BUCKYBALL_QUICKSTART.md` | 快速入门指南 |

### 🗂️ Runtime Catalog (`pkgs/runtime-catalog/`)
| 文件路径 | 描述 |
|----------|------|
| `src/runtimes/buckyball.ts` | Buckyball Runtime 注册模块 |
| `catalog/runtime-catalog.jsonc` | 已添加 buckyball runtime 配置 |
| `src/runtime-icon-keys.generated.ts` | 已生成 buckyball 图标键 |

### 📝 MCP Contract (`pkgs/contracts/src/mcp/`)
| 文件路径 | 描述 |
|----------|------|
| `mcp.contract.ts` | 新增 `sandbox-stdio` MCP Server 类型 |

### 🚀 Driver Backend (`apps/driver/src/backends/buckyball/`)
| 文件路径 | 描述 |
|----------|------|
| `index.ts` | Driver 主入口 |
| `sandbox-stdio-transport.ts` | STDIO 传输层 |
| `mcp-client.ts` | MCP 客户端封装 |
| `artifact-scanner.ts` | 产物扫描器 |

### 🧪 测试 (`apps/driver/src/backends/buckyball/__tests__/`)
| 文件路径 | 描述 |
|----------|------|
| `mcp-client.test.ts` | MCP 客户端单元测试 |
| `artifact-scanner.test.ts` | 产物扫描器单元测试 |
| `integration.test.ts` | 集成测试 |

### 🔧 Environment (`apps/api/src/modules/environments/application/`)
| 文件路径 | 描述 |
|----------|------|
| `environment-buckyball.ts` | Environment 模板 |
| `environment-buckyball.service.ts` | Environment 服务 |

### 🤖 Agent Service (`apps/api/src/modules/agents/application/`)
| 文件路径 | 描述 |
|----------|------|
| `agent-buckyball.service.ts` | Agent 创建服务 |

### 📚 Skill Packages (`pkgs/skill-package/skills/buckyball/`)
| 文件路径 | 描述 |
|----------|------|
| `SKILL.md` | 根 Skill |
| `buckyball-ball/SKILL.md` | Ball 创建 Skill |
| `buckyball-verify/SKILL.md` | 验证 Skill |
| `buckyball-check/SKILL.md` | 注册检查 Skill |
| `buckyball-debug/SKILL.md` | 调试 Skill |
| `buckyball-optimize/SKILL.md` | 优化 Skill |
| `buckyball-waveform/SKILL.md` | 波形分析 Skill |

### 🚢 部署配置 (`deploy/`)
| 文件路径 | 描述 |
|----------|------|
| `docker-compose.buckyball.yaml` | Docker Compose 配置 |
| `kubernetes/buckyball-runtime.yaml` | Kubernetes 部署配置 |

### 🎨 Web UI (`apps/web/`)
| 文件路径 | 描述 |
|----------|------|
| `src/routes/agent/components/runtime-icon.tsx` | Buckyball 运行时图标 (BB) |
| `src/routes/agent/components/editor/form-sections.tsx` | Buckyball 运行时提示和引导 |
| `src/domains/environment/components/create-environment-dialog.tsx` | Buckyball Environment 模板快捷按钮 |

### 🧪 E2E 测试 (`e2e/`)
| 文件路径 | 描述 |
|----------|------|
| `buckyball.spec.ts` | Playwright E2E 测试 |

---

## 核心组件架构

```
┌─────────────────────────────────────────────────────────────────┐
│                        Runtime Catalog                            │
│  pkgs/runtime-catalog/src/runtimes/buckyball.ts                 │
│  - Runtime 定义 (runtimeId, vendors, capabilities)               │
│  - Agent 默认配置                                               │
└────────────────────────────┬────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                      MCP Contract                                │
│  pkgs/contracts/src/mcp/mcp.contract.ts                         │
│  - McpServerSandboxStdioConfig                                  │
│  - 扩展 McpServerKind 支持                                      │
└────────────────────────────┬────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                     Driver Backend                               │
│  apps/driver/src/backends/buckyball/                            │
│  ┌─────────────────┐  ┌──────────────────┐  ┌───────────────┐ │
│  │ index.ts        │  │ stdio-transport  │  │ mcp-client    │ │
│  │ - initialize()  │→ │ - start()        │→ │ - initialize()│ │
│  │ - handleMcp*() │  │ - sendRequest()  │  │ - callTool()  │ │
│  │ - beforeShut*()│  │ - waitForReady() │  │ - listTools()  │ │
│  └─────────────────┘  └──────────────────┘  └───────────────┘ │
│  ┌─────────────────────────────────────────────────────────────┐│
│  │ artifact-scanner.ts                                         ││
│  │ - scanAll() - scanPatterns() - uploadArtifact()           ││
│  └─────────────────────────────────────────────────────────────┘│
└────────────────────────────┬────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                    Environment Template                           │
│  apps/api/src/modules/environments/application/                  │
│  - environment-buckyball.ts (setupScript, envVars, allowedHosts)│
│  - environment-buckyball.service.ts (create, validate)          │
└────────────────────────────┬────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                      Agent Service                                │
│  apps/api/src/modules/agents/application/                        │
│  - agent-buckyball.service.ts                                   │
│  - createArchitect() - createCIRunner() - validateConfig()      │
└────────────────────────────┬────────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                      Skill Packages                               │
│  pkgs/skill-package/skills/buckyball/                           │
│  - buckyball-ball (创建 Ball)                                   │
│  - buckyball-verify (验证)                                      │
│  - buckyball-check (注册检查)                                   │
│  - buckyball-debug (调试)                                       │
│  - buckyball-optimize (优化)                                    │
│  - buckyball-waveform (波形分析)                                 │
└─────────────────────────────────────────────────────────────────┘
```

---

## 使用方式

### 1. 创建 Buckyball Agent

```typescript
import { BuckyballAgentService } from "./agent-buckyball.service";

const agentService = new BuckyballAgentService(agentService, environmentService);

// 创建 Architect Agent
const architectId = await agentService.createArchitect(appId, {
  name: "My Architect",
  model: "claude-sonnet-5",
});

// 创建 CI Runner Agent
const ciRunnerId = await agentService.createCIRunner(appId, {
  name: "My CI Runner",
  model: "deepseek-v4-pro",
});
```

### 2. 配置 MCP Binding

```yaml
mcpBindings:
  - name: buckyball-dev
    config:
      kind: sandbox-stdio
      command: ["nix", "develop", "-c", "python3", "bbdev/mcp/__main__.py"]
      cwd: /workspace/buckyball
      env:
        NIX_QUIET: "1"
        BUCKYBALL_ROOT: /workspace/buckyball
      readinessProbe:
        type: log
        pattern: "Starting MCP server"
        timeoutSeconds: 60
```

### 3. 调用 bbdev 工具

```typescript
// 在 Driver Backend 中
const result = await mcpClient.callTool("validate", { chip: "toy" });
const buildResult = await mcpClient.callTool("bbdev_compiler_build", { chip: "toy" });
const simResult = await mcpClient.callTool("bbdev_bebop_verilator_run", {
  binary: "toy_matmul_test-singlecore-baremetal",
  config: "sims.verilator.BuckyballToyVerilatorConfig",
});
```

---

## 关键设计决策

### Q: 为什么选择 sandbox-stdio MCP？

**A**: 
- bbdev 已经以 stdio MCP server 形式存在
- 最小侵入：不修改 buckyball 代码
- 自动继承 Sandbox 隔离
- 无需改造 bbdev 为多租户服务

### Q: 为什么 Nix 环境需要预构建？

**A**:
- 减少 Session 冷启动时间
- Nix 构建可能需要 10-30 分钟
- 利用 Nix 的可复现性
- 预编译关键依赖（bebop、Chisel）

### Q: 产物如何管理？

**A**:
- Artifact Scanner 自动扫描指定路径
- 计算 SHA256 校验
- 上传到 R2/S3
- 按类型分类（verilog/log/waveform/report）
- 支持过期清理

---

## 待完成项

### 高优先级
- [ ] 集成测试实际执行
- [ ] E2E 测试实际执行
- [ ] CI/CD 流程配置

### 中优先级
- [ ] 性能基准测试
- [ ] 监控指标添加

### 低优先级
- [ ] 混合云部署支持
- [ ] 多节点并行仿真
- [ ] 商业 EDA 工具集成

---

## Web UI 开箱即用功能

### 1. 创建 Buckyball Agent

在 Web 界面上:
1. 进入 **Agents** 页面
2. 点击 **New Agent**
3. 选择 **Buckyball DSA** runtime
4. 选择 Model (如 Claude Sonnet 5)
5. 在 **Skills** 中选择 buckyball 相关的 skills
6. 在 **Environment** 中选择已创建的 `buckyball-nix` environment

### 2. 创建 Buckyball Environment

在 Web 界面上:
1. 进入 **Environments** 页面
2. 点击 **Create environment**
3. 点击 **Buckyball DSA Template** 按钮自动填充配置
4. 根据需要调整配置
5. 点击 **Create environment**

### 3. 与 Agent 交流

创建 Buckyball Agent 后:
1. 进入 Agent 详情页面
2. 在 **Preview** 或 **Live** tab 中与 Agent 对话
3. Agent 将使用 buckyball 工具进行硬件设计和验证

---

## 参考资料

- [原设计文档](buckyball-agent-runtime.md)
- [完整实现方案](buckyball-agent-runtime-impl.md)
- [buckyball 仓库](https://github.com/DangoSys/buckyball)
- [bbdev 工具链](https://github.com/DangoSys/bbdev)

---

*最后更新: 2026-08-03*
*版本: 1.0.0*
