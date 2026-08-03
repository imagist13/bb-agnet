---
name: buckyball-ball
description: Create a new Buckyball Ball operator covering full flow from implementation to verification
version: 1.0.0
category: hardware-design
tags:
  - buckyball
  - dsa
  - riscv
  - hardware
  - accelerator
requiredTools:
  - buckyball-dev
---

# Buckyball Ball Design Skill

Create a new Buckyball Ball operator, covering the complete flow from requirement analysis to verification.

## Prerequisites

- buckyball workspace at `/workspace/buckyball`
- MCP server `buckyball-dev` loaded and accessible
- Target chip configuration available

## Phase 1: Requirement Collection

### 1.1 Inspect Registration State

Before creating a new Ball, inspect the current registration:

```
validate(chip="toy", balldomain=null)
```

### 1.2 Determine ballId and funct7

Check the active balldomain file:
- Source: `examples/chips/<chip>/configs/tiles/cores/default.toml`
- Usually maps to: `examples/chips/<chip>/configs/tiles/cores/balldomains/*.toml`

Find the next available `ballId` (should be 0-indexed with no gaps).

### 1.3 Confirm Requirements

Confirm with user:
- Target chip (e.g., "toy", "pebble")
- Operator semantics (what computation)
- `inBW` / `outBW` (SRAM read/write port widths)
- Whether `op2` operand is needed
- Meaning of `iter` parameter (iteration count)

## Phase 2: Implement the Ball

### 2.1 Reference Examples

**Simple Ball:**
- `.../prototype/relu/ReluBall.scala`
- `.../prototype/relu/Relu.scala`

**Complex Ball:**
- `.../prototype/systolicarray/`

**Blink Protocol:**
- `.../blink/blink.scala` (BlinkIO definition)
- `.../blink/bank.scala` (BankRead/BankWrite)
- `.../blink/status.scala` (BallStatus)

### 2.2 Key Constraints

1. **SRAM Read Latency**: 1 cycle - `resp.valid` asserted in cycle after `req.fire`
2. **Command Field Latching**: Latch fields when `cmdReq.fire`
3. **FSM Pattern**: `idle -> read -> compute -> write -> complete -> idle`
4. **Status Signals**: `status.idle` and `status.running` must map correctly to FSM states

## Phase 3: Register the Ball

Edit the chip balldomain TOML:
1. Append `ballIdMappings` row
2. Update `ballNum`
3. Append `ballISA` row
4. Run `validate(chip, balldomain)` before continuing

## Phase 4: Add ISA C Macro

Create `<funct7>_<name>.c` under `bb-tests/workloads/lib/bbhw/isa/`

## Phase 5: Add CTest

Create test file and register in CMakeLists.txt

## Phase 6: Build and Verify

```bash
# 1. Validate
validate(chip="<chip>")

# 2. Build compiler
bbdev_compiler_build(chip="<chip>")

# 3. Build workload
bbdev_workload_build(chip="<chip>")

# 4. BEMU simulation
bbdev_bemu_sim(chip="<chip>", binary="<chip>_<name>_test-singlecore-baremetal")

# 5. RTL simulation
bbdev_bebop_verilator_run(
  binary="<chip>_<name>_test-singlecore-baremetal",
  config="sims.verilator.BuckyballToyVerilatorConfig"
)
```

## Result Interpretation

| BEMU | Verilator | Interpretation |
|------|-----------|----------------|
| PASSED | PASSED | Done! |
| PASSED | FAILED | RTL/timing issue, use `/buckyball-debug` |
| FAILED | - | Fix workload / ball semantics |

## See Also

- `/buckyball-verify` - Functional verification
- `/buckyball-check` - Registration validation
- `/buckyball-debug` - Simulation debugging
