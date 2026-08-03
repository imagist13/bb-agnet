---
name: buckyball-verify
description: Verify functional correctness of a Buckyball Ball
version: 1.0.0
category: hardware-verification
tags:
  - buckyball
  - verification
  - testing
  - riscv
requiredTools:
  - buckyball-dev
---

# Buckyball Ball Verification Skill

Verify functional correctness of a Buckyball Ball using the recommended verification flow.

## Prerequisites

- buckyball workspace at `/workspace/buckyball`
- MCP server `buckyball-dev` loaded
- Ball implementation and registration complete

## Phase 1: Completeness Check

### 1.1 Validate Registration

```
validate(chip="<chip>", balldomain=null)
```

### 1.2 Verify Artifacts Exist

| Artifact | Expected Location |
|----------|------------------|
| Ball Implementation | `examples/balls/<name>/arch/src/main/scala/` |
| Registration | `examples/chips/<chip>/configs/tiles/cores/balldomains/*.toml` |
| ISA Macro | `bb-tests/workloads/lib/bbhw/isa/<funct7>_<name>.c` |
| CTest | `bb-tests/workloads/src/CTest/<chip>/<name>_test.c` |

## Phase 2: Build and Simulate

### 2.1 Build Compiler

```
bbdev_compiler_build(chip="<chip>")
```

### 2.2 Build Workload

```
bbdev_workload_build(chip="<chip>")
```

### 2.3 BEMU Simulation

```
bbdev_bemu_sim(
  chip="<chip>",
  binary="<chip>_<name>_test-singlecore-baremetal"
)
```

### 2.4 RTL Simulation

```
bbdev_bebop_verilator_run(
  binary="<chip>_<name>_test-singlecore-baremetal",
  config="sims.verilator.BuckyballToyVerilatorConfig",
  jobs=16,
  itrace=true,
  pmctrace=true
)
```

## Phase 3: PMC Performance Analysis

### 3.1 Locate Log

```
ls -t arch/log/ | head -5
```

### 3.2 Analyze PMC Traces

```
grep "PMCTRACE" arch/log/<timestamp>/bdb.log
```

## Phase 4: Waveform Analysis (When Fails)

If simulation fails, use `/buckyball-waveform` for detailed analysis.

### Key Signal Checklist

- [ ] `cmdReq.valid && cmdReq.ready` (command handshake)
- [ ] `bankRead[*].req.valid && bankRead[*].req.ready` (SRAM read request)
- [ ] `bankRead[*].resp.valid` (1 cycle after request)
- [ ] FSM state register transitions
- [ ] `cmdResp.valid && cmdResp.fire` (completion handshake)

## Success Criteria

Verification is complete when:
1. Registration validation passes (all 6 invariants)
2. BEMU simulation passes
3. RTL Verilator simulation passes
4. PMC analysis shows reasonable performance

## See Also

- `/buckyball-ball` - Ball creation
- `/buckyball-debug` - Debugging failures
- `/buckyball-waveform` - Waveform analysis
